import type { IAuditQuery } from "@spfx-permission-audit/audit-core";

/**
 * Decides whether a Copilot request initialises the Azure Resource Manager
 * scan. An explicit includeFunctionApps always wins. Otherwise only
 * functionAppAudit requests scan Azure, so general permission, application
 * and summary queries never trigger ARM token acquisition in the embedded
 * Copilot host, where interactive sign-in can fail.
 */
export function resolveFunctionAppScan(query: IAuditQuery): boolean {
  return query.includeFunctionApps ?? query.intent === "functionAppAudit";
}