# Goals and concepts

## The problem

Every SPFx solution in a Microsoft 365 tenant calls APIs through **one shared
Microsoft Entra enterprise application**: _SharePoint Online Web Client
Extensibility_ (app ID `08e18876-6177-487e-b8b5-cf950c1e598c`). When a package
declares `webApiPermissionRequests` in its `package-solution.json` and an
administrator approves them in _SharePoint admin center → Advanced → API
access_, they become **delegated OAuth2 permission grants on that shared
principal**. Those grants apply to every SPFx solution in the tenant, not only
to the package that requested them.

Over time this causes problems that the admin centers don't show in one place:

- **Grants outlive their packages.** Removing a package from the App Catalog
  doesn't revoke the permissions approved for it.
- **No attribution.** Entra shows _what_ the SPFx principal can do, but not
  _which package_ needed each permission.
- **Microsoft adds its own grants.** SharePoint, Viva Connections, Teams and
  Copilot experiences add delegated scopes to the same principal. Microsoft
  doesn't publish an official list, so they look like unexplained grants.
- **Unapproved requests go unnoticed.** A package can request permissions that
  were never approved (pending or rejected) and fail at runtime.
- **Backends can silently reject SPFx.** Azure Function Apps that SPFx calls
  with these grants can block the SPFx client through their authentication
  allow-list or CORS settings, or accept any caller.

## Goals

1. **Visibility**: list every delegated grant held by the SPFx principal, one
   row per API and permission, with its consent type and the grant IDs behind
   it.
2. **Attribution**: match each grant to the SPFx packages in the tenant and
   site collection App Catalogs that request it, with their deployment state.
3. **Gap detection**: show the permissions each package requests that are
   **not granted**.
4. **Risk triage**: classify each grant as requested by an app, a Microsoft
   default, or not requested, and rate its risk so reviewers start with
   high-risk grants that no package requests.
5. **Backend readiness**: find the Azure Function Apps that accept the
   SPFx-granted APIs and check that they let SPFx in, and only the callers they
   should.
6. **Two surfaces, one answer**: give the same results in a SharePoint page and
   in a Microsoft 365 Copilot conversation, from one shared engine.
7. **Safe by design**: read-only, administrators only, and explicit about what
   it couldn't read.

## Non-goals

- **Remediation.** The audit never grants, revokes, approves or deletes
  anything. Changes are made by administrators in SharePoint admin center and
  the Microsoft Entra admin center, through links the audit provides.
- **A full tenant audit.** It covers the delegated grants of the SPFx principal
  only, not other enterprise applications, application permissions (app roles)
  or app role assignments.
- **Proof of usage.** A grant that no scanned package requests is _not proven
  unused_. Removed packages, scripts, and code that requests tokens dynamically
  can still depend on it. The audit flags these grants for review; it never
  calls them safe to revoke.
- **Code inspection.** The Function App check reads Azure configuration. It
  can't see token validation or CORS handled in application code.

## Audience

| Role                                 | Typical use                                                                                  |
| ------------------------------------ | -------------------------------------------------------------------------------------------- |
| SharePoint and Global Administrators | Review and clean up API access, and approve new requests with context.                       |
| Global Readers and security teams    | Periodic access reviews without write permissions.                                           |
| SPFx and Azure developers            | Check why a package's API call fails: a missing grant, an SPFx-blocking client list or CORS. |

Only an **active** Global Administrator, SharePoint Administrator or Global
Reader can run the audit. Everyone else sees an access-denied card and no
permission data is read. See [Security and permissions](./security.md).

## Questions it answers

- Which SPFx applications use `Sites.FullControl.All`?
- Which permissions granted to SPFx are high risk and not requested by any
  package?
- Which packages request permissions that were never approved?
- What does the package _Contoso Intranet_ request, and is it all granted?
- Which grants did Microsoft add for its own experiences?
- Which Function Apps accept tokens for our custom API, and which of them
  block SPFx?

## Key concepts

| Term                        | Meaning in this audit                                                                                                                                                                             |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SPFx principal              | The _SharePoint Online Web Client Extensibility_ service principal. All SPFx API tokens are issued to it.                                                                                         |
| Delegated grant             | A Microsoft Graph `oauth2PermissionGrant` of the SPFx principal: a resource (API) and one or more space-separated scopes.                                                                         |
| Resource (API)              | The service principal the grant gives access to, such as Microsoft Graph or a custom API. It's matched by display name, app ID or service principal name (App ID URI such as `api://contoso`).    |
| Consent type                | `AllPrincipals` grants apply to **all users**. `Principal` grants apply to **specific users**; the audit counts them.                                                                             |
| App Catalog                 | The tenant App Catalog and, optionally, site collection App Catalogs. Each `.sppkg` list item is one scanned package.                                                                             |
| Requested permission        | A `Resource, scope` pair from a package's `webApiPermissionRequests`, which SharePoint stores in the catalog item field `WebApiPermissionScopesNote`.                                             |
| Deployed, tenant-wide       | A package is _deployed_ when `IsClientSideSolutionDeployed` is set, and _tenant-wide_ when it skips feature deployment (available to all sites).                                                  |
| Classification              | **Requested by app**, **Microsoft default** or **Not requested**. See [Classification](./how-it-works.md#5-classify-each-grant).                                                                  |
| Risk                        | **High**, **medium** or **low**, a heuristic based on the scope name. See [Risk](./how-it-works.md#risk).                                                                                         |
| Not granted (pending)       | A permission a package requests that has no matching grant. It may be awaiting approval or rejected.                                                                                              |
| Function App authentication | App Service authentication (Easy Auth) settings read from `config/authsettingsV2`: the Entra client ID, allowed audiences, allowed client applications and the unauthenticated action.            |
| Function App status         | **Ready for SPFx**, **Review**, **Blocks SPFx**, **Not an SPFx API** or **Couldn't read**. See [Function App check](./how-it-works.md#7-check-the-azure-function-apps).                           |
| Snapshot                    | The result of one audit run: principal, permission rows, packages, catalogs, Function Apps, scan issues and the load time. All views and Copilot queries read the same snapshot.                  |
| Scan issue                  | Something the audit couldn't read or parse, such as an unreadable catalog or malformed package metadata. Issues are listed in a warning bar instead of silently producing a wrong classification. |
| Coverage                    | Whether every catalog was readable and the Azure scan completed (`complete`), or not (`partial`). Copilot answers report it.                                                                      |
