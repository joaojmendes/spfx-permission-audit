# Architecture

## Repository layout

```text
.
├── apps/
│   ├── spfx-webpart/        SharePoint web part (SPFx 1.24.2)
│   └── spfx-copilot/        SPFx Copilot UX component and declarative agent
├── packages/
│   ├── audit-core/          Domain model, correlation, classification, queries
│   ├── audit-services/      Read-only Graph, SharePoint and Azure scan
│   └── audit-ui/            Audit application UI (React, Fluent UI v9, Jotai)
├── assets/                  App icon sources (SVG)
├── scripts/sync-packages.mjs  Rebuilds shared packages and reinstalls their copies
└── docs/                    This documentation
```

The root `package.json` only orchestrates commands. It doesn't define npm
workspaces or hoist dependencies: each app owns its `package.json`,
`package-lock.json`, `node_modules`, SPFx configuration and version.

## Layers

```mermaid
flowchart TB
  subgraph Hosts
    WP["apps/spfx-webpart<br/>SpfxPermissionAuditWebPart"]
    CP["apps/spfx-copilot<br/>PermissionAuditCopilotComponent"]
  end
  UI["packages/audit-ui<br/>AuditApp, views, drawers, DetailsList"]
  SV["packages/audit-services<br/>createAuditDataSource, readFunctionApps"]
  CO["packages/audit-core<br/>models, buildPermissionRows,<br/>buildFunctionAppRows, runAuditQuery"]
  WP --> UI
  CP --> UI
  WP -->|"requesters (MSGraphClient, SPHttpClient, AadHttpClient)"| SV
  CP -->|"requesters (CopilotComponentContext clients)"| SV
  CP -->|runAuditQuery| CO
  UI --> SV
  UI --> CO
  SV --> CO
```

Dependencies only point down. `audit-core` has no runtime dependencies, and
none of the shared packages import SPFx HTTP clients.

| Package          | Responsibility                                                                                                                                                                                            | Key files                                                                                                                                                                                                                                                                                                                              |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `audit-core`     | Pure, host-independent logic: the audit types, permission correlation and classification, risk, the Function App evaluation, filtering, sorting, CSV, and the deterministic query engine used by Copilot. | [Audit.ts](../packages/audit-core/src/models/Audit.ts), [permissions.ts](../packages/audit-core/src/utils/permissions.ts), [functionApps.ts](../packages/audit-core/src/utils/functionApps.ts), [risk.ts](../packages/audit-core/src/classification/risk.ts), [runAuditQuery.ts](../packages/audit-core/src/queries/runAuditQuery.ts)  |
| `audit-services` | The scan: calls Microsoft Graph, SharePoint REST and Azure Resource Manager through **requester interfaces** the host provides, and builds the `IAuditSnapshot`. Holds the audit constants.               | [createAuditDataSource.ts](../packages/audit-services/src/services/createAuditDataSource.ts), [readFunctionApps.ts](../packages/audit-services/src/services/readFunctionApps.ts), [audit.ts](../packages/audit-services/src/constants/audit.ts), [Requesters.ts](../packages/audit-services/src/models/Requesters.ts)                  |
| `audit-ui`       | The audit application: access gate, snapshot loading, navigation, the Permissions, SPFx applications and Function Apps views, drawers, filters, summary cards, CSV export and the inline overview.        | [AuditApp.tsx](../packages/audit-ui/src/components/AuditApp.tsx), [AuditWorkspace.tsx](../packages/audit-ui/src/components/AuditWorkspace/AuditWorkspace.tsx), [auditState.ts](../packages/audit-ui/src/atoms/auditState.ts), [loc](../packages/audit-ui/loc)                                                                          |
| `spfx-webpart`   | SPFx host: creates the requesters from the web part context, reads the property pane settings, applies the SharePoint theme and renders `AuditApp`.                                                       | [SpfxPermissionAuditWebPart.ts](../apps/spfx-webpart/src/webparts/spfxPermissionAudit/SpfxPermissionAuditWebPart.ts), [requesters.ts](../apps/spfx-webpart/src/services/requesters.ts)                                                                                                                                                 |
| `spfx-copilot`   | Copilot host: maps tool properties to a query and an initial UI state, renders `AuditApp` inline or fullscreen, and reports the query result to Copilot as model context.                                 | [PermissionAuditCopilotComponent.tsx](../apps/spfx-copilot/src/copilotComponents/permissionAudit/PermissionAuditCopilotComponent.tsx), [resolveAuditPresentation.ts](../apps/spfx-copilot/src/utils/resolveAuditPresentation.ts), [createCopilotAuditDataSource.ts](../apps/spfx-copilot/src/adapters/createCopilotAuditDataSource.ts) |

## Design principles

- **Host independence.** `audit-services` depends on two small interfaces,
  `IHttpRequester` (`get`) and `IArmRequester` (`get` and `post`). Each host
  implements them with its own SPFx clients and maps errors to
  `AuditRequestError` (message and HTTP status). Tests implement them with
  fakes.
- **One snapshot, many views.** A run produces one immutable `IAuditSnapshot`.
  Views, filters, summary cards, drawers and Copilot queries are all pure
  functions of that snapshot, so the web part and the agent agree.
- **Deterministic answers.** Copilot doesn't compute findings. The component
  runs `runAuditQuery(snapshot, query)` and shares its typed result; the model
  only phrases it. See [Copilot agent](./copilot-agent.md).
- **Partial results over failures.** An unreadable catalog, resource or Function
  App becomes a scan issue; the rest of the audit still loads. Only the access
  check, the SPFx principal, its grants and the tenant settings are required.
- **Read-only.** There is no code path that writes to Graph, SharePoint or
  Azure. The only `POST` is the Azure Resource Graph query.

## Data source contract

Both hosts build the same data source:

```ts
createAuditDataSource({
  graph, // IHttpRequester for Microsoft Graph v1.0
  sharePoint, // IHttpRequester for SharePoint REST
  arm, // IArmRequester for https://management.azure.com, or undefined to skip Azure
  webAbsoluteUrl, // current site; its origin is the SharePoint CORS origin to check
  tenantId, // used for Azure portal links
  accountName, // shown on the access-denied card
  settings: { includeSiteCatalogs, additionalDefaultScopes },
}): IAuditDataSource; // { checkAccess(), loadSnapshot(signal) }
```

`checkAccess()` caches its result (a failed check is retried on the next call).
`loadSnapshot()` calls `checkAccess()` first and throws `AuditAccessError` for
non-administrators, so no audit data is requested for them.

| Setting                   | Web part                                           | Copilot component                                |
| ------------------------- | -------------------------------------------------- | ------------------------------------------------ |
| `arm` (Azure scan)        | Property pane _Scan Azure Function Apps_, on by default | Removed; no ARM client is created (the Copilot webview blocks the MSAL popup it needs) and the Functions view is hidden |
| `includeSiteCatalogs`     | Property pane, default off                         | Tool property `includeSiteCatalogs`, default off; the tenant catalog is always scanned |
| `additionalDefaultScopes` | Property pane, one `Resource, Permission` per line | None (built-in list only)                        |

## Runtime composition

### Web part

```mermaid
sequenceDiagram
  participant Page as SharePoint page
  participant WP as SpfxPermissionAuditWebPart
  participant DS as audit-services data source
  participant UI as audit-ui AuditApp
  Page->>WP: onInit()
  WP->>WP: read theme, subscribe to theme changes
  WP->>WP: create Graph, SharePoint and (optional) ARM requesters
  WP->>DS: createAuditDataSource(options)
  WP->>UI: render AuditApp(dataSource)
  UI->>DS: checkAccess()
  UI->>DS: loadSnapshot(signal)
  DS-->>UI: IAuditSnapshot
  Note over WP: Property pane changes are applied on Apply<br/>(non-reactive) and rebuild the data source.
```

### Copilot component

```mermaid
sequenceDiagram
  participant M as Microsoft 365 Copilot
  participant C as PermissionAuditCopilotComponent
  participant UI as audit-ui AuditApp
  participant Core as audit-core runAuditQuery
  M->>C: PermissionAuditTool(properties)
  C->>C: resolveAuditPresentation(properties) → query + initial state
  C->>UI: render AuditApp (overview inline, workspace fullscreen)
  UI-->>C: onSnapshotLoaded(snapshot)
  C->>Core: runAuditQuery(snapshot, query)
  C->>M: copilotBridge.updateModelContextAsync(text, structuredContent)
  UI->>C: onExpand()
  C->>M: requestDisplayModeAsync("fullscreen")
```

## UI composition

```text
AuditApp                    IdPrefixProvider, FluentProvider, ErrorBoundary, Jotai store
└── AuditWorkspace          access gate (useAdminAccess): skeleton, denied card or content
    └── AuditContent        snapshot loading (useAuditSnapshot), focus handling
        ├── AuditOverview   variant "overview": summary tiles or the focused item (Copilot inline)
        └── AuditShell      variant "workspace": header, navigation, issues bar
            ├── PermissionsView    → PermissionDrawer, FiltersDrawer, SummaryCards
            ├── ApplicationsView   → ApplicationDrawer
            └── FunctionAppsView   → FunctionAppDrawer
```

- **State.** Each `AuditApp` creates its own Jotai store (`createAuditStore`)
  holding the view, searches, filters, sort orders and the item whose drawer
  should open. Hosts can preset it with `initialState`; the store is recreated
  only when that preset changes, so re-renders and inline/fullscreen switches
  keep the loaded data and the user's choices.
- **Layout.** `useAppLayout` sizes the app to its container (or to an explicit
  `height`/`minHeight`), switches to a compact mobile layout on narrow widths
  and controls the navigation panel.
- **Lists.** `controls/DetailsList` is a virtualized list with sortable,
  resizable columns, grouping, selection and shimmer rows.
- **Strings.** UI text comes from the `AuditUiStrings` AMD module in
  `packages/audit-ui/loc`; each app maps it in its `config/config.json`.

## Shared package installation

Apps install the shared packages from `file:../../packages/*` with
`install-links=true` (in each app's `.npmrc`). npm then installs **copies**
instead of symlinks, so React, Fluent UI and Jotai resolve from the app's own
`node_modules` and the SPFx bundle has a single copy of each.

Because npm doesn't refresh copies on a plain `npm install`,
[scripts/sync-packages.mjs](../scripts/sync-packages.mjs) rebuilds
`audit-core`, `audit-services` and `audit-ui` in that order, deletes each app's
`node_modules/@spfx-permission-audit` and reinstalls it. Run it after every
shared package change (`npm run sync:packages`, `sync:webpart` or
`sync:copilot`).

## Build outputs

| Project          | Build                                                     | Output                                                                                  |
| ---------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `audit-core`     | `tsc`                                                     | `lib/` (CommonJS and type declarations)                                                 |
| `audit-services` | `tsc`                                                     | `lib/`                                                                                  |
| `audit-ui`       | `tsc` twice                                               | `lib/` (ES modules, used by the SPFx bundle) and `lib-commonjs/` (used by Jest)         |
| `spfx-webpart`   | `heft test --clean --production && heft package-solution` | `sharepoint/solution/spteck-spfx-permission-audit.sppkg`                               |
| `spfx-copilot`   | same                                                      | `sharepoint/solution/spfx-permission-audit.sppkg` and `teams/permissionaudit-agent.zip` |

## Identifiers

| Item                         | ID                                     |
| ---------------------------- | -------------------------------------- |
| Web part solution            | `3960ed52-5629-4ea2-bcd9-87e0691ebcc1` |
| Web part feature             | `0aa65879-bcea-45b9-beca-52532b8ed512` |
| Web part component           | `a1151675-524f-4a37-adff-ee04f948697f` |
| Copilot solution             | `29e808a2-89fb-48c6-844d-ed93817d47ee` |
| Copilot feature              | `fcc02d5b-f73e-4061-9a32-4edb2b9a195e` |
| Copilot component            | `06c2e289-d8e1-4466-830c-10c346026e31` |
| Copilot app (Teams manifest) | `40b10657-88c7-42a2-8bf9-1c59b42dfc3f` |

The web part keeps its original solution and component IDs; the Copilot
solution is independent, so the two packages are deployed and versioned
separately.
