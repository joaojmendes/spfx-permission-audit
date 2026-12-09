import { z } from "zod";
import type { IPermissionAuditCopilotComponentProperties } from "../../models/PermissionAuditComponentModels";

const propertiesSchema: z.ZodType<IPermissionAuditCopilotComponentProperties> =
  z.object({
  intent: z
    .enum([
      "permissionUsage",
      "permissionDetails",
      "highRiskPermissions",
      "unrequestedPermissions",
      "pendingPermissions",
      "appPermissions",
      "functionAppAudit",
      "auditSummary",
    ])
    .optional()
    .describe("The deterministic audit query to execute."),
  permission: z
    .string()
    .optional()
    .describe("Permission or delegated scope name, such as User.Read."),
  resource: z
    .string()
    .optional()
    .describe("API resource display name, application ID, or App ID URI."),
  applicationName: z
    .string()
    .optional()
    .describe("SPFx application or Azure Function App name."),
  applicationId: z
    .string()
    .optional()
    .describe("SPFx product or application identifier."),
  risk: z
    .enum(["high", "medium", "low"])
    .optional()
    .describe("Permission risk classification."),
  deploymentStatus: z
    .enum(["deployed", "notDeployed"])
    .optional()
    .describe("Filter SPFx applications by deployment state."),
  functionAppStatus: z
    .enum(["ok", "review", "blocked", "notSpfx", "unreadable"])
    .optional()
    .describe("Filter Function Apps by audit status."),
  includeFunctionApps: z
    .boolean()
    .optional()
    .describe(
      "Whether to scan accessible Azure Function Apps. Defaults to true; set false to skip the Azure scan.",
    ),
  includeSiteCatalogs: z
    .boolean()
    .optional()
    .describe(
      "Whether to also scan site collection App Catalogs. Defaults to false; the tenant App Catalog is always scanned.",
    ),
  disableAzureScanDiagnostics: z
    .boolean()
    .optional()
    .describe(
      "Diagnostic override that skips the Azure Resource Manager scan for this invocation while Graph and SharePoint still run. Defaults to false.",
    ),
  });

export default z.toJSONSchema(propertiesSchema, { target: "draft-7" });
