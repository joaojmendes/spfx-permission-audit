# KN M365 SPFx Permission Audit

Read-only SPFx web part for **administrators** that lists every delegated API
permission granted to the **SharePoint Online Web Client Extensibility**
enterprise application (`08e18876-6177-487e-b8b5-cf950c1e598c`), the principal
SPFx uses for API access. It shows which SPFx packages request each one and
which **Azure Function Apps** accept those permissions.

Built with SPFx 1.24.2, React 18, TypeScript, Fluent UI v9 (Fluent 2 design),
Emotion and Jotai, following the patterns of `kn-m365-lit-directories`
(copied virtualized `DetailsList`, pill search, flat toolbar, overlay drawers,
state cards and skeletons).

## Features

- **Permissions** tab: one row per granted _API + permission_, with the scope
  display name, classification, risk, the SPFx apps that request it and the
  consent type (all users or specific users).
- Selecting a permission opens a **drawer** with the SPFx applications that
  request it (version, deployed state, tenant-wide, catalog, link to the App
  Catalog item), the permission details, grant IDs and a link to the enterprise
  app's permissions in the Microsoft Entra admin center.
- **SPFx applications** tab: every `.sppkg` in the tenant (and optionally site
  collection) App Catalogs, with requested permissions and how many of them are
  **not granted** (pending or rejected in API access). Drawers link both ways.
- **Azure Function Apps** tab: every Function App and deployment slot in the
  Azure subscriptions the user can read, matched to the SPFx-granted APIs whose
  tokens it accepts (see [Azure Function App check](#azure-function-app-check)).
  The drawer explains each finding and links to the Azure portal; the
  permission drawer lists the Function Apps that accept its API.
- Clickable summary cards: granted, requested by apps, Microsoft defaults,
  not requested, and high risk to review. On the Function Apps tab: ready for
  SPFx, to review, blocking SPFx and not SPFx APIs.
- Debounced quick search (permission, API, app ID or app name) and a filters
  drawer: classification, risk, API, consent and usage (used by deployed apps,
  only in undeployed packages, not requested by any app). Active filters show as
  removable chips.
- Sortable, resizable columns; CSV export of the filtered rows with
  formula-injection protection; light/dark theme; responsive layout.
- Scan issues (unreadable catalogs, malformed package metadata) are reported in
  a warning bar instead of silently producing a wrong classification.

### Classification

| Classification    | Meaning                                                                                                                                                                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Requested by app  | At least one scanned package's `webApiPermissionRequests` matches the API (display name, app ID or App ID URI such as `api://contoso`) and permission.                                                                                                    |
| Microsoft default | In the curated list of permissions Microsoft adds for its own SharePoint, Viva Connections, Teams and Copilot experiences ([packages/audit-services/src/constants/audit.ts](../../packages/audit-services/src/constants/audit.ts)). Microsoft doesn't publish an official list; extend it in the property pane. |
| Not requested     | No scanned package requests it. **Review before revoking.** Grants apply tenant-wide, and removed packages, scripts or dynamically requested tokens may still need it.                                                                                    |

Risk is a heuristic based on the permission name (`FullControl`,
`*.ReadWrite.All`, `Directory.*`, `Mail.Send` are high; `*.Read.All`,
`ReadWrite`, `user_impersonation` are medium).

### Azure Function App check

A Function App accepts an SPFx-granted API when its App Service
authentication (Microsoft Entra provider) client ID or one of its allowed token
audiences equals the API's app ID or App ID URI (for example
`api://contoso-api`). For those apps the audit checks:

| Check           | Finding                                                                                                              |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| SPFx client     | **Blocks SPFx** when _allowed client applications_ is set and doesn't include `08e18876-…` (SPFx gets 403).          |
| SharePoint CORS | **Blocks SPFx** when CORS doesn't allow the tenant's SharePoint origin. `*` only counts when it's the only entry.    |
| Authentication  | **Review** when App Service authentication is off or allows unauthenticated requests: the code must validate tokens. |
| Any client      | **Review** when no client allow-list is set, so any app with a valid token can call it.                              |
| State           | **Review** when the app is stopped, so the SPFx grant may be unused.                                                 |

Apps that match no SPFx-granted API are listed as **Not an SPFx API**. The check
can't see token validation or CORS implemented in code, Easy Auth configured
from a file, APIs hosted outside Function Apps, or subscriptions the user can't
read.

## Access and permissions

- The signed-in user must hold an **active** Global Administrator, SharePoint
  Administrator or Global Reader role (PIM eligible roles must be activated).
  Non-administrators see an access-denied card and no permission data is read.
- The package requests **Microsoft Graph `Directory.Read.All`** and **Azure
  Resource Manager `user_impersonation`**. Approve both in SharePoint admin
  center → Advanced → API access. A Global Administrator must approve them.

> ⚠️ SPFx permissions are granted to the shared SPFx principal, so
> `Directory.Read.All` and Azure Resource Manager access become available to
> **every** SPFx solution in the tenant (still limited by each user's own
> rights, including their Azure RBAC). Graph additionally requires a directory
> role to list delegated grants. Consider that trade-off before approving; the
> PowerShell audit in `SPFx-Permission-Audit` is the zero-permission
> alternative. If you don't approve the Azure request, turn off _Scan Azure
> Function Apps_; the rest of the audit keeps working.

- Function Apps are read with the user's Azure permissions. The **Reader** role
  on the subscriptions (or a management group) is enough: authentication
  settings are read without secrets and no `config/list` action is used.
  Subscriptions the user can't read are silently out of scope.
- Conditional Access policies that target _Windows Azure Service Management
  API_ also apply to the web part's Azure token.

- App Catalogs are read with the user's SharePoint permissions through
  `SPHttpClient`. Catalogs the user can't read are reported as scan issues.

## Data flow

1. `GET /me/transitiveMemberOf/microsoft.graph.directoryRole`: admin role check.
2. `GET /servicePrincipals(appId='08e18876-…')` and its
   `oauth2PermissionGrants` (all pages).
3. `GET /servicePrincipals/{resourceId}` for each API: display name, app ID,
   service principal names (App ID URIs), owner tenant and scope descriptions.
4. `/_api/SP_TenantSettings_Current` → tenant App Catalog; optionally
   `/_api/web/tenantappcatalog/SiteCollectionAppCatalogsSites`.
5. App Catalog list items (`WebApiPermissionScopesNote`,
   `IsClientSideSolutionDeployed`, `SkipFeatureDeployment`, …).
6. Azure Function App scan (when on), through `AadHttpClient` for
   `https://management.azure.com`:
   - `POST /providers/Microsoft.ResourceGraph/resources?api-version=2024-04-01`
     lists Function Apps and slots (Logic Apps excluded) with subscription
     names, paging with `$skipToken`.
   - `GET {id}/config/authsettingsV2?api-version=2024-04-01`: client ID,
     allowed audiences, allowed client applications, unauthenticated action
     (no secrets).
   - `GET {id}/config/web?api-version=2024-04-01`: CORS allowed origins.

   A failed scan or an unreadable Function App is reported as a scan issue;
   the rest of the audit still loads.

References:
[Resource Graph REST](https://learn.microsoft.com/en-us/rest/api/azureresourcegraph/resourcegraph/resources/resources),
[Get Auth Settings V2 Without Secrets](https://learn.microsoft.com/en-us/rest/api/appservice/web-apps/get-auth-settings-v-2-without-secrets),
[Get Configuration](https://learn.microsoft.com/en-us/rest/api/appservice/web-apps/get-configuration),
[built-in authorization policy](https://learn.microsoft.com/en-us/azure/app-service/configure-authentication-provider-aad#use-a-built-in-authorization-policy).

## Property pane

| Setting                                  | Default | Description                                                      |
| ---------------------------------------- | ------- | ---------------------------------------------------------------- |
| Include site collection App Catalogs     | On      | Also scan site collection App Catalogs.                          |
| Scan Azure Function Apps                 | On      | Read Function Apps with Azure Resource Manager (needs approval). |
| Additional Microsoft default permissions | empty   | One `Resource, Permission` per line.                             |

## Development

```bash
npm install
npm test          # build + Jest
npm run preview   # isolated React preview with synthetic data: http://127.0.0.1:4322 (?dark for dark theme)
npm start         # SharePoint hosted workbench
npm run build     # production package: sharepoint/solution/kn-m365-spfx-permission-audit.sppkg
```

## Deployment

1. Upload `kn-m365-spfx-permission-audit.sppkg` to the tenant App Catalog.
   Select **Make this solution available to all sites in the organization**
   to add the web part to every site's toolbox, or leave it clear and add the
   app only to a restricted admin site. Either way, non-administrators get an
   access-denied card and no data is read.
2. Approve the `Directory.Read.All` and `Azure Resource Manager,
user_impersonation` requests (see above).
3. Give the auditors the Azure **Reader** role on the subscriptions or
   management group that host your Function Apps.
4. Add **SPFx Permission Audit** to a full-width page on that site.

## Suggested improvements

- **Snapshots and trends**: store a JSON snapshot per run (e.g. from the
  PowerShell audit) to show added or removed grants over time.
- **Usage evidence**: correlate with Entra sign-in logs or Microsoft Graph usage
  reports before recommending removal.
- **Per-user grants**: resolve the users behind _Specific users_ grants
  (needs `User.ReadBasic.All`).
- **Multi-geo**: add satellite-geo App Catalog URLs.
