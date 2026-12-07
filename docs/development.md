# Development guide

## Setup

Requirements: Node.js 22.14+ (22.x), 24.x or 26.x, and access to a Microsoft
365 developer or test tenant for the hosted workbenches.

Install the shared packages' dependencies, then build them and install both
apps from the repository root:

```bash
(cd packages/audit-core && npm install)
(cd packages/audit-services && npm install)
(cd packages/audit-ui && npm install)
npm run sync:packages
```

`sync:packages` builds `audit-core`, `audit-services` and `audit-ui`, then
runs `npm install` in each app with fresh copies of the shared packages.

## The shared package sync model

Apps depend on `file:../../packages/*` with `install-links=true` (in each app's
`.npmrc`), so npm installs **copies**, not symlinks. That keeps a single React,
Fluent UI and Jotai in each SPFx bundle, resolved from the app.

The catch: an app doesn't see a shared package change until the copy is
refreshed. **After changing anything in `packages/`, run:**

```bash
npm run sync:packages   # both apps
npm run sync:webpart    # web part only
npm run sync:copilot    # Copilot only
```

See [Architecture](./architecture.md#shared-package-installation) for details.

## Commands

From the repository root:

| Command                                             | Does                                                   |
| --------------------------------------------------- | ------------------------------------------------------ |
| `npm test`                                          | Sync, then `audit-core`, web part and Copilot tests    |
| `npm run build`                                     | Sync, then production builds and packages of both apps |
| `npm run build:packages`                            | Build the shared packages only                         |
| `npm run test:core`, `test:webpart`, `test:copilot` | Test one project                                       |
| `npm run build:webpart`, `build:copilot`            | Build one app (sync first if shared packages changed)  |
| `npm run clean:webpart`, `clean:copilot`            | `heft clean`                                           |

In `apps/spfx-webpart`:

| Command           | Does                                                                                                                  |
| ----------------- | --------------------------------------------------------------------------------------------------------------------- |
| `npm run preview` | Isolated React preview with synthetic data at `http://127.0.0.1:4322` (`?dark` for the dark theme). No tenant needed. |
| `npm start`       | Serves the web part to the SharePoint hosted workbench (`https://{tenantDomain}/_layouts/workbench.aspx`).            |
| `npm test`        | Build and Jest                                                                                                        |
| `npm run build`   | Production build and `sharepoint/solution/spteck-spfx-permission-audit.sppkg`                                        |

In `apps/spfx-copilot`:

| Command         | Does                                                                                                     |
| --------------- | -------------------------------------------------------------------------------------------------------- |
| `npm start`     | Serves the component to the Copilot Workbench (`https://{tenantDomain}/_layouts/CopilotWorkbench.aspx`). |
| `npm test`      | Build and Jest                                                                                           |
| `npm run build` | Production build, `spfx-permission-audit.sppkg` and `teams/permissionaudit-agent.zip`                    |

The hosted workbenches call real tenant APIs, so the signed-in user needs an
admin role and the API access requests must be approved (see
[Security and permissions](./security.md)). In the Copilot Workbench, the
default form values open the whole audit.

## Tests

| Project        | Runner                         | Covers                                                                                                                                                                                                                                                                             |
| -------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `audit-core`   | `node --test` on the built lib | `runAuditQuery` intents, coverage and warnings ([test](../packages/audit-core/test/runAuditQuery.test.cjs))                                                                                                                                                                        |
| `spfx-webpart` | Jest through Heft              | The data source with fake requesters, permission and Function App logic, the `AuditApp` UI, and the `DetailsList`, search and field controls ([src/tests](../apps/spfx-webpart/src/tests), [services](../apps/spfx-webpart/src/services), [utils](../apps/spfx-webpart/src/utils)) |
| `spfx-copilot` | Jest through Heft              | Request resolution and model context ([utils](../apps/spfx-copilot/src/utils))                                                                                                                                                                                                     |

In the web part, Jest maps the `AuditUiStrings` and web part string modules to
the English catalogs through `apps/spfx-webpart/config/jest`.

## Conventions

- TypeScript `strict` everywhere ([tsconfig.base.json](../tsconfig.base.json)).
- Prettier: 80 columns, two spaces, double quotes, semicolons, trailing commas,
  LF ([.prettierrc.json](../.prettierrc.json)).
- ESLint with the SPFx configuration, per app (`eslint.config.js`).
- Keep `audit-core` free of runtime dependencies and of SPFx, and
  `audit-services` free of SPFx clients: hosts pass requesters.
- Everything stays read-only. Don't add calls that write to Graph, SharePoint
  or Azure.
- UI text goes in [loc](../packages/audit-ui/loc) (`mystrings.d.ts` and
  `en-us.js`), not in components.

## Extending the audit

### Add a Microsoft default scope

Add it to `MICROSOFT_DEFAULT_SCOPES` in
[packages/audit-services/src/constants/audit.ts](../packages/audit-services/src/constants/audit.ts),
using the API's display name as `resource`, then run `npm run sync:packages`.
Tenant-specific additions don't need a code change: use the web part's
_Additional Microsoft default permissions_ setting.

> The web part's `src/constants/audit.ts` keeps a copy of the audit constants
> for its requesters and the preview. The audit itself uses the constants in
> `audit-services`; keep the copy in sync when you change the list.

### Change the risk rules

Edit `RISK_RULES` in
[packages/audit-core/src/classification/risk.ts](../packages/audit-core/src/classification/risk.ts).
Rules are regular expressions on the scope name and the first match wins, so
put more specific rules first. Add cases to
[permissions.test.ts](../apps/spfx-webpart/src/utils/permissions.test.ts).

### Add a Function App finding

1. Add the finding to `FunctionFinding` in
   [Audit.ts](../packages/audit-core/src/models/Audit.ts).
2. Raise it in `getFunctionFindings` in
   [functionApps.ts](../packages/audit-core/src/utils/functionApps.ts), and add
   it to `BLOCKING_FINDINGS` if it prevents SPFx calls.
3. If it needs new configuration, read it in
   [readFunctionApps.ts](../packages/audit-services/src/services/readFunctionApps.ts)
   and add the field to `IFunctionAppConfig`. Use read endpoints that don't
   return secrets.
4. Add its title and explanation to the UI strings and the
   [FunctionAppDrawer](../packages/audit-ui/src/components/FunctionAppDrawer/FunctionAppDrawer.tsx).
5. Add tests to [functionApps.test.ts](../apps/spfx-webpart/src/utils/functionApps.test.ts).

### Add a Copilot query intent

1. Add the intent and, if needed, a result type in
   [AuditQuery.ts](../packages/audit-core/src/models/AuditQuery.ts).
2. Handle it in `runAuditQuery` in
   [runAuditQuery.ts](../packages/audit-core/src/queries/runAuditQuery.ts), with
   tests in [runAuditQuery.test.cjs](../packages/audit-core/test/runAuditQuery.test.cjs).
3. Add it to the tool schema in
   [PermissionAuditCopilotComponentProperties.ts](../apps/spfx-copilot/src/copilotComponents/permissionAudit/PermissionAuditCopilotComponentProperties.ts).
4. Add it to `INTENTS` and map it to an initial view in `toInitialState` in
   [resolveAuditPresentation.ts](../apps/spfx-copilot/src/utils/resolveAuditPresentation.ts),
   with tests next to it.
5. If the result has a new `kind`, count it in
   [buildAuditModelContext.ts](../apps/spfx-copilot/src/utils/buildAuditModelContext.ts)
   and show it in the overview ([AuditOverview.tsx](../packages/audit-ui/src/components/AuditOverview/AuditOverview.tsx)).
6. Describe when to use it in
   [instruction.txt](../apps/spfx-copilot/copilot/instruction.txt), and add a
   conversation starter if it's a common question.

### Host the audit somewhere else

Implement `IHttpRequester` for Microsoft Graph v1.0 and SharePoint REST, and
optionally `IArmRequester` for Azure Resource Manager, throwing
`AuditRequestError` with the HTTP status on failures. Pass them to
`createAuditDataSource`, and render `AuditApp` from `audit-ui` inside an
`SPFxControlsProvider`. The two apps are working examples:
[requesters.ts](../apps/spfx-webpart/src/services/requesters.ts) and
[createCopilotAuditDataSource.ts](../apps/spfx-copilot/src/adapters/createCopilotAuditDataSource.ts).

## Suggested improvements

- **Snapshots and trends**: store a JSON snapshot per run to show added or
  removed grants over time.
- **Usage evidence**: correlate with Microsoft Entra sign-in logs or Microsoft
  Graph usage reports before recommending removal.
- **Per-user grants**: resolve the users behind _Specific users_ grants (needs
  `User.ReadBasic.All`).
- **Multi-geo**: add satellite-geo App Catalog URLs.
