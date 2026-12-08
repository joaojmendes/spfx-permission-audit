import type { IAuditQuery } from "@spfx-permission-audit/audit-core";

/**
 * Decides whether a Copilot request initialises the Azure Resource Manager
 * scan. An explicit includeFunctionApps always wins. Otherwise the scan is
 * ON by default for every intent (product decision: the Azure scan must
 * always be active unless explicitly disabled). ARM failures are isolated
 * by the lazy client and reported as scan warnings, so an unavailable
 * Azure sign-in never breaks the Graph/SharePoint audit.
 */
export function resolveFunctionAppScan(query: IAuditQuery): boolean {
  return query.includeFunctionApps ?? true;
}