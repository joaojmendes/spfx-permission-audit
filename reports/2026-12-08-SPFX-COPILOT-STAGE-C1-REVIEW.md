# STAGE C.1 — Copilot Site Catalog Defaults, ARM Policy Update, Authentication Hardening & Regression Tests

Date: 2026-12-08
Branch: `experiment/qwen4-35b-a3b-q8` (HEAD `44fc531`, uncommitted working tree)
Target: `apps/spfx-copilot`

## 1. Executive summary

STAGE C.1 implemented the site-catalog opt-in policy, hardened ARM error
classification, fixed the Copilot Bridge publication races, and updated the
agent instructions and docs. Mid-stage the repository owner issued a
superseding product decision: **the Azure Function App scan must be ON by
default for every Copilot intent** (the "Azure Function App scan is off"
message was unacceptable). The earlier C.1 brief's "general queries skip ARM
by default" policy was therefore replaced with `includeFunctionApps ?? true`.
This is safe because the lazy ARM client and error isolation (STAGE B fix)
keep any Azure sign-in failure inside the scan as a warning.

All tests and builds pass: copilot 54/54, web part 69/69, audit-core 5/5.
Nothing was committed or pushed.

## 2. Modified files

| File | Change |
| ---- | ------ |
| `apps/spfx-copilot/src/utils/resolveFunctionAppScan.ts` | Default flipped to `true` (owner decision) |
| `apps/spfx-copilot/src/utils/resolveFunctionAppScan.test.ts` | Default-on expectation for every intent |
| `apps/spfx-copilot/src/adapters/createCopilotAuditDataSource.ts` | `includeSiteCatalogs` parameter (default `false`); ARM 403 classification by structured code; `user_cancelled` message fix |
| `apps/spfx-copilot/src/adapters/createCopilotAuditDataSource.test.ts` | Config matrix, RBAC vs non-RBAC 403, unreadable 403 body, cancelled sign-in tests |
| `apps/spfx-copilot/src/copilotComponents/permissionAudit/PermissionAuditCopilotComponent.tsx` | Passes `includeSiteCatalogs`; publication sequence + disposal guard in `_handleSnapshot` |
| `apps/spfx-copilot/src/copilotComponents/permissionAudit/PermissionAuditCopilotComponent.test.ts` | 3 concurrency regression tests; updated data-source call assertions |
| `apps/spfx-copilot/src/copilotComponents/permissionAudit/PermissionAuditCopilotComponentProperties.ts` | `includeSiteCatalogs` Zod property; `includeFunctionApps` description updated |
| `apps/spfx-copilot/src/models/PermissionAuditComponentModels.ts` | `includeSiteCatalogs?: boolean` |
| `apps/spfx-copilot/src/models/AuditAdapterModels.ts` | `IArmResponseBody` type |
| `apps/spfx-copilot/copilot/instruction.txt` | Azure scan on by default; site catalogs opt-in |
| `docs/copilot-agent.md`, `docs/security.md`, `docs/architecture.md`, `apps/spfx-copilot/README.md` | Policy documentation aligned |
| `apps/spfx-copilot/teams/.copilot-agent-hotfix.json` | Build artifact (version/hash bump from `npm run build`) |

## 3. Site catalog configuration and defaults

- Tool property `includeSiteCatalogs?: boolean` added to the Zod schema and
  exported JSON Schema
  ([PermissionAuditCopilotComponentProperties.ts:53](../apps/spfx-copilot/src/copilotComponents/permissionAudit/PermissionAuditCopilotComponentProperties.ts:53));
  verified in the built schema output.
- Resolved in the component with `?? false`
  ([PermissionAuditCopilotComponent.tsx:74](../apps/spfx-copilot/src/copilotComponents/permissionAudit/PermissionAuditCopilotComponent.tsx:74))
  and passed as a third adapter parameter
  ([createCopilotAuditDataSource.ts:226](../apps/spfx-copilot/src/adapters/createCopilotAuditDataSource.ts:226)).
- The shared query engine (`IAuditQuery`) was **not** modified; the setting
  stays a Copilot tool/configuration property, as the brief allowed.
- The tenant App Catalog is always scanned: `loadCatalogs` in
  `packages/audit-services/src/services/createAuditDataSource.ts` reads the
  tenant catalog unconditionally; `settings.includeSiteCatalogs` only gates
  site collection catalog enumeration.
- The web part is untouched; its manifest default remains `false`.

## 4. ARM authentication review — policy change

**Superseding owner decision (this session):** the Azure Function App scan
must always be active by default. Implemented in
[resolveFunctionAppScan.ts:12](../apps/spfx-copilot/src/utils/resolveFunctionAppScan.ts:12):

```ts
return query.includeFunctionApps ?? true;
```

| Setting | General Copilot query | Function App query |
| ------- | --------------------- | ------------------ |
| `includeSiteCatalogs` | `false` | `false` |
| `includeFunctionApps` | `true` (was `false`) | `true` |

Both support explicit `true`/`false` overrides independently. No automatic
ARM token acquisition was reintroduced at configuration time: the AadHttpClient
is still created lazily on the first ARM request
([createCopilotAuditDataSource.ts:157-172](../apps/spfx-copilot/src/adapters/createCopilotAuditDataSource.ts:157)),
so an unavailable Azure sign-in degrades to a scan warning, never a
configuration failure. The web part's own property pane default is unchanged.

## 5. Concurrency corrections

`_handleSnapshot` previously latched only by snapshot identity and reset the
latch unconditionally on failure. Now
([PermissionAuditCopilotComponent.tsx:100-140](../apps/spfx-copilot/src/copilotComponents/permissionAudit/PermissionAuditCopilotComponent.tsx:100)):

- Each publication takes a monotonic sequence number (`_publication`).
- Only the newest, non-disposed publication may clear the latch
  (`isCurrent()`), so an older failure cannot reset a newer publication's
  state.
- A newer snapshot supersedes an older pending delivery.
- `onTeardown` sets `_disposed`, so late completions after teardown never
  touch component state.

Deterministic regression tests were added covering: older failure after newer
success, newer snapshot superseding an older pending delivery, and teardown
during publication (`PermissionAuditCopilotComponent.test.ts`, "snapshot
publication concurrency" describe block). No state-management framework was
introduced.

## 6. Error classification

[createCopilotAuditDataSource.ts:85-125](../apps/spfx-copilot/src/adapters/createCopilotAuditDataSource.ts:85):

- Only ARM error codes `AuthorizationFailed`, `LinkedAuthorizationFailed`,
  `LinkedUnauthorized` are labelled "Azure RBAC denied"; any other 403
  (e.g. `ConditionalAccessDenied`) keeps its structured code and message.
- The HTTP status is always preserved via `AuditRequestError(message, status)`.
- `user_cancelled` no longer implies missing consent: it now says the sign-in
  was cancelled in the browser and can be retried.
- Consent/Conditional Access (AADSTS codes), network/CORS and unknown
  failures remain distinguished in `armError()`.
- No tokens, Authorization headers or response bodies are logged or embedded.
- ARM failures stay isolated: `loadFunctionApps` in audit-services converts
  them into issues plus `functionApps.error`, so Graph/SharePoint results are
  unaffected and coverage is reported as partial.

## 7. Test and build results

Commands run from the respective package directories:

| Command | Result |
| ------- | ------ |
| `apps/spfx-copilot`: `npm test` (heft test --clean) | **54/54 pass** (was 46; +8 new) |
| `apps/spfx-copilot`: `npx eslint --ext .ts,.tsx src` | clean |
| `apps/spfx-copilot`: `npm run build` | success; JSON Schema verified to contain `includeSiteCatalogs` and updated `includeFunctionApps` descriptions |
| `apps/spfx-webpart`: `npm test` | **69/69 pass** (no regressions) |
| `apps/spfx-webpart`: `npm run build` | success |
| `packages/audit-core`: `npm test` | **5/5 pass** |

New/updated test coverage:

- Config matrix: `includeSiteCatalogs` × `includeFunctionApps`
  (undefined/undefined, false/false, true/false, false/true, true/true) in
  `createCopilotAuditDataSource.test.ts` and
  `resolveFunctionAppScan.test.ts`.
- Explicit `true`/`false` preservation for both settings; defaults applied
  consistently.
- Incomplete `permissionUsage` fallback preserves `includeFunctionApps`
  (existing tests still pass; the fallback path is unchanged).
- ARM failure isolation (lazy client, retry after failure) — existing tests.
- Non-RBAC 403 not mislabelled; unreadable 403 body keeps status; cancelled
  sign-in message — new tests.
- Bridge concurrency: 3 new deterministic race tests.
- Web part regressions: full suite re-run, 69/69.

## 8. Remaining limitations

- **No production authentication verification.** All ARM behaviour is verified
  against mocked HTTP clients; real Microsoft 365 Copilot host behaviour
  (AADSTS challenges, Conditional Access, popup policy) requires manual
  verification (section 9).
- With the Azure scan on by default, users without Azure RBAC/consent will
  now see a scan warning on every Copilot query instead of a silent skip.
  This is the intended trade-off of the owner's decision.
- `includeSiteCatalogs` is a Copilot tool property only; the declarative
  agent must set it explicitly when the user asks for site catalogs.
- The `teams/.copilot-agent-hotfix.json` version/hash bump is a build
  artifact of `npm run build`.

## 9. Manual Microsoft 365 Copilot verification steps

1. Package and sideload the copilot package (`gulp serve` / Teams app
   upload) on a tenant where the user has **no** Azure Reader role.
2. Ask a general question ("what permissions does the SPFx client
   application have?"). Expect: audit renders, Azure scan runs by default,
   and on ARM failure a scan warning + partial coverage appears — the
   Graph/SharePoint results must still be correct.
3. Grant the user Reader on a subscription and repeat. Expect Function App
   rows and `azureScanStatus: complete`.
4. Ask "include site collection App Catalogs" — the agent should call the
   tool with `includeSiteCatalogs: true`; verify site catalogs appear in
   coverage. Without the flag, only the tenant catalog is scanned.
5. Trigger a cancelled Azure sign-in; verify the warning says the sign-in was
   cancelled (not a consent problem) and a retry works.
6. Verify the web part still defaults to `includeSiteCatalogs: false` and
   its property pane is unchanged.

## 10. Verdict

**CONDITIONAL GO.**

Conditions:

1. Manual verification steps in section 9 must pass in a real tenant before
   shipping (mocked tests cannot prove production authentication).
2. The owner should confirm the UX consequence in section 8 (scan warning on
   every query for users without Azure access) is acceptable, since it
   follows from "Azure scan always on by default".

No commits or pushes were made, per the stage instructions.