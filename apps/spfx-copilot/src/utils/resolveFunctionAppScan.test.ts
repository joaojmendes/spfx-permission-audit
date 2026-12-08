import type { IAuditQuery } from "@spfx-permission-audit/audit-core";
import { resolveFunctionAppScan } from "./resolveFunctionAppScan";

const query = (
  intent: IAuditQuery["intent"],
  includeFunctionApps?: boolean,
): IAuditQuery => ({ intent, includeFunctionApps });

describe("resolveFunctionAppScan", () => {
  it("honours an explicit opt-out for every intent", () => {
    for (const intent of [
      "auditSummary",
      "functionAppAudit",
      "permissionDetails",
      "appPermissions",
    ] as const) {
      expect(resolveFunctionAppScan(query(intent, false))).toBe(false);
    }
  });

  it("honours an explicit opt-in for every intent", () => {
    for (const intent of [
      "auditSummary",
      "permissionDetails",
      "appPermissions",
      "functionAppAudit",
    ] as const) {
      expect(resolveFunctionAppScan(query(intent, true))).toBe(true);
    }
  });

  it("scans Azure only for functionAppAudit when unspecified", () => {
    expect(resolveFunctionAppScan(query("functionAppAudit"))).toBe(true);
    for (const intent of [
      "auditSummary",
      "permissionUsage",
      "permissionDetails",
      "highRiskPermissions",
      "unrequestedPermissions",
      "pendingPermissions",
      "appPermissions",
    ] as const) {
      expect(resolveFunctionAppScan(query(intent))).toBe(false);
    }
  });
});