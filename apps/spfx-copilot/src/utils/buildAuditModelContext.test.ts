import type { IPermissionQueryResult } from "@spfx-permission-audit/audit-core";
import { buildAuditModelContext } from "./buildAuditModelContext";

const result: IPermissionQueryResult = {
  kind: "permissions",
  intent: "permissionDetails",
  title: "Permission details",
  summary: "1 granted permission matched.",
  loadedAt: "2026-12-06T20:00:00.000Z",
  warnings: ["A catalog was not readable."],
  coverage: {
    status: "partial",
    catalogCount: 2,
    readableCatalogCount: 1,
    scannedAppCount: 4,
    azureScanStatus: "complete",
  },
  permissions: [
    {
      key: "graph|user",
      scope: "User.Read",
      resource: "Microsoft Graph",
      resourceAppId: "00000003-0000-0000-c000-000000000000",
      resourceId: "graph",
      resourceAliases: ["Microsoft Graph"],
      consent: "allUsers",
      userConsentCount: 0,
      grantIds: ["grant"],
      classification: "declared",
      risk: "low",
      isMicrosoftResource: true,
      apps: [],
      deployedAppCount: 0,
    },
  ],
  applications: [],
};

describe("buildAuditModelContext", () => {
  it("projects only bounded audit context to the model", () => {
    const update = buildAuditModelContext(
      result,
      "Microsoft Graph: User.Read",
    );
    expect(update.structuredContent.resultCount).toBe(1);
    expect(update.structuredContent.selection).toBe(
      "Microsoft Graph: User.Read",
    );
    expect(update.structuredContent).not.toHaveProperty("snapshot");
    expect(update.text).toContain("Current selection");
  });
});
