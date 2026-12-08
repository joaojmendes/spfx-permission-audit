// Integration tests for the Copilot requester adapters: Graph, SharePoint and
// Azure Resource Manager requesters built by createCopilotAuditDataSource.
// The SPFx HTTP clients are faked at the context boundary and audit-services'
// createAuditDataSource is captured so each adapter can be driven directly.
//
// NOTE: the rig runs the compiled lib-commonjs output without a transform, so
// jest.mock() is not hoisted; the module under test is loaded through a
// deferred import() after its mocks are registered.

// Placed ahead of every import require: the rig runs the compiled output
// without a transform, so jest.mock() calls are never hoisted automatically.
// Object.assign (instead of spread) keeps the factory free of compiled helper
// references, which Jest forbids inside module factories.
jest.mock("@spfx-permission-audit/audit-services", () => {
  const actual = jest.requireActual(
    "@spfx-permission-audit/audit-services",
  ) as typeof import("@spfx-permission-audit/audit-services");
  return Object.assign({}, actual, {
    createAuditDataSource: jest.fn(() => ({
      checkAccess: jest.fn(),
      loadSnapshot: jest.fn(),
    })),
  });
});

import { AadHttpClient, SPHttpClient } from "@microsoft/sp-http";
import {
  AuditRequestError,
  type IAuditDataSourceOptions,
  type IArmRequester,
} from "@spfx-permission-audit/audit-services";
import type { CopilotComponentContext } from "@microsoft/sp-copilot-component";

type AdapterFunction =
  typeof import("./createCopilotAuditDataSource").createCopilotAuditDataSource;

interface IFakeClients {
  context: CopilotComponentContext;
  graphApi: jest.Mock;
  graphGet: jest.Mock;
  spGet: jest.Mock;
  aadGetClient: jest.Mock;
  aadGet: jest.Mock;
  aadPost: jest.Mock;
}

function createFakeClients(): IFakeClients {
  const graphGet = jest.fn();
  const graphVersion = jest.fn(() => ({ get: graphGet }));
  const graphApi = jest.fn(() => ({ version: graphVersion }));
  const spGet = jest.fn();
  const aadGet = jest.fn();
  const aadPost = jest.fn();
  const aadGetClient = jest
    .fn()
    .mockResolvedValue({ get: aadGet, post: aadPost });

  // The adapter consumes exactly these context services; everything else the
  // SPFx loader would populate is irrelevant to the requester behavior.
  const context = {
    pageContext: {
      web: { absoluteUrl: "https://contoso.sharepoint.com/sites/teams" },
      aadInfo: { tenantId: "tenant-guid" },
      user: { loginName: "joe@contoso.com" },
    },
    msGraphClientFactory: {
      getClient: jest.fn().mockResolvedValue({ api: graphApi }),
    },
    spHttpClient: { get: spGet },
    aadHttpClientFactory: { getClient: aadGetClient },
  } as unknown as CopilotComponentContext;

  return { context, graphApi, graphGet, spGet, aadGetClient, aadGet, aadPost };
}

describe("createCopilotAuditDataSource", () => {
  let createAdapter: AdapterFunction;
  let createDataSource: jest.Mock;
  let clients: IFakeClients;

  beforeAll(async () => {
    // eslint-disable-next-line @rushstack/import-requires-chunk-name -- deferred test-only load; the rig never bundles test files
    createAdapter = (await import("./createCopilotAuditDataSource")).createCopilotAuditDataSource;
  });

  beforeEach(() => {
    createDataSource = jest.requireMock(
      "@spfx-permission-audit/audit-services",
    ).createAuditDataSource as jest.Mock;
    createDataSource.mockClear();
    clients = createFakeClients();
  });

  async function buildOptions(
    includeFunctionApps?: boolean,
    includeSiteCatalogs?: boolean,
  ): Promise<IAuditDataSourceOptions> {
    await createAdapter(clients.context, includeFunctionApps, includeSiteCatalogs);
    const calls = createDataSource.mock.calls;
    return calls[calls.length - 1][0] as IAuditDataSourceOptions;
  }

  async function captureFailure(
    request: () => Promise<unknown>,
  ): Promise<AuditRequestError> {
    try {
      await request();
    } catch (error) {
      return error as AuditRequestError;
    }
    throw new Error("Expected the request to fail.");
  }

  it("wires the page context into the audit data source", async () => {
    const options = await buildOptions();
    expect(options.webAbsoluteUrl).toBe(
      "https://contoso.sharepoint.com/sites/teams",
    );
    expect(options.tenantId).toBe("tenant-guid");
    expect(options.accountName).toBe("joe@contoso.com");
    // Site collection App Catalogs are opt-in; the default is false.
    expect(options.settings).toEqual({
      includeSiteCatalogs: false,
      additionalDefaultScopes: expect.any(Array),
    });
  });

  it("defaults includeSiteCatalogs to false and honours an explicit opt-in", async () => {
    expect((await buildOptions()).settings?.includeSiteCatalogs).toBe(false);
    expect(
      (await buildOptions(undefined, false)).settings?.includeSiteCatalogs,
    ).toBe(false);
    expect(
      (await buildOptions(undefined, true)).settings?.includeSiteCatalogs,
    ).toBe(true);
  });

  it("defaults the Azure scan to on and honours an explicit opt-out", async () => {
    // The ARM scan is on by default (product decision) and only an explicit
    // false skips it; the two settings stay independent.
    expect((await buildOptions()).arm).toBeDefined();
    expect((await buildOptions(true)).arm).toBeDefined();
    expect((await buildOptions(false)).arm).toBeUndefined();
    // includeSiteCatalogs stays independent of the Azure scan setting.
    expect(
      (await buildOptions(false, true)).settings?.includeSiteCatalogs,
    ).toBe(true);
    expect((await buildOptions(true, true)).arm).toBeDefined();
  });

  it("creates the ARM requester lazily, on the first request", async () => {
    const options = await buildOptions();
    // The client is created on the first request so an Azure sign-in failure
    // can never fail the audit configuration.
    expect(clients.aadGetClient).not.toHaveBeenCalled();
    expect(options.arm).toBeDefined();

    clients.aadGet.mockResolvedValue({
      ok: true,
      json: async () => ({ id: "func-1" }),
    });
    await (options.arm as IArmRequester).get(
      "https://management.azure.com/subscriptions",
    );
    expect(clients.aadGetClient).toHaveBeenCalledWith(
      "https://management.azure.com",
    );
  });

  it("omits the ARM requester when Function Apps are excluded", async () => {
    const options = await buildOptions(false);
    expect(clients.aadGetClient).not.toHaveBeenCalled();
    expect(options.arm).toBeUndefined();
  });

  it("keeps the audit configuration when ARM client creation fails", async () => {
    clients.aadGetClient.mockRejectedValue(
      new Error("popup_window_error: https://aka.ms/msal.js.errors"),
    );
    // The configuration succeeds even though the Azure client cannot be created.
    const options = await buildOptions();
    expect(options.arm).toBeDefined();

    const error = await captureFailure(() =>
      (options.arm as IArmRequester).get("url"),
    );
    expect(error).toBeInstanceOf(AuditRequestError);
    expect(error.message).toContain("popup_window_error");
    expect(error.message).toContain("Function App scanning is unavailable");
  });

  it("retries ARM client creation after a failure", async () => {
    clients.aadGetClient
      .mockRejectedValueOnce(new Error("transient failure"))
      .mockResolvedValue({ get: clients.aadGet, post: clients.aadPost });
    clients.aadGet.mockResolvedValue({
      ok: true,
      json: async () => ({ id: "func-1" }),
    });
    const arm = (await buildOptions()).arm as IArmRequester;

    await expect(arm.get("url")).rejects.toThrow("transient failure");
    await expect(arm.get("url")).resolves.toEqual({ id: "func-1" });
    expect(clients.aadGetClient).toHaveBeenCalledTimes(2);
  });

  it("arm requester flags an Azure RBAC denial only on RBAC error codes", async () => {
    const options = await buildOptions();
    for (const code of ["AuthorizationFailed", "LinkedAuthorizationFailed"]) {
      clients.aadGet.mockResolvedValue({
        ok: false,
        status: 403,
        statusText: "Forbidden",
        json: async () => ({
          error: {
            code,
            message: "The client does not have authorization.",
          },
        }),
      });

      const error = await captureFailure(() =>
        (options.arm as IArmRequester).get("url"),
      );
      expect(error).toBeInstanceOf(AuditRequestError);
      expect(error.status).toBe(403);
      expect(error.message).toContain("Azure RBAC denied");
      expect(error.message).toContain(code);
      expect(error.message).toContain("The client does not have authorization.");
    }
  });

  it("arm requester does not mislabel a non-RBAC 403 as an RBAC denial", async () => {
    const options = await buildOptions();
    clients.aadGet.mockResolvedValue({
      ok: false,
      status: 403,
      statusText: "Forbidden",
      json: async () => ({
        error: {
          code: "ConditionalAccessDenied",
          message: "Access has been blocked by conditional access policy.",
        },
      }),
    });

    const error = await captureFailure(() =>
      (options.arm as IArmRequester).get("url"),
    );
    expect(error).toBeInstanceOf(AuditRequestError);
    expect(error.status).toBe(403);
    expect(error.message).not.toContain("Azure RBAC denied");
    expect(error.message).toContain("ConditionalAccessDenied");
    expect(error.message).toContain(
      "Access has been blocked by conditional access policy.",
    );
  });

  it("arm requester keeps the status when a 403 body is unreadable", async () => {
    const options = await buildOptions();
    clients.aadGet.mockResolvedValue({
      ok: false,
      status: 403,
      statusText: "Forbidden",
      json: async () => {
        throw new Error("unreadable body");
      },
    });

    const error = await captureFailure(() =>
      (options.arm as IArmRequester).get("url"),
    );
    expect(error.status).toBe(403);
    expect(error.message).toContain("403");
  });

  it("arm requester reports a cancelled sign-in without implying missing consent", async () => {
    const options = await buildOptions();
    clients.aadGetClient.mockRejectedValue({
      errorCode: "user_cancelled",
      message: "User cancelled the flow.",
    });

    const error = await captureFailure(() =>
      (options.arm as IArmRequester).get("url"),
    );
    expect(error.message).toContain("cancelled");
    expect(error.message).not.toContain("until the Azure Resource Manager permission is granted");
  });

  it("arm requester classifies network and CORS failures", async () => {
    const options = await buildOptions();
    clients.aadGet.mockRejectedValue(new TypeError("Failed to fetch"));

    const error = await captureFailure(() =>
      (options.arm as IArmRequester).get("url"),
    );
    expect(error).toBeInstanceOf(AuditRequestError);
    expect(error.message).toContain("network or CORS error");
  });

  it("arm requester classifies consent and Conditional Access challenges", async () => {
    const options = await buildOptions();
    clients.aadGetClient.mockRejectedValue(
      new Error("AADSTS65001: The user or administrator has not consented."),
    );

    const error = await captureFailure(() =>
      (options.arm as IArmRequester).get("url"),
    );
    expect(error).toBeInstanceOf(AuditRequestError);
    expect(error.message).toContain("AADSTS65001");
    expect(error.message).toContain("administrator action");
  });

  it("graph requester returns successful responses", async () => {
    const options = await buildOptions();
    clients.graphGet.mockResolvedValue({ value: [{ id: "grant-1" }] });

    const url = "https://graph.microsoft.com/v1.0/servicePrincipals";
    await expect(options.graph.get(url)).resolves.toEqual({
      value: [{ id: "grant-1" }],
    });
    expect(clients.graphApi).toHaveBeenCalledWith(url);
  });

  it("graph requester aborts before issuing the request", async () => {
    const options = await buildOptions();
    const controller = new AbortController();
    controller.abort();

    await expect(
      options.graph.get(
        "https://graph.microsoft.com/v1.0/whatever",
        controller.signal,
      ),
    ).rejects.toThrow("Aborted");
    expect(clients.graphApi).not.toHaveBeenCalled();
  });

  it("graph requester extracts the Graph error message from the body", async () => {
    const options = await buildOptions();
    clients.graphGet.mockRejectedValue({
      statusCode: 403,
      body: JSON.stringify({ error: { message: "Insufficient privileges." } }),
    });

    const error = await captureFailure(() => options.graph.get("url"));
    expect(error).toBeInstanceOf(AuditRequestError);
    expect(error.message).toBe("Insufficient privileges.");
    expect(error.status).toBe(403);
  });

  it("graph requester falls back to code, raw body and a generic message", async () => {
    const options = await buildOptions();

    clients.graphGet.mockRejectedValueOnce({ code: "accessDenied" });
    expect(
      (await captureFailure(() => options.graph.get("url"))).message,
    ).toBe("accessDenied");

    clients.graphGet.mockRejectedValueOnce({ body: "plain failure body" });
    expect(
      (await captureFailure(() => options.graph.get("url"))).message,
    ).toBe("plain failure body");

    clients.graphGet.mockRejectedValueOnce({});
    expect(
      (await captureFailure(() => options.graph.get("url"))).message,
    ).toBe("Microsoft Graph request failed.");
  });

  it("sharePoint requester returns successful responses", async () => {
    const options = await buildOptions();
    clients.spGet.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ value: [1] }),
    });

    const url = "https://contoso.sharepoint.com/_api/web/lists";
    await expect(options.sharePoint.get(url)).resolves.toEqual({ value: [1] });
    expect(clients.spGet).toHaveBeenCalledWith(
      url,
      SPHttpClient.configurations.v1,
      expect.objectContaining({
        headers: { Accept: "application/json;odata=nometadata" },
      }),
    );
  });

  it("sharePoint requester surfaces the OData error message", async () => {
    const options = await buildOptions();
    clients.spGet.mockResolvedValue({
      ok: false,
      status: 403,
      statusText: "Forbidden",
      json: async () => ({
        "odata.error": { message: { value: "Access denied." } },
      }),
    });

    const error = await captureFailure(() => options.sharePoint.get("url"));
    expect(error).toBeInstanceOf(AuditRequestError);
    expect(error.message).toBe("Access denied.");
    expect(error.status).toBe(403);
  });

  it("sharePoint requester preserves the status when the body is unreadable", async () => {
    const options = await buildOptions();
    clients.spGet.mockResolvedValue({
      ok: false,
      status: 404,
      statusText: "Not Found",
      json: async () => {
        throw new Error("unreadable");
      },
    });

    const error = await captureFailure(() => options.sharePoint.get("url"));
    expect(error.message).toBe("404 Not Found");
    expect(error.status).toBe(404);
  });

  it("arm requester returns successful get and post responses", async () => {
    const options = await buildOptions();
    const arm = options.arm as IArmRequester;

    clients.aadGet.mockResolvedValue({
      ok: true,
      json: async () => ({ id: "func-1" }),
    });
    await expect(
      arm.get("https://management.azure.com/subscriptions"),
    ).resolves.toEqual({ id: "func-1" });
    expect(clients.aadGet).toHaveBeenCalledWith(
      "https://management.azure.com/subscriptions",
      AadHttpClient.configurations.v1,
      expect.objectContaining({}),
    );

    clients.aadPost.mockResolvedValue({
      ok: true,
      json: async () => ({ status: "Succeeded" }),
    });
    await expect(
      arm.post("https://management.azure.com/operations", { q: "x" }),
    ).resolves.toEqual({ status: "Succeeded" });
    expect(clients.aadPost).toHaveBeenCalledWith(
      "https://management.azure.com/operations",
      AadHttpClient.configurations.v1,
      {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q: "x" }),
        signal: undefined,
      },
    );
  });

  it("arm requester surfaces the ARM error message", async () => {
    const options = await buildOptions();
    const arm = options.arm as IArmRequester;
    clients.aadGet.mockResolvedValue({
      ok: false,
      status: 400,
      statusText: "Bad Request",
      json: async () => ({ error: { message: "Invalid subscription." } }),
    });

    const error = await captureFailure(() => arm.get("url"));
    expect(error).toBeInstanceOf(AuditRequestError);
    expect(error.message).toBe("Invalid subscription.");
    expect(error.status).toBe(400);
  });

  it("arm requester preserves the status when the body is unreadable", async () => {
    const options = await buildOptions();
    const arm = options.arm as IArmRequester;
    clients.aadGet.mockResolvedValue({
      ok: false,
      status: 503,
      statusText: "Service Unavailable",
      json: async () => {
        throw new Error("unreadable");
      },
    });

    const error = await captureFailure(() => arm.get("url"));
    expect(error.message).toBe("503 Service Unavailable");
    expect(error.status).toBe(503);
  });
});