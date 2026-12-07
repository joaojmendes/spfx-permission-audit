# SPFx Permission Audit documentation

SPFx Permission Audit is a read-only tool for Microsoft 365 administrators. It
answers three questions about the SharePoint Framework (SPFx) API access in a
tenant:

1. **What has been granted?** Every delegated API permission held by the
   _SharePoint Online Web Client Extensibility_ enterprise application, the
   single principal all SPFx solutions use to call APIs.
2. **Who needs it?** Which SPFx packages in the App Catalogs request each
   permission, and which requests have not been granted.
3. **Can the backends receive it?** Which Azure Function Apps accept tokens for
   the SPFx-granted APIs, and whether their authentication and CORS settings
   allow or block SPFx.

It runs in two places, with the same engine and the same results:

- a **SharePoint web part** (`apps/spfx-webpart`)
- a **Microsoft 365 Copilot agent** with an interactive SPFx Copilot component
  (`apps/spfx-copilot`)

## Documents

| Document                                     | Read it to learn                                                                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| [Goals and concepts](./overview.md)          | The problem, goals and non-goals, the intended audience, and the SPFx and Entra concepts the audit is built on.  |
| [Architecture](./architecture.md)            | The repository layout, the layered packages, how the two hosts are composed, and the build pipeline.             |
| [How the audit works](./how-it-works.md)     | The audit pipeline step by step: data collection, correlation, classification, risk, and the Function App check. |
| [Copilot agent](./copilot-agent.md)          | The declarative agent, the tool schema and query intents, inline and fullscreen display, and model context.      |
| [Security and permissions](./security.md)    | Required roles and API permissions, the shared-principal trade-off, the read-only guarantee and data handling.   |
| [Deployment and operations](./deployment.md) | Building, deploying and configuring both packages, and troubleshooting scan issues.                              |
| [Development guide](./development.md)        | Local setup, the shared package sync model, tests, the preview server, and how to extend the audit.              |

The application READMEs, [spfx-webpart](../apps/spfx-webpart/README.md) and
[spfx-copilot](../apps/spfx-copilot/README.md), are the short reference for each
package.

## Quick facts

| Item                          | Value                                                                                                           |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------- |
| SPFx version                  | 1.24.2 (React 18, TypeScript 5.8, Fluent UI v9)                                                                 |
| Node.js                       | 22.14+ (22.x), 24.x or 26.x                                                                                     |
| Audited principal             | SharePoint Online Web Client Extensibility, `08e18876-6177-487e-b8b5-cf950c1e598c`                              |
| Who can run it                | Active Global Administrator, SharePoint Administrator or Global Reader                                          |
| API permissions requested     | Microsoft Graph `Directory.Read.All`, Azure Resource Manager `user_impersonation`                               |
| Writes, grants or revocations | None. Every call is a read.                                                                                     |
| Web part package              | `spteck-spfx-permission-audit.sppkg` (solution `3960ed52-5629-4ea2-bcd9-87e0691ebcc1`)                         |
| Copilot packages              | `spfx-permission-audit.sppkg` (solution `29e808a2-89fb-48c6-844d-ed93817d47ee`) and `permissionaudit-agent.zip` |
