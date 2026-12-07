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
import type { IGraphError } from "../models/AuditAdapterModels";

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

async function armResponse<T>(response: HttpClientResponse): Promise<T> {
  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`;
    try {
      const body = (await response.json()) as { error?: { message?: string } };
      message = body.error?.message ?? message;
    } catch {
      // Preserve the HTTP status when the response body is unreadable.
    }
    throw new AuditRequestError(message, response.status);
  }
  return (await response.json()) as T;
}

async function createArmRequester(
  context: CopilotComponentContext,
): Promise<IArmRequester> {
  const client = await context.aadHttpClientFactory.getClient(ARM_URL);
  return {
    async get<T>(url: string, signal?: AbortSignal): Promise<T> {
      return armResponse<T>(
        await client.get(url, AadHttpClient.configurations.v1, { signal }),
      );
    },
    async post<T>(
      url: string,
      body: unknown,
      signal?: AbortSignal,
    ): Promise<T> {
      return armResponse<T>(
        await client.post(url, AadHttpClient.configurations.v1, {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal,
        }),
      );
    },
  };
}

export async function createCopilotAuditDataSource(
  context: CopilotComponentContext,
  includeFunctionApps: boolean = true,
): Promise<IAuditDataSource> {
  const [graph, arm] = await Promise.all([
    createGraphRequester(context),
    includeFunctionApps ? createArmRequester(context) : undefined,
  ]);
  return createAuditDataSource({
    graph,
    sharePoint: createSharePointRequester(context),
    arm,
    webAbsoluteUrl: context.pageContext.web.absoluteUrl,
    tenantId: context.pageContext.aadInfo.tenantId.toString(),
    accountName: context.pageContext.user.loginName,
    settings: {
      includeSiteCatalogs: true,
      additionalDefaultScopes: parseDefaultScopes(undefined),
    },
  });
}
