# Security and permissions

## Read-only by design

The audit never changes the tenant. Every Microsoft Graph, SharePoint and Azure
Resource Manager call is a `GET`, except the Azure Resource Graph query, which
is a read sent as `POST`. There is no code path that grants, revokes, approves
or deletes permissions, packages or settings. Links to the Microsoft Entra
admin center, the App Catalog and the Azure portal let administrators make
changes there, with their own rights.

## Who can run it

The signed-in user must hold an **active** directory role:

- Global Administrator
- SharePoint Administrator
- Global Reader

Eligible PIM roles must be activated first. For everyone else, the audit shows
an access-denied card and reads no audit data.

This role check controls who sees the audit. The data itself is still limited
by the user's own permissions, because every request is made on their behalf:

| Data                          | Read with                                | Needs                                                                                    |
| ----------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------- |
| Directory roles, grants, APIs | Microsoft Graph (`MSGraphClientV3`)      | The approved `Directory.Read.All` grant, and a directory role to list delegated grants.  |
| App Catalogs                  | SharePoint REST (`SPHttpClient`)         | Read access to each catalog. Catalogs the user can't read are reported as scan issues.   |
| Function Apps                 | Azure Resource Manager (`AadHttpClient`) | The approved `user_impersonation` grant, and Azure RBAC read access, such as **Reader**. |

## API permissions

Both packages request the same permissions in `package-solution.json`:

| Resource               | Scope                | Used for                                                                  |
| ---------------------- | -------------------- | ------------------------------------------------------------------------- |
| Microsoft Graph        | `Directory.Read.All` | The admin role check, the SPFx principal, its grants and the granted APIs |
| Azure Resource Manager | `user_impersonation` | The Function App scan                                                     |

A Global Administrator approves them in _SharePoint admin center → Advanced →
API access_. If you don't approve the Azure request, turn off _Scan Azure
Function Apps_ in the web part, or call the Copilot tool with
the rest of the audit keeps working. The Azure scan is on by default in the
web part but off by default in the Copilot component (the production Copilot
host blocks the interactive Azure sign-in popup); when it is off, the
Functions view is hidden there. The Copilot component also creates the Azure
client lazily and isolates its failures, so unapproved Azure permissions never
block its Graph and SharePoint audit.

> **Shared-principal trade-off.** SPFx permissions are granted to the shared
> _SharePoint Online Web Client Extensibility_ principal, so approving these
> requests makes `Directory.Read.All` and Azure Resource Manager access
> available to **every** SPFx solution in the tenant. Each solution is still
> limited by the signed-in user's own rights, including their Azure RBAC.
> Consider this before approving, and review it with this audit afterwards.

## Azure access

- The **Reader** role on the subscriptions, or on a management group above
  them, is enough. Subscriptions the user can't read are silently out of scope.
- Authentication settings are read from `config/authsettingsV2`, which returns
  them without secrets. The `config/list` action, which would return app
  settings and secrets, isn't used.
- Conditional Access policies that target _Windows Azure Service Management
  API_ also apply to the audit's Azure token.

## Data handling

- **The audit runs in the browser.** Data goes from Microsoft Graph,
  SharePoint and Azure to the user's browser. There is no backend, no storage,
  and no third-party service.
- **Nothing is persisted.** The snapshot lives in memory and is discarded when
  the page or the conversation is closed. Refresh reloads it.
- **CSV exports** are created locally from the filtered rows. Cells starting
  with `=`, `+`, `-` or `@` are prefixed with `'` so spreadsheets don't run
  them as formulas.
- **Copilot model context** contains only a summary: the result title and
  summary, counts, load time, coverage and up to six scan warnings. Scan
  warnings can include catalog URLs, package file names and Function App names.
  The lists of permissions and packages stay in the component. See
  [Copilot agent](./copilot-agent.md#model-context).
- **Logging**: errors are written with the SPFx `Log` API and the browser
  console. No audit data is sent anywhere else.

## What the audit doesn't cover

- Other enterprise applications and app registrations, application permissions
  (app roles) and app role assignments.
- Runtime usage of a grant. Use Microsoft Entra sign-in logs before revoking.
- Token validation and CORS implemented in application code, Easy Auth
  configured from a file, and APIs hosted outside Azure Function Apps.
- App Catalogs, resources and subscriptions the user can't read. They're
  reported as scan issues or, for Azure subscriptions, simply not listed.
