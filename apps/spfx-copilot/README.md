# SPFx Permission Audit Copilot Component

Independently deployable SPFx 1.24.2 Copilot UX component and Declarative Agent
for authorized Microsoft 365 administrators. It uses the existing read-only
audit service layer and the web part's audit application (`packages/audit-ui`).

- **Inline** (mobile first, at least 600px tall): an overview with the
  permission summary tiles and tiles for SPFx applications. Selecting a tile
  expands the component to fullscreen on that view and filter. A request about
  a specific permission or SPFx application shows its details card instead, or
  the matching items when several match.
- **Fullscreen**: the full audit application, identical to the web part
  (navigation, lists, filters, and details drawers), opened on the view,
  search, and filters of the request. It fills the host container and switches
  to the mobile layout below 768px.

Invoking the component without tool properties, or with the Copilot Workbench
form defaults (`permissionUsage` without a permission or resource), shows the
whole audit. The audit loads once; switching between inline and fullscreen
keeps the loaded data and the selected view and filters.

## Development

Install the shared package dependencies, then build the shared packages and
install their copies into this app from the repository root:

```bash
cd ../../packages/audit-core && npm install
cd ../audit-services && npm install
cd ../audit-ui && npm install
cd ../.. && npm run sync:copilot
```

Then:

```bash
npm test
npm run build
```

The production SharePoint package is generated at
`sharepoint/solution/spfx-permission-audit.sppkg`. The generated Copilot package is
`teams/permissionaudit-agent.zip`.

## Deployment

1. Build the app with `npm run build`.
2. Upload `sharepoint/solution/spfx-permission-audit.sppkg` to the tenant App Catalog.
3. Approve the existing `Directory.Read.All` request in SharePoint admin
   center. The Azure Resource Manager `user_impersonation` request is only
   needed by the web part (`apps/spfx-webpart`).
4. Upload the generated Copilot package through the supported Microsoft 365
   agent deployment flow.

The solution and Copilot component IDs are independent from the existing
webpart. No permission grants, revocations, package deletions, or other
authorization mutations are performed.

## Audit scope

The agent audits delegated grants held by the SharePoint Online Web Client
Extensibility service principal and correlates them with readable SPFx App
Catalog packages. Azure Function App scanning is removed from this component:
the production Microsoft 365 Copilot host renders it in a web view that blocks
the interactive Azure sign-in popup, so the component never requests an Azure
token and hides the Functions view. Use the SharePoint web part for Azure
Function App scanning. The tenant App Catalog is
always scanned; site collection App Catalogs are only scanned when the tool
sets `includeSiteCatalogs: true`. Scan issues are
reported as warnings and never block the Graph and SharePoint audit.
This is not a complete audit of every Entra application, application role
assignment, or application permission in the tenant.

Unrequested grants are not described as unused, and partial scan coverage is
explicitly surfaced in the component and model context.
