import type { IAuditQuery } from "@spfx-permission-audit/audit-core";

/**
 * Decides whether a Copilot request initialises the Azure Resource Manager
 * scan. An explicit includeFunctionApps always wins. Otherwise the scan is
 * OFF by default in the Copilot component (product decision): the production
 * Copilot webview blocks interactive MSAL popups (popup_window_error), so
 * ARM token acquisition fails there for every hosted user. When off, no ARM
 * client is created, no Azure sign-in prompt can appear, the audit UI hides
 * the Function Apps surface entirely, and no scan-off banner is shown.
 * Graph and SharePoint continue unaffected.
 */
export function resolveFunctionAppScan(query: IAuditQuery): boolean {
  return query.includeFunctionApps ?? false;
}