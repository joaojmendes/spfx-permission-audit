# Deployment and operations

The web part and the Copilot agent are independent packages. Deploy either or
both; they request the same API permissions, so one approval covers both.

## Prerequisites

- A tenant App Catalog.
- A Global Administrator to deploy packages and approve API access.
- Auditors with an active Global Administrator, SharePoint Administrator or
  Global Reader role.
- For the Function App scan: auditors with the Azure **Reader** role on the
  subscriptions or management group that host your Function Apps.
- To build: Node.js 22.14+ (22.x), 24.x or 26.x.

## Build

From the repository root, after installing dependencies (see the
[Development guide](./development.md#setup)):

```bash
npm test        # sync shared packages, then audit-core, web part and Copilot tests
npm run build   # sync shared packages, then production builds of both apps
```

| Package           | Path                                                                        |
| ----------------- | --------------------------------------------------------------------------- |
| Web part          | `apps/spfx-webpart/sharepoint/solution/spteck-spfx-permission-audit.sppkg` |
| Copilot component | `apps/spfx-copilot/sharepoint/solution/spfx-permission-audit.sppkg`         |
| Copilot agent     | `apps/spfx-copilot/teams/permissionaudit-agent.zip`                         |

Build outputs aren't committed (see `.gitignore`).

## Deploy the web part

1. Upload `spteck-spfx-permission-audit.sppkg` to the tenant App Catalog.
   - Select **Make this solution available to all sites in the organization**
     to add the web part to every site's toolbox, or
   - leave it clear and add the app only to a restricted admin site.

   Either way, non-administrators get an access-denied card and no data is
   read.

2. In _SharePoint admin center → Advanced → API access_, approve
   `Microsoft Graph, Directory.Read.All` and
   `Azure Resource Manager, user_impersonation`. Read the
   [shared-principal trade-off](./security.md#api-permissions) first.
3. Give the auditors the Azure **Reader** role where your Function Apps are.
4. Add **SPFx Permission Audit** (toolbox group _Advanced_) to a full-width
   page section. It supports full-page app hosting as well.

### Web part settings

| Setting                                  | Default | Description                                                                                                   |
| ---------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------- |
| Include site collection App Catalogs     | On      | Also scan site collection App Catalogs.                                                                       |
| Scan Azure Function Apps                 | On      | Read Function Apps with Azure Resource Manager. Turn it off if the Azure request isn't approved.              |
| Additional Microsoft default permissions | Empty   | One `Resource, Permission` per line, such as `Microsoft Graph, Bookings.Read.All`. Invalid lines are ignored. |

The property pane is non-reactive: changes take effect, and the audit reloads,
when you select **Apply**.

## Deploy the Copilot agent

1. Upload `spfx-permission-audit.sppkg` to the tenant App Catalog.
2. Approve the same API access requests, if they aren't approved yet.
3. Upload `teams/permissionaudit-agent.zip` through your organization's
   Microsoft 365 agent deployment process, and make it available to the
   auditors.
4. In Microsoft 365 Copilot, open **PermissionAudit Agent** and try a
   conversation starter, such as _Show high-risk API permissions granted to
   SPFx._

No permission grants, revocations, package deletions, or other authorization
changes are made by either package.

## Updating

1. Change the code and run the tests.
2. Increase the versions:
   - web part: `solution.version` and the feature `version` in
     `apps/spfx-webpart/config/package-solution.json`;
   - Copilot: the same in `apps/spfx-copilot/config/package-solution.json`,
     and `version` in `apps/spfx-copilot/copilot/manifest.json` when the
     agent package changes.
3. Build and upload the new packages over the existing ones.
4. If a new version requests additional API permissions, approve them in API
   access.

## Operating the audit

- **Run it regularly**, for example monthly and after deploying or retiring
  SPFx solutions, and export the filtered lists to CSV for the review record.
- **Check the scan issues bar first.** Missing catalogs or unreadable
  resources change the classification of the grants they affect.
- **Review before you revoke.** See
  [Interpreting the results](./how-it-works.md#interpreting-the-results).
- **Keep the Microsoft defaults current.** When you confirm that Microsoft
  added a scope for its own experiences, add it to _Additional Microsoft
  default permissions_, or to `MICROSOFT_DEFAULT_SCOPES` for everyone (see the
  [Development guide](./development.md#extending-the-audit)).

## Troubleshooting

| Symptom                                                                                    | Cause                                                                                                                       | What to do                                                                                                               |
| ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Access-denied card                                                                         | No active Global Administrator, SharePoint Administrator or Global Reader role.                                             | Assign the role, or activate it in PIM, then select **Retry**.                                                           |
| _Microsoft Graph denied the directory role check. Approve the Directory.Read.All request…_ | The Graph request isn't approved.                                                                                           | Approve `Directory.Read.All` in API access.                                                                              |
| Error card after the access check                                                          | A required read failed: the SPFx principal, its grants or the tenant settings.                                              | Read the message and select **Retry**. Check service health and Conditional Access.                                      |
| _No tenant App Catalog is configured._                                                     | The tenant has no App Catalog.                                                                                              | Create one. Without it, every grant shows as _Microsoft default_ or _Not requested_.                                     |
| _Site collection App Catalogs could not be listed_                                         | The tenant catalog API refused the request.                                                                                 | Check the user's access to the tenant App Catalog, or turn off site collection catalogs.                                 |
| _App Catalog … could not be read_                                                          | The user can't read that catalog.                                                                                           | Give the auditor read access. Until then, its packages and requests are missing.                                         |
| _….sppkg: Invalid permission entry "…"_                                                    | The package's `webApiPermissionRequests` metadata is malformed.                                                             | Fix the package's `package-solution.json` and upload it again.                                                           |
| _Resource … could not be resolved_                                                         | The granted API's service principal was deleted or can't be read.                                                           | The grant may be orphaned. Review it in the Microsoft Entra admin center.                                                |
| _Azure Function Apps could not be scanned_                                                 | Azure Resource Manager access isn't approved, Conditional Access blocked the token, or ARM failed.                          | Approve `user_impersonation`, check Conditional Access for _Windows Azure Service Management API_, or turn the scan off. |
| _Function App … settings could not be read_                                                | The user can list the app but not read its configuration.                                                                   | Give the Reader role on the app's resource group or subscription.                                                        |
| Function Apps tab is empty                                                                 | The user can't read any subscription with Function Apps.                                                                    | Give the Reader role.                                                                                                    |
| A grant shows _Not requested_ although a package needs it                                  | The package's catalog wasn't readable, or it names the API differently from the API's display name, app ID and App ID URIs. | Check the scan issues and the package's `resource` value.                                                                |
| Copilot opens the whole audit instead of answering                                         | The request had no specific permission, application or Function App.                                                        | Name the permission, API, application or Function App in the prompt.                                                     |
