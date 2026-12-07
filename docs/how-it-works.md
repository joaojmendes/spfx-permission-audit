# How the audit works

One audit run produces an `IAuditSnapshot`. The run is implemented in
[createAuditDataSource.ts](../packages/audit-services/src/services/createAuditDataSource.ts)
(data collection) and in `audit-core` (correlation and evaluation). Every view,
filter and Copilot answer is computed from the snapshot afterwards, without new
requests. **Refresh** starts a new run.

```mermaid
sequenceDiagram
  autonumber
  participant DS as Data source
  participant G as Microsoft Graph
  participant SP as SharePoint REST
  participant ARM as Azure Resource Manager
  DS->>G: /me/transitiveMemberOf/microsoft.graph.directoryRole
  Note over DS: Stop here unless an admin role is active
  par SPFx principal
    DS->>G: /servicePrincipals(appId='08e18876-…')
  and App Catalogs
    DS->>SP: /_api/SP_TenantSettings_Current
    DS->>SP: tenantappcatalog/SiteCollectionAppCatalogsSites (optional)
    DS->>SP: AppCatalog list items, per catalog
  and Function Apps (optional)
    DS->>ARM: POST Resource Graph query
    DS->>ARM: config/authsettingsV2 and config/web, per app
  end
  DS->>G: /servicePrincipals/{id}/oauth2PermissionGrants (all pages)
  DS->>G: /servicePrincipals/{resourceId}, per granted API
  Note over DS: buildPermissionRows → buildFunctionAppRows → snapshot
```

## 1. Check access

`GET /me/transitiveMemberOf/microsoft.graph.directoryRole` returns the signed-in
user's **active** directory roles, including roles received through groups. The
audit continues only if one of them is:

| Role                     | Role template ID                       |
| ------------------------ | -------------------------------------- |
| Global Administrator     | `62e90394-69f5-4237-9190-012177145e10` |
| SharePoint Administrator | `f28a1f50-f6e7-4571-818b-6a12f2af6b6c` |
| Global Reader            | `f2ef992c-3afb-46b9-b7cf-a126ee74c451` |

PIM-eligible roles don't count until they're activated. Other users get an
access-denied card and nothing else is requested. If Graph answers `403`, the
`Directory.Read.All` request hasn't been approved yet, and the card says so.

## 2. Collect the data

Three independent reads run in parallel.

### SPFx principal

`GET /servicePrincipals(appId='08e18876-6177-487e-b8b5-cf950c1e598c')` returns
the object ID, app ID and display name of _SharePoint Online Web Client
Extensibility_ in the tenant.

### App Catalogs

1. `GET {site}/_api/SP_TenantSettings_Current` returns `CorporateCatalogUrl`,
   the tenant App Catalog. If there is none, the audit reports _No tenant App
   Catalog is configured_ and continues without packages.
2. When site collection catalogs are included,
   `GET {tenantCatalog}/_api/web/tenantappcatalog/SiteCollectionAppCatalogsSites`
   lists them. Entries that can't be resolved are reported as scan issues.
3. Each catalog's `AppCatalog` list is read with
   `GetList(@list)/items`, 500 items per page, up to four catalogs at a time,
   selecting `Id`, `Title`, `FileLeafRef`, `AppVersion`, `AppProductID`,
   `IsAppPackageEnabled`, `IsClientSideSolutionDeployed`,
   `SkipFeatureDeployment`, `WebApiPermissionScopesNote` and `Modified`.
4. Only `.sppkg` items are kept. Each becomes an `IAppPackage`:

   | Field                  | Source                                               |
   | ---------------------- | ---------------------------------------------------- |
   | `title`, `fileName`    | `Title` (falls back to the file name), `FileLeafRef` |
   | `version`, `productId` | `AppVersion`, `AppProductID`                         |
   | `enabled`              | `IsAppPackageEnabled` is not `false`                 |
   | `deployed`             | `IsClientSideSolutionDeployed`                       |
   | `tenantWide`           | `SkipFeatureDeployment`                              |
   | `itemUrl`              | `{catalog}/AppCatalog/Forms/DispForm.aspx?ID={Id}`   |
   | `declarations`         | Parsed from `WebApiPermissionScopesNote`             |

   `WebApiPermissionScopesNote` holds the package's `webApiPermissionRequests`
   as `Resource, scope` entries separated by `;` or line breaks. The last comma
   separates the resource from the scope, so resource names may contain commas.
   A malformed entry doesn't drop the package: it's kept without declarations
   and the parse error is reported as a scan issue.

A catalog the user can't read is reported (_App Catalog … could not be read_)
and the other catalogs still load.

### Azure Function Apps

Skipped when the Azure scan is off. Otherwise, with the user's own Azure
permissions:

1. An **Azure Resource Graph** query lists every Function App and deployment
   slot in the subscriptions the user can read, with subscription names, paging
   with `$skipToken`. Logic Apps Standard also have the `functionapp` kind, so
   `workflow` apps are excluded:

   ```kusto
   resources
   | where type in~ ('microsoft.web/sites', 'microsoft.web/sites/slots')
       and kind contains 'functionapp' and kind !contains 'workflow'
   | join kind=leftouter (resourcecontainers
       | where type =~ 'microsoft.resources/subscriptions'
       | project subscriptionId, subscription = name) on subscriptionId
   | project id, name, type, subscriptionId, subscription, resourceGroup,
       state = tostring(properties.state), hostNames = properties.hostNames
   | order by name asc
   ```

2. For each app, up to six at a time, two reads in parallel
   (`api-version=2024-04-01`):
   - `GET {id}/config/authsettingsV2`, which returns the authentication
     settings **without secrets**:

     | Audit field           | Setting                                                                                                  |
     | --------------------- | -------------------------------------------------------------------------------------------------------- |
     | `entraAuth`           | `platform.enabled` and the `azureActiveDirectory` identity provider are both enabled                     |
     | `clientId`            | `azureActiveDirectory.registration.clientId`                                                             |
     | `audiences`           | `azureActiveDirectory.validation.allowedAudiences`                                                       |
     | `allowedApplications` | `azureActiveDirectory.validation.defaultAuthorizationPolicy.allowedApplications`                         |
     | `allowsAnonymous`     | `globalValidation.requireAuthentication` is `false` or `unauthenticatedClientAction` is `AllowAnonymous` |

   - `GET {id}/config/web`, for `cors.allowedOrigins`.

   An app whose settings can't be read is kept with a read error and reported
   as a scan issue. If the whole scan fails, for example because Azure Resource
   Manager access isn't approved, the error is reported and the rest of the
   audit still loads.

## 3. Read the grants

`GET /servicePrincipals/{principalId}/oauth2PermissionGrants`, following every
`@odata.nextLink`, returns the delegated grants of the SPFx principal. Each
grant has a resource ID, a consent type, an optional principal (user) ID and a
space-separated list of scopes.

## 4. Resolve the APIs

Each distinct resource ID is read, up to five at a time, with
`GET /servicePrincipals/{id}?$select=id,appId,displayName,servicePrincipalNames,appOwnerOrganizationId,oauth2PermissionScopes`:

- **Aliases**: the display name, app ID and every service principal name (for
  example `api://contoso-api`). Packages can name an API by any of them.
- **Microsoft resource**: the owner tenant is one of Microsoft's first-party
  tenants (`f8cdef31-a31e-4b4a-93e4-5f571e91255a`,
  `72f988bf-86f1-41af-91ab-2d7cd011db47`).
- **Scope details**: the admin consent display name and description of each
  delegated scope.

A resource that can't be read is reported. Its grants are still listed, with
the resource ID as its only name, so they usually can't be matched to packages.

## 5. Classify each grant

[`buildPermissionRows`](../packages/audit-core/src/utils/permissions.ts) turns
grants into **one row per API and scope**:

- Grants are split into their scopes. Several grants for the same API and scope
  (for example several _specific users_ grants) merge into one row that keeps
  all their grant IDs.
- **Consent** is _All users_ if any merged grant is `AllPrincipals`; otherwise
  it's _Specific users_, with the number of distinct users.
- A package **requests** the row when one of its declarations matches any alias
  of the API and the scope. Matching is case-insensitive and ignores surrounding
  spaces.
- The row lists the matching packages and how many of them are deployed.

Each row gets exactly one classification, in this order:

| Classification        | Rule                                                                                                                                                                                                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Requested by app**  | At least one scanned package requests it.                                                                                                                                                                                                                                                                     |
| **Microsoft default** | No package requests it, and it's in the list of scopes Microsoft adds for its own SharePoint, Viva Connections, Teams and Copilot experiences (`MICROSOFT_DEFAULT_SCOPES` in [audit.ts](../packages/audit-services/src/constants/audit.ts)), or in the web part's _Additional Microsoft default permissions_. |
| **Not requested**     | Neither. **Review before revoking**: grants apply tenant-wide, and removed packages, scripts or code that requests tokens dynamically may still need it.                                                                                                                                                      |

Microsoft doesn't publish an official list of its default scopes. The built-in
list is curated from tenants where no customer package requests them, and
covers Power BI Service, PowerApps Service, Dataverse, Microsoft Forms, Office
365 Exchange Online and a set of Microsoft Graph scopes.

### Risk

[`assessRisk`](../packages/audit-core/src/classification/risk.ts) rates the
scope name. The first matching rule wins:

| Scope name                                                                                    | Risk   | Examples                                                 |
| --------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------- |
| Contains `FullControl`                                                                        | High   | `Sites.FullControl.All`                                  |
| Ends with `ReadWrite.All`, `Write.All` or `Manage.All`                                        | High   | `Files.ReadWrite.All`, `Sites.Manage.All`                |
| Starts with `Directory.`, `RoleManagement.`, `Application.` or `AppRoleAssignment.`           | High   | `Directory.Read.All`, `Application.Read.All`             |
| Starts with `Mail.Send` or `Sites.Manage`                                                     | High   | `Mail.Send`                                              |
| Ends with `.Read.All`, `.Create` or `.Send`, contains `ReadWrite`, or is `user_impersonation` | Medium | `User.Read.All`, `Tasks.ReadWrite`, `user_impersonation` |
| Anything else                                                                                 | Low    | `User.Read`, `Calendars.Read`                            |

Risk is a name heuristic for triage, not an assessment of what a scope allows
in a specific API.

## 6. Compare packages with grants

For each package, every declaration is looked up in the permission rows by the
same alias matching. A declaration with no matching row is **not granted**: the
request is pending, was rejected, or was approved and later revoked. The SPFx
applications view shows, per package, how many permissions it requests and how
many of them aren't granted.

## 7. Check the Azure Function Apps

[`buildFunctionAppRows`](../packages/audit-core/src/utils/functionApps.ts)
evaluates every Function App against the permission rows.

**Which APIs does it accept?** The app's Entra client ID and allowed audiences
are compared with each granted API's app ID and aliases (case-insensitive,
trailing slashes ignored). A Function App that accepts no SPFx-granted API is
**Not an SPFx API** and isn't evaluated further.

**Can the SPFx client call it?**

| SPFx client access | Condition                                                                                                   |
| ------------------ | ----------------------------------------------------------------------------------------------------------- |
| Authentication off | App Service authentication or the Microsoft Entra provider is off.                                          |
| Any client         | Authentication is on and _allowed client applications_ is empty, so any app with a valid token can call it. |
| Allowed            | The allow-list contains the SPFx app ID `08e18876-…`.                                                       |
| Blocked            | The allow-list is set and doesn't contain the SPFx app ID, so SPFx calls get `403`.                         |

**Does CORS allow SharePoint?** The SharePoint origin is the origin of the site
running the audit, for example `https://contoso.sharepoint.com`. If the app
lists explicit origins, one of them must be that origin. `*` only counts when
it's the only kind of entry. An empty list doesn't allow SharePoint.

**Findings and status**

| Finding         | Raised when                                                    | Effect   |
| --------------- | -------------------------------------------------------------- | -------- |
| SPFx client     | SPFx client access is _Blocked_.                               | Blocking |
| SharePoint CORS | CORS doesn't allow the SharePoint origin.                      | Blocking |
| Authentication  | Authentication is off; the code must validate tokens itself.   | Review   |
| Anonymous       | Authentication is on but unauthenticated requests are allowed. | Review   |
| Any client      | No client allow-list is set.                                   | Review   |
| State           | The app isn't running, so the SPFx grant may be unused.        | Review   |

The status is the first that applies:

1. **Couldn't read**: the app's settings couldn't be read.
2. **Not an SPFx API**: it accepts no SPFx-granted API.
3. **Blocks SPFx**: at least one blocking finding.
4. **Review**: at least one other finding.
5. **Ready for SPFx**: no findings.

Each row also links to the resource in the Azure portal
(`https://portal.azure.com/#@{tenantId}/resource{id}`).

## 8. Assemble the snapshot

The snapshot holds the principal, the permission rows, the packages, the status
of each catalog, the Function App rows (or nothing when the Azure scan is off),
the scan issues and the load time.

**Required reads.** If the access check, the SPFx principal, its grants or the
tenant settings fail, the run fails and an error card offers a retry.

**Scan issues.** Everything else that fails is collected as a readable message,
for example:

- `App Catalog https://contoso.sharepoint.com/sites/apps could not be read: …`
- `Site App Catalog {SiteID} could not be resolved: …`
- `contoso-intranet.sppkg: Invalid permission entry "Microsoft Graph".`
- `Resource {id} could not be resolved: …`
- `Function App func-contoso settings could not be read: …`
- `Azure Function Apps could not be scanned: …`

**Coverage.** Copilot answers include a coverage summary: the number of
catalogs and readable catalogs, the number of scanned packages, and the Azure
scan status (`complete`, `partial` when the Azure scan failed, or `disabled`).
Coverage is `complete` only when every catalog was readable and the Azure scan
didn't fail.

## What the UI shows

### Permissions

One row per granted API and permission: scope and display name, API,
classification, risk, requesting apps and consent.

- **Summary cards** act as quick filters: _Granted permissions_, _Requested by
  apps_, _Microsoft defaults_, _Not requested_, and _High risk to review_ (not
  requested and high risk).
- **Search** matches every word against the scope, scope display name, API name,
  API app ID, and the titles and file names of the requesting packages.
- **Filters**: classification, risk, API, consent, and usage:

  | Usage                       | Shows grants that                          |
  | --------------------------- | ------------------------------------------ |
  | Used by deployed apps       | at least one deployed package requests     |
  | Only in undeployed packages | only packages that aren't deployed request |
  | Not requested by any app    | no scanned package requests                |

- **Drawer**: the requesting packages (version, deployed, tenant-wide, catalog,
  link to the App Catalog item), the permission description, grant IDs, the
  Function Apps that accept the API, and a link to the SPFx principal's
  permissions in the Microsoft Entra admin center.

### SPFx applications

Every scanned package, with the number of permissions it requests and how many
of them aren't granted. Search matches the title, file name, version, catalog
URL, and requested APIs and scopes. The drawer lists each requested permission
with its grant status and links to the permission.

### Azure Function Apps

Every Function App and slot found, with its status, the SPFx-granted APIs it
accepts, SPFx client access and SharePoint CORS. Summary cards filter by
_Ready for SPFx_, _To review_, _Blocking SPFx_ and _Not SPFx APIs_. The list
is sorted with blocking apps first. The drawer explains each finding and links
to the Azure portal.

### Common to all views

- Sortable, resizable columns and a virtualized list for large tenants.
- **CSV export** of the filtered rows. Cells that start with `=`, `+`, `-` or
  `@` are prefixed with `'` to prevent formula injection, and the file is UTF-8
  with a BOM so Excel opens it correctly.
- A **scan issues** warning bar with the full list on demand.
- Light and dark themes, and a compact layout on narrow screens.

## Interpreting the results

- **Start with _High risk to review_.** These are high-risk grants that no
  scanned package requests.
- **Not requested isn't unused.** Before revoking, check Microsoft Entra sign-in
  logs and the teams that own SPFx solutions. A package in a catalog you can't
  read, a script, or code that requests tokens for an API at runtime without
  declaring it can all depend on the grant.
- **Check the scan issues first.** An unreadable catalog means its packages are
  missing, so their grants show as _Not requested_ and their requests aren't
  checked.
- **Microsoft defaults are expected.** Revoking them can break Microsoft
  experiences. If your tenant has others, add them to the web part's
  _Additional Microsoft default permissions_.
- **Not granted requests** explain runtime failures of a package's API calls.
  Approve or reject them in SharePoint admin center → Advanced → API access.
- **Function App findings are configuration only.** Code can validate tokens or
  handle CORS itself. Easy Auth configured from a file, APIs hosted outside
  Function Apps, and subscriptions the user can't read aren't checked.
