// Integration tests for the inline/fullscreen UI variants selected by the
// audit app wrapper: overview vs workspace, layout sizing and theme mapping.
// The heavy audit UI and controls packages are mocked at their boundaries so
// only PermissionAudit's own host-context logic is exercised, through real
// React rendering. AuditApp itself is a mock, so the tests below assert that
// PermissionAudit forwards its props (data source, error, callbacks) to it.
//
// NOTE: the rig runs the compiled lib-commonjs output without a transform, so
// jest.mock() is not hoisted; the module under test is loaded through a
// deferred import() after its mocks are registered.

// Placed ahead of every import require: the rig runs the compiled output
// without a transform, so jest.mock() calls are never hoisted automatically.
jest.mock("@spfx-permission-audit/audit-ui", () => ({
  AuditApp: jest.fn(() => null),
}));
jest.mock("@spteck/spfx-react-controls/spfx", () => ({
  __esModule: true,
  SPFxControlsProvider: jest.fn(
    ({ children }: { children?: React.ReactNode }) => children,
  ),
}));
jest.mock("@fluentui/react-components", () => ({
  webLightTheme: { __mockTheme: "light" },
  webDarkTheme: { __mockTheme: "dark" },
}));

import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import type { IAuditAppProps } from "@spfx-permission-audit/audit-ui";
import type {
  CopilotComponentContext,
  ICopilotComponentHostContext,
} from "@microsoft/sp-copilot-component";
import { resolveAuditPresentation } from "../../../utils/resolveAuditPresentation";
import type {
  IPermissionAuditCopilotComponentProperties,
  IPermissionAuditProps,
} from "../../../models/PermissionAuditComponentModels";

type PermissionAuditComponent = typeof import("./PermissionAudit").default;

// React 18.3 exposes act() on the react package itself; the @types/react
// pinned in this repository predates that export, so the signature is
// borrowed locally instead of importing the deprecated test-utils entry.
type ActFn = (callback: () => Promise<void>) => Promise<void>;
const act: ActFn = (React as unknown as { act: ActFn }).act;

// Required by React 18.3 to allow act() in a jsdom environment.
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

describe("PermissionAudit", () => {
  let PermissionAudit: PermissionAuditComponent;
  let auditApp: jest.Mock;
  let provider: jest.Mock;
  let context: CopilotComponentContext;
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(async () => {
    // eslint-disable-next-line @rushstack/import-requires-chunk-name -- deferred test-only load; the rig never bundles test files
    PermissionAudit = (await import("./PermissionAudit")).default;
  });

  beforeEach(() => {
    auditApp = jest.requireMock("@spfx-permission-audit/audit-ui")
      .AuditApp as jest.Mock;
    provider = jest.requireMock("@spteck/spfx-react-controls/spfx")
      .SPFxControlsProvider as jest.Mock;
    // PermissionAudit only reads the instance id and forwards the context.
    context = { instanceId: "cc-test-instance" } as unknown as CopilotComponentContext;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  function lastAuditAppProps(): Partial<IAuditAppProps> {
    const calls = auditApp.mock.calls;
    return calls[calls.length - 1][0] as Partial<IAuditAppProps>;
  }

  function lastProviderProps(): {
    theme?: unknown;
    applicationName?: string;
  } {
    const calls = provider.mock.calls;
    return calls[calls.length - 1][0] as {
      theme?: unknown;
      applicationName?: string;
    };
  }

  async function render(
    hostContext: ICopilotComponentHostContext,
    properties: IPermissionAuditCopilotComponentProperties = {},
    overrides: Partial<IPermissionAuditProps> = {},
  ): Promise<void> {
    const props: IPermissionAuditProps = {
      presentation: resolveAuditPresentation(properties),
      context,
      hostContext,
      formatDate: (value) =>
        new Intl.DateTimeFormat().format(
          value instanceof Date ? value : new Date(value),
        ),
      onRetryConfiguration: jest.fn(),
      onExpand: jest.fn(),
      onSnapshotLoaded: jest.fn(),
      ...overrides,
    };
    await act(async () => {
      root.render(React.createElement(PermissionAudit, props));
    });
  }

  it("renders the mobile-first overview inline", async () => {
    await render(
      { displayMode: "inline", theme: "light" },
      { permission: "User.Read" },
    );

    const appProps = lastAuditAppProps();
    expect(appProps.variant).toBe("overview");
    expect(appProps.layout).toEqual({ height: 600, minHeight: 600 });
    expect(appProps.initialState).toMatchObject({ view: "permissions" });
    expect(lastProviderProps().theme).toEqual({ __mockTheme: "light" });
    expect(lastProviderProps().applicationName).toBe(context.instanceId);
  });

  it("fills the host container in fullscreen", async () => {
    await render({
      displayMode: "fullscreen",
      containerDimensions: { height: 800 },
    });

    const appProps = lastAuditAppProps();
    expect(appProps.variant).toBe("workspace");
    expect(appProps.layout).toEqual({ height: 800, minHeight: 320 });
  });

  it("falls back to the maximum host height, then to the viewport", async () => {
    await render({
      displayMode: "fullscreen",
      containerDimensions: { maxHeight: 640 },
    });
    expect(lastAuditAppProps().layout).toEqual({ height: 640, minHeight: 320 });

    await render({ displayMode: "fullscreen", theme: "dark" });
    expect(lastAuditAppProps().layout).toEqual({
      bottomGap: 0,
      minHeight: 320,
    });
    expect(lastProviderProps().theme).toEqual({ __mockTheme: "dark" });
  });

  it("forwards the data source, error and callbacks to the audit app", async () => {
    const dataSource = { checkAccess: jest.fn(), loadSnapshot: jest.fn() };
    const onExpand = jest.fn();
    const onSnapshotLoaded = jest.fn();
    const onRetryConfiguration = jest.fn();
    await render({ displayMode: "inline" }, {}, {
      dataSource,
      configurationError: "catalog unavailable",
      onExpand,
      onSnapshotLoaded,
      onRetryConfiguration,
    });

    const appProps = lastAuditAppProps();
    expect(appProps.dataSource).toBe(dataSource);
    expect(appProps.configurationError).toBe("catalog unavailable");
    expect(appProps.onExpand).toBe(onExpand);
    expect(appProps.onSnapshotLoaded).toBe(onSnapshotLoaded);
    expect(appProps.onRetryConfiguration).toBe(onRetryConfiguration);
  });
});