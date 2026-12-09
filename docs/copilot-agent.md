# Copilot agent

`apps/spfx-copilot` brings the audit into Microsoft 365 Copilot. It has two
parts:

- an **SPFx Copilot UX component** (`PermissionAuditCopilotComponent`) that
  renders the audit inside the Copilot conversation, and
- a **declarative agent** (_PermissionAudit Agent_) whose instructions tell
  Copilot when and how to call the component's tool.

Copilot only chooses the query. The component loads the audit with the user's
own permissions, runs the query with the same deterministic engine as the web
part, shows the result, and reports it back to Copilot. The model doesn't
calculate or infer findings.

## Conversation flow

```mermaid
sequenceDiagram
  actor U as Administrator
  participant M as Copilot
  participant C as Permission audit component
  participant A as Graph, SharePoint, Azure
  U->>M: "Which SPFx applications use Application.ReadWrite.All?"
  M->>C: PermissionAuditTool { intent: "permissionUsage", permission: "Application.ReadWrite.All" }
  C->>C: resolveAuditPresentation → query + initial view, search, filters
  C->>A: access check, then the audit (read-only, user's permissions)
  A-->>C: snapshot
  C->>C: runAuditQuery(snapshot, query)
  C-->>U: inline answer: details card or matching items
  C->>M: updateModelContextAsync(summary + structured metadata)
  M-->>U: answer phrased from the typed result
  U->>C: select a tile or "open the full audit"
  C->>M: requestDisplayModeAsync("fullscreen")
```

## Packaging

| File                                                                                                                                                      | Purpose                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [PermissionAuditCopilotComponent.manifest.json](../apps/spfx-copilot/src/copilotComponents/permissionAudit/PermissionAuditCopilotComponent.manifest.json) | Component `06c2e289-…`, `componentType: CopilotComponent`, `copilotType: Ux`, display modes `inline` and `fullscreen`, and the tool `PermissionAuditTool`. |
| [PermissionAuditCopilotComponentProperties.ts](../apps/spfx-copilot/src/copilotComponents/permissionAudit/PermissionAuditCopilotComponentProperties.ts)   | The tool's properties, defined with Zod and exported as a JSON Schema (draft 7) that the manifest references.                                              |
| [config/copilot-agent.json](../apps/spfx-copilot/config/copilot-agent.json)                                                                               | The packaged agent name and description, and the components it uses.                                                                                       |
| [copilot/declarativeAgent.json](../apps/spfx-copilot/copilot/declarativeAgent.json)                                                                       | Declarative agent v1.8: instructions file, conversation starters and the `permissionAuditAction` action.                                                   |
| [copilot/instruction.txt](../apps/spfx-copilot/copilot/instruction.txt)                                                                                   | The agent instructions: intent mapping and guardrails.                                                                                                     |
| [copilot/ai-plugin.json](../apps/spfx-copilot/copilot/ai-plugin.json)                                                                                     | Plugin v2.4 metadata (`permissionAudit` namespace).                                                                                                        |
| [copilot/manifest.json](../apps/spfx-copilot/copilot/manifest.json)                                                                                       | Microsoft 365 app manifest v1.29 (app `40b10657-…`) and the icons.                                                                                         |

`npm run build` produces the SharePoint package
`sharepoint/solution/spfx-permission-audit.sppkg` and the agent package
`teams/permissionaudit-agent.zip`. In the generated `ai-plugin.json`, the SPFx
build adds a `RemoteMCPServer` runtime for all functions, with the
`{{TENANT_MCP_URL}}` placeholder as its URL.

## Tool properties

All properties are optional.

| Property              | Type                                               | Meaning                                                        |
| --------------------- | -------------------------------------------------- | -------------------------------------------------------------- |
| `intent`              | See [Intents](#intents)                            | The deterministic query to run.                                |
| `permission`          | string                                             | Permission or scope name, such as `User.Read`.                 |
| `resource`            | string                                             | API display name, app ID or App ID URI.                        |
| `applicationName`     | string                                             | SPFx application or Azure Function App name.                   |
| `applicationId`       | string                                             | SPFx product ID.                                               |
| `risk`                | `high`, `medium`, `low`                            | Risk level.                                                    |
| `deploymentStatus`    | `deployed`, `notDeployed`                          | Filter by deployment state.                                    |
| `functionAppStatus`   | `ok`, `review`, `blocked`, `notSpfx`, `unreadable` | Filter Function Apps by status.                                |
| `includeFunctionApps` | boolean                                            | Scan Azure Function Apps. Off by default in the Copilot component; `true` enables the Azure scan. |
| `includeSiteCatalogs` | boolean                                            | Also scan site collection App Catalogs. Off by default; the tenant App Catalog is always scanned. |

Text values are trimmed, and matching is case-insensitive and by substring. A
permission matches the scope name or its display name. A resource matches the
API display name, app ID or any of its aliases.

### Azure Function App scan

The Azure Resource Manager scan is **off by default** in the Copilot
component: the production Microsoft 365 Copilot host renders the component in
a web view that blocks the interactive Azure sign-in popup, so the scan
cannot authenticate there (`popup_window_error`). When it is off, the
Functions view is hidden in the component and the `functionAppAudit` intent
returns an empty result with an explanation. Set `includeFunctionApps: true`
to enable the scan; in the SharePoint web part the scan stays on by default
because popups work in a regular browser. The ARM client is created lazily on
the first request, so an Azure sign-in failure can never fail the audit
configuration.

When the scan runs but Azure sign-in or RBAC fails, the rest of the audit
still completes: the failure is reported as a scan warning, the Azure scan
status is marked partial, and the audit never reports an incomplete Azure
scan as successful.

### App Catalog scanning

The tenant App Catalog is always scanned. Site collection App Catalogs are
skipped by default; set `includeSiteCatalogs: true` (for example when the
user explicitly asks to include site catalogs) to scan them as well. This
setting is independent of `includeFunctionApps`. A site catalog that cannot
be read is reported as a scan issue without losing the tenant catalog
results.

## Intents

[`runAuditQuery`](../packages/audit-core/src/queries/runAuditQuery.ts) answers
each intent from the snapshot. Results are sorted, so the same snapshot always
gives the same answer.

| Intent                   | Returns                                                                                                        | Uses                                                                    | Opens on                                         |
| ------------------------ | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------ |
| `permissionUsage`        | Matching grants that at least one package requests, and those packages. Needs `permission` or `resource`.      | `permission`, `resource`, `risk`, `deploymentStatus`                    | Permissions, searched for the permission and API |
| `permissionDetails`      | Matching grants (all grants when nothing is given).                                                            | same                                                                    | Permissions                                      |
| `highRiskPermissions`    | Grants of the given risk, `high` by default.                                                                   | same                                                                    | Permissions, filtered by risk                    |
| `unrequestedPermissions` | Grants no scanned package requests, with the warning that this doesn't prove they're unused.                   | same                                                                    | Permissions, filtered to _Not requested_         |
| `pendingPermissions`     | Packages with at least one requested permission that isn't granted.                                            | `applicationName`, `applicationId`, `deploymentStatus`                  | SPFx applications                                |
| `appPermissions`         | Matching packages with their requested and not granted permissions.                                            | same                                                                    | SPFx applications, searched for the application  |
| `functionAppAudit`       | Matching Function Apps. Empty, with an explanation, when the Azure scan is off.                                | `applicationName` (Function App), `resource` (API), `functionAppStatus` | Function Apps, searched and filtered by status   |
| `auditSummary`           | Counts: granted, high risk, not requested, scanned, deployed and pending packages, and blocking Function Apps. | none                                                                    | Permissions                                      |

For permission intents, `deploymentStatus: deployed` keeps grants requested by
a deployed package, and `notDeployed` keeps grants requested only by packages
that aren't deployed.

### Resolving incomplete requests

[`resolveAuditPresentation`](../apps/spfx-copilot/src/utils/resolveAuditPresentation.ts)
never fails on a request. A missing or unknown intent is inferred:

1. `permission` or `resource` given → `permissionDetails`
2. `applicationName` or `applicationId` given → `appPermissions`
3. `functionAppStatus` given → `functionAppAudit`
4. otherwise → `auditSummary`

`permissionUsage` without a permission or resource is what the Copilot
Workbench form sends by default, so it's treated as "open the whole audit".
App ID URIs (values with `://`) aren't added to the search box, because search
doesn't cover aliases; the focus query still matches them.

## Display modes

| Mode           | What it shows                                                                                                                                                                                                                                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Inline**     | The mobile-first overview, at least 600px tall: permission summary tiles and tiles for SPFx applications and Function Apps. When the request names a permission, application or Function App, it shows that item's details card, or the matching items when several match. Selecting a tile expands to fullscreen on that view and filter. |
| **Fullscreen** | The full audit application, identical to the web part, opened on the view, search and filters of the request. When the request matches exactly one item, its drawer opens. It fills the host container and switches to the mobile layout below 768px.                                                                                      |

The audit loads once. Switching between inline and fullscreen keeps the loaded
data, the view and the filters. The component follows the Copilot light or dark
theme.

## Model context

When the snapshot loads, the component runs the query and calls
`copilotBridge.updateModelContextAsync` with
([buildAuditModelContext.ts](../apps/spfx-copilot/src/utils/buildAuditModelContext.ts)):

- **Text**: the result title and summary, for example _SPFx applications using
  the permission: 1 matching granted permission found._
- **Structured content**: product and scope, intent, result count, load time,
  coverage (catalogs, readable catalogs, scanned packages, Azure scan status)
  and up to six scan warnings.

Copilot receives this summary, not the full lists of permissions and packages:
the details stay in the component the user sees.

## Guardrails

The [instructions](../apps/spfx-copilot/copilot/instruction.txt) tell the agent
to:

- call `PermissionAuditTool` with exactly one intent, and map names into fields
  without inventing identifiers;
- treat the typed tool result as the source of truth, and not calculate, infer
  or fabricate findings;
- never call unrequested grants unused, never infer runtime usage from package
  declarations, and never claim absence across catalogs or subscriptions it
  couldn't read;
- mention scan warnings and partial coverage;
- keep recommendations read-only, and never present a revocation as safe only
  because no package requests the permission;
- state the scope: delegated grants of the SPFx principal, readable App Catalog
  packages and accessible Function Apps, not every Entra application or
  application permission.

## Conversation starters

| Title                   | Prompt                                                           | Typical tool call                                            |
| ----------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------ |
| Permission usage        | Which SPFx applications use Application.ReadWrite.All?           | `permissionUsage`, `permission: "Application.ReadWrite.All"` |
| High-risk grants        | Show high-risk API permissions granted to SPFx.                  | `highRiskPermissions`                                        |
| All granted permissions | Show me all permissions assigned to the SPFx client application. | no properties (whole audit)                                  |
| Pending permissions     | Which SPFx applications have pending API permissions?            | `pendingPermissions`                                         |
| Blocking Function Apps  | Which Azure Function Apps are blocking SPFx?                     | `functionAppAudit`, `functionAppStatus: "blocked"`           |
| All SPFx applications   | Show all scanned SPFx applications and their permissions.        | `appPermissions`                                             |

## Differences from the web part

| Aspect                                   | Web part              | Copilot component                   |
| ---------------------------------------- | --------------------- | ----------------------------------- |
| Site collection App Catalogs             | Property pane setting | `includeSiteCatalogs` tool property, off by default |
| Additional Microsoft default permissions | Property pane setting | Built-in list only                  |
| Azure Function App scan                  | Property pane setting, on by default | `includeFunctionApps` tool property, off by default (view hidden when off) |
| Initial view                             | Permissions           | From the request                    |
| Theme                                    | SharePoint site theme | Copilot light or dark theme         |
