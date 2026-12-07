# SPFx Permission Audit

Monorepo for the read-only SPFx Permission Audit web part and its Microsoft 365
Copilot UX component.

The audit lists every delegated API permission granted to the SharePoint Online
Web Client Extensibility principal that SPFx uses, matches each one to the SPFx
packages that request it, and checks the Azure Function Apps that accept those
permissions. It is for administrators and never changes the tenant.

## Documentation

- [Overview and index](docs/README.md)
- [Goals and concepts](docs/overview.md)
- [Architecture](docs/architecture.md)
- [How the audit works](docs/how-it-works.md)
- [Copilot agent](docs/copilot-agent.md)
- [Security and permissions](docs/security.md)
- [Deployment and operations](docs/deployment.md)
- [Development guide](docs/development.md)

## Applications

- `apps/spfx-webpart`: existing SPFx 1.24.2 web part, with its original solution
  and component identities preserved.
- `apps/spfx-copilot`: independently deployed SPFx 1.24.2 Copilot component and
  declarative agent, generated with the official SharePoint Framework Yeoman
  generator.

Each application owns its `package.json`, `package-lock.json`, `node_modules`,
SPFx configuration, versioning, and production package. The repository root
only orchestrates isolated application commands; it does not define npm
workspaces or hoist SPFx dependencies.

Shared packages are host-independent:

- `packages/audit-core`: domain models, permission classification, correlation,
  deterministic queries, and transformation utilities.
- `packages/audit-services`: read-only Graph, SharePoint, and Azure scan
  orchestration through host-provided requester interfaces.
- `packages/audit-ui`: the audit application UI (React, Fluent UI) rendered by
  the web part and by the Copilot component, with its `AuditUiStrings`
  localized resources.

Applications install the shared packages as copies (`install-links=true`) so
React and Fluent UI resolve from each application. After changing a shared
package, run `npm run sync:packages` (or `sync:webpart` / `sync:copilot`) to
rebuild the packages and refresh the installed copies.

## Icon

`assets/icon.svg` (color) and `assets/icon-outline.svg` (white on transparent)
are the sources of the app icon. The web part manifest embeds `icon.svg` as its
toolbox `iconImageUrl` data URI. The Copilot agent package (`copilot/color.png`,
192×192, and `copilot/outline.png`, 32×32) and the web part's Teams icons are
PNG renders of the same files.

## Commands

```bash
npm run sync:packages
npm run test:webpart
npm run test:copilot
npm run build:webpart
npm run build:copilot
npm test
npm run build
```

Install dependencies from each application directory before building:

```bash
cd packages/audit-core && npm install
cd packages/audit-services && npm install
cd packages/audit-ui && npm install
cd apps/spfx-webpart && npm install
cd apps/spfx-copilot && npm install
```

Build and test order is deterministic from the root:

```bash
npm test
npm run build
```

See the application READMEs for deployment and configuration details.
