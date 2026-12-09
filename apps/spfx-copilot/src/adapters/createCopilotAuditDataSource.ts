import type { CopilotComponentContext } from "@microsoft/sp-copilot-component";
import {
  AadHttpClient,
  SPHttpClient,
  type HttpClientResponse,
  type SPHttpClientResponse,
} from "@microsoft/sp-http";
import type { IAuditDataSource } from "@spfx-permission-audit/audit-core";
import { parseDefaultScopes } from "@spfx-permission-audit/audit-core";
import {
  ARM_URL,
  AuditRequestError,
  createAuditDataSource,
  type IArmRequester,
  type IHttpRequester,
} from "@spfx-permission-audit/audit-services";
import type {
  IArmError,
  IArmResponseBody,
  IGraphError,
} from "../models/AuditAdapterModels";

function graphError(error: unknown): AuditRequestError {
  const failure = (error ?? {}) as IGraphError;
  let message = failure.message;
  if (!message && typeof failure.body === "string") {
    try {
      message = (JSON.parse(failure.body) as { error?: { message?: string } })
        .error?.message;
    } catch {
      message = failure.body;
    }
  }
  return new AuditRequestError(
    message || failure.code || "Microsoft Graph request failed.",
    failure.statusCode,
  );
}

async function createGraphRequester(
  context: CopilotComponentContext,
): Promise<IHttpRequester> {
  const client = await context.msGraphClientFactory.getClient("3");
  return {
    async get<T>(url: string, signal?: AbortSignal): Promise<T> {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      try {
        return (await client.api(url).version("v1.0").get()) as T;
      } catch (error) {
        throw graphError(error);
      }
    },
  };
}

function createSharePointRequester(
  context: CopilotComponentContext,
): IHttpRequester {
  return {
    async get<T>(url: string, signal?: AbortSignal): Promise<T> {
      const response: SPHttpClientResponse = await context.spHttpClient.get(
        url,
        SPHttpClient.configurations.v1,
        {
          headers: { Accept: "application/json;odata=nometadata" },
          signal,
        },
      );
      if (!response.ok) {
        let message = `${response.status} ${response.statusText}`;
        try {
          const body = (await response.json()) as {
            "odata.error"?: { message?: { value?: string } };
          };
          message = body["odata.error"]?.message?.value ?? message;
        } catch {
          // Preserve the HTTP status when the response body is unreadable.
        }
        throw new AuditRequestError(message, response.status);
      }
      return (await response.json()) as T;
    },
  };
}

/**
 * ARM error codes that specifically indicate a missing Azure RBAC role
 * assignment. Any other 403 (for example a Conditional Access or policy
 * denial) keeps its structured code and message instead of being mislabelled
 * as an RBAC problem.
 */
const ARM_RBAC_ERROR_CODES = new Set([
  "AuthorizationFailed",
  "LinkedAuthorizationFailed",
  "LinkedUnauthorized",
]);

async function armResponse<T>(response: HttpClientResponse): Promise<T> {
  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`;
    let code = "";
    try {
      const body = (await response.json()) as IArmResponseBody;
      code = body.error?.code ?? "";
      message = body.error?.message ?? message;
    } catch {
      // Preserve the HTTP status when the response body is unreadable.
    }
    if (
      response.status === 403 &&
      ARM_RBAC_ERROR_CODES.has(code)
    ) {
      message = `Azure RBAC denied the request (403 ${code}): ${message}. Function App scanning is unavailable without an Azure role assignment, such as Reader.`;
    } else if (response.status === 403) {
      message = `Azure Resource Manager denied the request (403${code ? ` ${code}` : ""}): ${message}.`;
    }
    throw new AuditRequestError(message, response.status);
  }
  return (await response.json()) as T;
}

/**
 * Classifies ARM failures so the scan warning says what went wrong: a popup
 * blocked by the Copilot host, a cancelled sign-in, a consent or Conditional
 * Access challenge, or a network/CORS problem. Only error codes and messages
 * are used; tokens, Authorization headers and response bodies are never
 * logged or embedded.
 */
function armError(error: unknown): AuditRequestError {
  if (error instanceof AuditRequestError) return error;
  const failure = (error ?? {}) as IArmError;
  const code = failure.errorCode ?? "";
  const message =
    typeof error === "string"
      ? error
      : (failure.message ?? failure.errorMessage ?? "");
  const text = `${code} ${message}`.toLowerCase();

  if (code === "popup_window_error" || text.includes("popup")) {
    return new AuditRequestError(
      "Azure sign-in could not open a popup window in the Microsoft 365 Copilot host (MSAL popup_window_error). Function App scanning is unavailable in this host.",
    );
  }
  if (code === "user_cancelled") {
    return new AuditRequestError(
      "Azure sign-in was cancelled in the browser. Function App scanning is unavailable for this attempt; retry and complete the sign-in to scan Azure.",
    );
  }
  const aadsts = message.match(/AADSTS\d+/);
  if (
    code === "consent_required" ||
    code === "interaction_required" ||
    aadsts
  ) {
    return new AuditRequestError(
      `Azure sign-in needs administrator action${aadsts ? ` (${aadsts[0]})` : code ? ` (${code})` : ""}: ${message || "consent or Conditional Access challenge"}. Function App scanning is unavailable until the Azure Resource Manager user_impersonation permission is approved or the policy is satisfied.`,
    );
  }
  if (
    text.includes("failed to fetch") ||
    text.includes("networkerror") ||
    text.includes("cors") ||
    text.includes("load failed")
  ) {
    return new AuditRequestError(
      "The Azure Resource Manager request could not reach the service (network or CORS error). Function App scanning is unavailable.",
    );
  }
  return new AuditRequestError(
    message || code || "Azure Resource Manager request failed.",
  );
}

function createArmRequester(context: CopilotComponentContext): IArmRequester {
  // AadHttpClient acquires its token on the first request, and in the
  // embedded Copilot host that acquisition can fail (for example, an MSAL
  // popup_window_error). Creating the client lazily keeps such a failure
  // inside the Function App scan, where loadSnapshot reports it as a
  // warning, instead of failing the whole audit configuration.
  let clientPromise: Promise<AadHttpClient> | undefined;
  const getClient = (): Promise<AadHttpClient> => {
    clientPromise ??= context.aadHttpClientFactory
      .getClient(ARM_URL)
      .catch((error: unknown) => {
        // A failed client creation is retried with the next request.
        clientPromise = undefined;
        throw armError(error);
      });
    return clientPromise;
  };
  return {
    async get<T>(url: string, signal?: AbortSignal): Promise<T> {
      try {
        return armResponse<T>(
          await (await getClient()).get(url, AadHttpClient.configurations.v1, {
            signal,
          }),
        );
      } catch (error) {
        throw armError(error);
      }
    },
    async post<T>(
      url: string,
      body: unknown,
      signal?: AbortSignal,
    ): Promise<T> {
      try {
        return armResponse<T>(
          await (await getClient()).post(url, AadHttpClient.configurations.v1, {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal,
          }),
        );
      } catch (error) {
        throw armError(error);
      }
    },
  };
}

export async function createCopilotAuditDataSource(
  context: CopilotComponentContext,
  includeFunctionApps: boolean = true,
  includeSiteCatalogs: boolean = false,
  // STAGE D diagnostic mode: skip only the ARM scan; Graph and SharePoint
  // continue so a failing Azure sign-in path can be isolated from the rest
  // of the audit pipeline.
  disableArmScanForDiagnostics: boolean = false,
): Promise<IAuditDataSource> {
  const graph = await createGraphRequester(context);
  return createAuditDataSource({
    graph,
    sharePoint: createSharePointRequester(context),
    // The ARM client is created lazily on the first request, so an Azure
    // sign-in failure can never fail this configuration.
    arm:
      includeFunctionApps && !disableArmScanForDiagnostics
        ? createArmRequester(context)
        : undefined,
    webAbsoluteUrl: context.pageContext.web.absoluteUrl,
    tenantId: context.pageContext.aadInfo.tenantId.toString(),
    accountName: context.pageContext.user.loginName,
    settings: {
      // Site collection App Catalogs are opt-in; the tenant App Catalog is
      // always scanned regardless of this setting.
      includeSiteCatalogs,
      additionalDefaultScopes: parseDefaultScopes(undefined),
    },
  });
}
