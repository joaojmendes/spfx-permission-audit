// Integration tests for the Copilot component execution pipeline:
// tool properties → presentation/query resolution → loaded snapshot →
// runAuditQuery → buildAuditModelContext → copilotBridge.updateModelContextAsync,
// plus the component lifecycle that feeds it.
//
// NOTE: the rig runs the compiled lib-commonjs output without a transform, so
// jest.mock() is not hoisted above the requires. Every module under test is
// therefore loaded through a deferred import() after its mocks are registered.

// Placed ahead of every import require: the rig runs the compiled output
// without a transform, so jest.mock() calls are never hoisted automatically.
jest.mock("../../adapters/createCopilotAuditDataSource", () => ({
  createCopilotAuditDataSource: jest.fn(),
}));
jest.mock("./components/PermissionAudit", () => ({
  __esModule: true,
  default: jest.fn(() => null),
}));
// The pipeline is observed through the element render(); no React tree is
// needed, so the root is a capture-only fake.
jest.mock("react-dom/client", () => ({
  __esModule: true,
  createRoot: jest.fn(() => ({ render: jest.fn(), unmount: jest.fn() })),
}));
// The loc strings module is an AMD-declared bundle that Jest cannot resolve.
jest.mock(
  "PermissionAuditCopilotComponentStrings",
  () => ({
    ConfigurationFailed: "The permission audit could not be initialized.",
  }),
  { virtual: true },
);
// The query layer is wrapped so a single test can make it reject without
// replacing the real implementation used by the other tests. Object.assign
// (instead of spread) keeps the factory free of compiled helper references,
// which Jest forbids inside module factories.
jest.mock("@spfx-permission-audit/audit-core", () => {
  const actual = jest.requireActual(
    "@spfx-permission-audit/audit-core",
  ) as typeof import("@spfx-permission-audit/audit-core");
  return Object.assign({}, actual, {
    runAuditQuery: jest.fn(actual.runAuditQuery),
  });
});

import type { ReactElement } from "react";
import { ServiceScope } from "@microsoft/sp-core-library";
import { PageContext } from "@microsoft/sp-page-context";
import { MockPageContextData } from "@microsoft/sp-page-context/dist/test-api";
import type {
  IAuditDataSource,
  IAuditSnapshot,
} from "@spfx-permission-audit/audit-core";
import { AuditQueryError } from "@spfx-permission-audit/audit-core";
import {
  MockCopilotComponentContext,
  type IMockCopilotComponentContextParameters,
} from "@microsoft/sp-copilot-component/dist/test-api";
import type { ISPCopilotModelContext } from "@microsoft/sp-copilot-component";
import type {
  IPermissionAuditCopilotComponentProperties,
  IPermissionAuditProps,
} from "../../models/PermissionAuditComponentModels";

type ComponentClass = typeof import("./PermissionAuditCopilotComponent").default;
type BridgeParameters = NonNullable<
  IMockCopilotComponentContextParameters["copilotBridge"]
>;

const appPackage = {
  key: "tenant|contoso-intranet",
  catalogUrl: "https://contoso.sharepoint.com/sites/teams/catalog",
  catalogKind: "tenant" as const,
  fileName: "contoso-intranet_1.0.0.0.sppkg",
  title: "Contoso Intranet",
  version: "1.0.0.0",
  productId: "product-contoso",
  enabled: true,
  deployed: true,
  tenantWide: false,
  itemUrl:
    "https://contoso.sharepoint.com/sites/teams/catalog/contoso-intranet.sppkg",
  declarations: [{ resource: "Microsoft Graph", scope: "User.Read" }],
};

const sitesRow = {
  key: "sharepoint|sites.fullcontrol.all",
  scope: "Sites.FullControl.All",
  resource: "SharePoint Online Client Components",
  resourceAppId: "e69aiddf-f2ab-4f3f-9b1f-3f3f3f3f3f3f",
  resourceId: "sharepoint-component",
  resourceAliases: ["SharePoint"],
  consent: "allUsers" as const,
  userConsentCount: 0,
  grantIds: ["grant-sites"],
  classification: "declared" as const,
  risk: "high" as const,
  isMicrosoftResource: true,
  apps: [appPackage],
  deployedAppCount: 1,
};

const userReadRow = {
  key: "graph|user.read",
  scope: "User.Read",
  resource: "Microsoft Graph",
  resourceAppId: "00000003-0000-0000-c000-000000000000",
  resourceId: "graph",
  resourceAliases: ["Microsoft Graph"],
  consent: "allUsers" as const,
  userConsentCount: 0,
  grantIds: ["grant-user"],
  classification: "notDeclared" as const,
  risk: "low" as const,
  isMicrosoftResource: true,
  apps: [],
  deployedAppCount: 0,
};

// Eight issues so the model-context warning cap is observable; runAuditQuery
// sorts them, and buildAuditModelContext publishes the first six.
const snapshot: IAuditSnapshot = {
  principal: {
    id: "service-principal-id",
    appId: "08e18876-6177-487e-b8b5-cf950c1e598c",
    displayName: "SharePoint Online Web Client Extensibility",
  },
  permissions: [sitesRow, userReadRow],
  apps: [appPackage],
  catalogs: [
    {
      url: "https://contoso.sharepoint.com/sites/teams/catalog",
      kind: "tenant",
      packageCount: 1,
    },
    {
      url: "https://contoso.sharepoint.com/catalog",
      kind: "site",
      packageCount: 0,
      error: "The site catalog was not readable.",
    },
  ],
  issues: [
    "issue-0",
    "issue-1",
    "issue-2",
    "issue-3",
    "issue-4",
    "issue-5",
    "issue-6",
    "issue-7",
  ],
  loadedAt: new Date("2026-12-06T20:00:00.000Z"),
};

const expectedCoverage = {
  status: "partial" as const,
  catalogCount: 2,
  readableCatalogCount: 1,
  scannedAppCount: 1,
  azureScanStatus: "disabled" as const,
};

const flush = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

describe("PermissionAuditCopilotComponent", () => {
  let PermissionAuditCopilotComponent: ComponentClass;
  let createDataSource: jest.Mock;
  let runAuditQueryMock: jest.Mock;
  let consoleError: jest.SpyInstance;

  interface IFakeBridge {
    updateModelContextAsync: jest.Mock;
    _requestDisplayModeAsync: jest.Mock;
    _getHostIdentity: jest.Mock;
  }

  let bridge: IFakeBridge;
  let context: MockCopilotComponentContext;
  let fakeDataSource: IAuditDataSource;

  /**
   * Builds a fresh mock context. Each component initialization finishes the
   * context's parent service scope, so a second component in the same test
   * needs its own context.
   */
  function createContext(): MockCopilotComponentContext {
    // The component reads pageContext.cultureInfo during onInit; the mock
    // context only consumes services that are provided to its parent scope.
    const parentServiceScope = ServiceScope.startNewRoot();
    const pageContext = new PageContext(parentServiceScope);
    // initialize() is @internal and stripped from the published type surface.
    (
      pageContext as unknown as {
        initialize(data: typeof MockPageContextData): void;
      }
    ).initialize(MockPageContextData);
    parentServiceScope.provide(PageContext.serviceKey, pageContext);
    return new MockCopilotComponentContext({
      parentServiceScope,
      copilotBridge: bridge as unknown as BridgeParameters,
    });
  }

  function createBridge(): IFakeBridge {
    return {
      updateModelContextAsync: jest.fn().mockResolvedValue(undefined),
      _requestDisplayModeAsync: jest
        .fn()
        .mockResolvedValue({ displayMode: "fullscreen" }),
      _getHostIdentity: jest.fn().mockReturnValue(undefined),
    };
  }

  /** Renders the component the way the SPFx loader does and returns its props. */
  function renderedProps(
    component: InstanceType<ComponentClass>,
  ): IPermissionAuditProps {
    // _internalRender is @internal and stripped from the published type
    // surface; the SPFx loader triggers it the same way.
    (component as unknown as { _internalRender(): void })._internalRender();
    const { createRoot } = jest.requireMock("react-dom/client") as {
      createRoot: jest.Mock;
    };
    const results = createRoot.mock.results;
    const root = results[results.length - 1].value as { render: jest.Mock };
    const calls = root.render.mock.calls;
    const element = calls[calls.length - 1][0] as ReactElement<IPermissionAuditProps>;
    return element.props;
  }

  beforeEach(() => {
    bridge = createBridge();
    context = createContext();
    fakeDataSource = {
      checkAccess: jest.fn(),
      loadSnapshot: jest.fn(),
    };
    createDataSource = jest.requireMock(
      "../../adapters/createCopilotAuditDataSource",
    ).createCopilotAuditDataSource as jest.Mock;
    createDataSource.mockReset();
    createDataSource.mockResolvedValue(fakeDataSource);
    runAuditQueryMock = jest.requireMock(
      "@spfx-permission-audit/audit-core",
    ).runAuditQuery as jest.Mock;
    runAuditQueryMock.mockClear();
    consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  beforeAll(async () => {
    // eslint-disable-next-line @rushstack/import-requires-chunk-name -- deferred test-only load; the rig never bundles test files
    PermissionAuditCopilotComponent = (await import("./PermissionAuditCopilotComponent")).default;
  });

  async function initialize(
    properties: IPermissionAuditCopilotComponentProperties = {},
  ): Promise<IPermissionAuditProps> {
    const component = new PermissionAuditCopilotComponent();
    await context.initializeAsync(component, properties);
    return renderedProps(component);
  }

  describe("lifecycle", () => {
    it("configures the data source from the tool properties", async () => {
      const props = await initialize({ includeFunctionApps: false });
      expect(createDataSource).toHaveBeenCalledTimes(1);
      // The third argument is the includeSiteCatalogs opt-in (default false).
      expect(createDataSource).toHaveBeenCalledWith(context, false, false);
      expect(props.dataSource).toBe(fakeDataSource);

      // The Azure scan is on by default for every intent (product decision);
      // functionAppAudit also scans by default.
      const secondContext = createContext();
      const second = new PermissionAuditCopilotComponent();
      await secondContext.initializeAsync(second, {
        intent: "functionAppAudit",
      });
      const secondProps = renderedProps(second);
      expect(createDataSource).toHaveBeenNthCalledWith(
        2,
        secondContext,
        true,
        false,
      );
      expect(secondProps.dataSource).toBe(fakeDataSource);

      // A general query without an explicit opt-in still scans Azure by
      // default; ARM failures are isolated as scan warnings.
      const thirdContext = createContext();
      const third = new PermissionAuditCopilotComponent();
      await thirdContext.initializeAsync(third, {});
      expect(createDataSource).toHaveBeenNthCalledWith(
        3,
        thirdContext,
        true,
        false,
      );
    });

    it("reports configuration failures to the audit app without throwing", async () => {
      createDataSource.mockRejectedValue(
        new Error("Graph client unavailable."),
      );
      const props = await initialize();
      expect(props.dataSource).toBeUndefined();
      expect(props.configurationError).toBe("Graph client unavailable.");
      expect(consoleError).toHaveBeenCalled();

      // A non-Error rejection falls back to the localized configuration string.
      createDataSource.mockRejectedValue("plain failure");
      const secondContext = createContext();
      const second = new PermissionAuditCopilotComponent();
      await secondContext.initializeAsync(second, {});
      const secondProps = renderedProps(second);
      expect(secondProps.configurationError).toBe(
        "The permission audit could not be initialized.",
      );
    });

    it("interprets the Copilot tool properties as the audit presentation", async () => {
      const props = await initialize({ applicationName: "Contoso Intranet" });
      expect(props.presentation.query).toMatchObject({
        intent: "appPermissions",
        applicationName: "Contoso Intranet",
      });
      expect(props.presentation.initialState).toMatchObject({
        view: "applications",
        applicationSearch: "Contoso Intranet",
      });
      expect(props.context).toBe(context);
      expect(props.hostContext).toEqual({});
      expect(typeof props.formatDate).toBe("function");
      expect(typeof props.formatDate(new Date())).toBe("string");
      expect(typeof props.onRetryConfiguration).toBe("function");
      expect(typeof props.onExpand).toBe("function");
      expect(typeof props.onSnapshotLoaded).toBe("function");
    });

    // Regression: an empty permissionUsage request (what the Copilot Workbench
    // form sends by default) falls back to the auditSummary query, which drops
    // the incidental search filters. The documented contract
    // (docs/copilot-agent.md, "Resolving incomplete requests" and the tool
    // property table) is that the whole audit opens AND an explicit
    // includeFunctionApps: false still skips the Azure scan.
    it("keeps the explicit Azure opt-out when an empty permissionUsage request falls back to auditSummary", async () => {
      const props = await initialize({
        intent: "permissionUsage",
        permission: "",
        resource: "  ",
        includeFunctionApps: false,
      });
      expect(props.presentation.query).toEqual({
        intent: "auditSummary",
        includeFunctionApps: false,
      });
      expect(createDataSource).toHaveBeenCalledWith(context, false, false);
      expect(props.dataSource).toBe(fakeDataSource);
    });

    it("asks the host for fullscreen when the audit app expands", async () => {
      const props = await initialize();
      props.onExpand();
      expect(bridge._requestDisplayModeAsync).toHaveBeenCalledWith(
        "fullscreen",
      );
      await flush();

      // A rejected display-mode request is contained, not thrown into the host.
      bridge._requestDisplayModeAsync.mockRejectedValueOnce(
        new Error("host denied"),
      );
      expect(() => props.onExpand()).not.toThrow();
      await flush();
      expect(bridge._requestDisplayModeAsync).toHaveBeenCalledTimes(2);
      expect(consoleError).toHaveBeenCalled();
    });
  });

  describe("snapshot to model context", () => {
    it("publishes the deterministic query result to the bridge exactly once", async () => {
      const props = await initialize({ permission: "Sites.FullControl.All" });
      props.onSnapshotLoaded(snapshot);

      expect(bridge.updateModelContextAsync).toHaveBeenCalledTimes(1);
      // The resolved tool properties drive the query: intent plus permission filter.
      expect(runAuditQueryMock).toHaveBeenCalledWith(
        snapshot,
        expect.objectContaining({
          intent: "permissionDetails",
          permission: "Sites.FullControl.All",
        }),
      );

      const payload = bridge.updateModelContextAsync.mock
        .calls[0][0] as ISPCopilotModelContext;
      expect(payload.content).toHaveLength(1);
      expect(payload.content?.[0]).toMatchObject({
        type: "text",
        text: expect.stringContaining("Permission details:"),
      });
      expect((payload.content?.[0] as { text: string }).text).toContain(
        "1 granted permission matched.",
      );
      expect(payload.structuredContent).toEqual({
        product: "SPFx Permission Audit",
        scope: expect.any(String),
        intent: "permissionDetails",
        // Only the matching permission row is counted, proving the filter ran.
        resultCount: 1,
        loadedAt: "2026-12-06T20:00:00.000Z",
        coverage: expectedCoverage,
        warnings: [
          "issue-0",
          "issue-1",
          "issue-2",
          "issue-3",
          "issue-4",
          "issue-5",
        ],
        selection: undefined,
      });

      // A repeated delivery of the same snapshot is deduplicated once the
      // first publication has settled.
      props.onSnapshotLoaded(snapshot);
      await flush();
      props.onSnapshotLoaded(snapshot);
      expect(bridge.updateModelContextAsync).toHaveBeenCalledTimes(1);
    });

    it("never exposes the full permission or application lists to the model", async () => {
      const props = await initialize({ permission: "Sites.FullControl.All" });
      props.onSnapshotLoaded(snapshot);

      const payload = bridge.updateModelContextAsync.mock
        .calls[0][0] as ISPCopilotModelContext;
      const structured = payload.structuredContent as Record<string, unknown>;
      expect(structured).not.toHaveProperty("permissions");
      expect(structured).not.toHaveProperty("applications");
      expect(structured).not.toHaveProperty("snapshot");
      // Neither the scanned package nor the unmatched permission may leak.
      const serialized = JSON.stringify(payload);
      expect(serialized).not.toContain("Contoso Intranet");
      expect(serialized).not.toContain("User.Read");
    });

    it("limits the published warnings to six", async () => {
      const props = await initialize();
      props.onSnapshotLoaded(snapshot);

      const payload = bridge.updateModelContextAsync.mock
        .calls[0][0] as ISPCopilotModelContext;
      const warnings = (payload.structuredContent as { warnings: string[] })
        .warnings;
      expect(warnings).toHaveLength(6);
      expect(warnings).toEqual([
        "issue-0",
        "issue-1",
        "issue-2",
        "issue-3",
        "issue-4",
        "issue-5",
      ]);
    });

    it("does not update the model context when the query fails", async () => {
      runAuditQueryMock.mockImplementationOnce(() => {
        throw new AuditQueryError("An audit intent is required.");
      });
      const props = await initialize();
      expect(() => props.onSnapshotLoaded(snapshot)).not.toThrow();

      expect(bridge.updateModelContextAsync).not.toHaveBeenCalled();
      expect(consoleError).toHaveBeenCalled();
    });

    it("does not update the model context for a failed snapshot", async () => {
      // A failed audit delivers no snapshot, so the component never publishes
      // a model context update.
      const props = await initialize();
      expect(() =>
        props.onSnapshotLoaded(undefined as unknown as IAuditSnapshot),
      ).not.toThrow();

      expect(bridge.updateModelContextAsync).not.toHaveBeenCalled();
    });

    it("contains model context delivery failures", async () => {
      bridge.updateModelContextAsync.mockRejectedValueOnce(
        new Error("host unreachable"),
      );
      const props = await initialize();
      expect(() => props.onSnapshotLoaded(snapshot)).not.toThrow();
      await flush();

      expect(bridge.updateModelContextAsync).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalled();
    });

    // Regression: a failed query or a failed model-context publication must
    // not latch the snapshot as published. The audit app can redeliver the
    // same snapshot reference (for example after a retry), and the retry has
    // to reach the bridge.
    it("publishes the same snapshot again after a failed query", async () => {
      runAuditQueryMock.mockImplementationOnce(() => {
        throw new AuditQueryError("An audit intent is required.");
      });
      const props = await initialize();
      props.onSnapshotLoaded(snapshot);
      expect(bridge.updateModelContextAsync).not.toHaveBeenCalled();

      // The audit app redelivers the same snapshot after a retry.
      props.onSnapshotLoaded(snapshot);
      expect(bridge.updateModelContextAsync).toHaveBeenCalledTimes(1);
      expect(runAuditQueryMock).toHaveBeenCalledTimes(2);
    });

    it("publishes the same snapshot again after a failed model context delivery", async () => {
      bridge.updateModelContextAsync.mockRejectedValueOnce(
        new Error("host unreachable"),
      );
      const props = await initialize();
      props.onSnapshotLoaded(snapshot);
      await flush();
      expect(bridge.updateModelContextAsync).toHaveBeenCalledTimes(1);

      // The failed delivery must not latch: redelivery of the same snapshot
      // reference retries the publication.
      props.onSnapshotLoaded(snapshot);
      await flush();
      expect(bridge.updateModelContextAsync).toHaveBeenCalledTimes(2);
    });
  });

  describe("snapshot publication concurrency", () => {
    /** A second, distinct snapshot so the identity latch does not deduplicate. */
    const refreshed: IAuditSnapshot = {
      ...snapshot,
      loadedAt: new Date("2026-12-06T21:00:00.000Z"),
    };

    it("an older failed delivery does not reset a newer publication's latch", async () => {
      let rejectFirst: (error: Error) => void = () => undefined;
      bridge.updateModelContextAsync
        .mockImplementationOnce(
          () =>
            new Promise<void>((_resolve, reject) => {
              rejectFirst = reject;
            }),
        )
        .mockResolvedValueOnce(undefined);

      const props = await initialize();
      props.onSnapshotLoaded(snapshot); // publication 1, pending
      props.onSnapshotLoaded(refreshed); // publication 2, resolves

      await flush();
      // The older delivery fails AFTER the newer one succeeded.
      rejectFirst(new Error("host unreachable"));
      await flush();

      // The stale failure must not clear the latch: the newer snapshot stays
      // published and is not republished.
      props.onSnapshotLoaded(refreshed);
      await flush();
      expect(bridge.updateModelContextAsync).toHaveBeenCalledTimes(2);
    });

    it("a newer snapshot supersedes an older pending delivery", async () => {
      let rejectFirst: (error: Error) => void = () => undefined;
      bridge.updateModelContextAsync
        .mockImplementationOnce(
          () =>
            new Promise<void>((_resolve, reject) => {
              rejectFirst = reject;
            }),
        )
        .mockResolvedValueOnce(undefined);

      const props = await initialize();
      props.onSnapshotLoaded(snapshot); // publication 1, pending
      props.onSnapshotLoaded(refreshed); // publication 2, resolves

      await flush();
      rejectFirst(new Error("host unreachable"));
      await flush();

      // Only the newer snapshot was published; the stale failure is contained.
      expect(bridge.updateModelContextAsync).toHaveBeenCalledTimes(2);
      const payload = bridge.updateModelContextAsync.mock
        .calls[1][0] as ISPCopilotModelContext;
      expect(
        (payload.structuredContent as { loadedAt: string }).loadedAt,
      ).toBe("2026-12-06T21:00:00.000Z");
    });

    it("teardown during publication contains late failures", async () => {
      let rejectFirst: (error: Error) => void = () => undefined;
      bridge.updateModelContextAsync.mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectFirst = reject;
          }),
      );

      const component = new PermissionAuditCopilotComponent();
      await context.initializeAsync(component, {});
      const props = renderedProps(component);
      props.onSnapshotLoaded(snapshot);

      // The component is torn down while the delivery is still pending.
      // _internalHandleTeardownAsync is @internal and stripped from the
      // published type surface; the SPFx loader triggers it the same way.
      await (
        component as unknown as {
          _internalHandleTeardownAsync(reason?: string): Promise<void>;
        }
      )._internalHandleTeardownAsync("test");
      rejectFirst(new Error("host unreachable"));
      await flush();

      // The late failure is contained and never throws into the host.
      expect(consoleError).toHaveBeenCalled();
    });
  });
});