import { resolveAuditPresentation } from "./resolveAuditPresentation";

describe("resolveAuditPresentation", () => {
  it("opens every permission when no or incomplete properties are supplied", () => {
    for (const properties of [
      undefined,
      {},
      // Copilot Workbench form defaults: the first value of every field.
      {
        intent: "permissionUsage" as const,
        permission: "",
        resource: "  ",
        applicationName: "",
        applicationId: "",
        risk: "high" as const,
        deploymentStatus: "deployed" as const,
        functionAppStatus: "ok" as const,
        includeFunctionApps: false,
      },
    ]) {
      const { initialState, query } = resolveAuditPresentation(properties);
      expect(initialState.view).toBe("permissions");
      expect(initialState.permissionSearch).toBeUndefined();
      expect(initialState.permissionFilters?.risk).toBeUndefined();
      expect(initialState.permissionFilters?.usage).toBeUndefined();
      expect(query.intent).toBe("auditSummary");
      expect(query.includeFunctionApps).toBeUndefined();
    }
  });

  it("presets the permission search and opens the matching permission", () => {
    const { initialState, query } = resolveAuditPresentation({
      intent: "permissionUsage",
      permission: " Sites.FullControl.All ",
      resource: "Microsoft Graph",
    });
    expect(query).toMatchObject({
      intent: "permissionUsage",
      permission: "Sites.FullControl.All",
    });
    expect(initialState).toMatchObject({
      view: "permissions",
      permissionSearch: "Sites.FullControl.All Microsoft Graph",
      focus: query,
    });
    expect(
      resolveAuditPresentation({
        permission: "User.Read",
        resource: "https://graph.microsoft.com",
      }).initialState.permissionSearch,
    ).toBe("User.Read");
  });

  it("maps risk and classification requests to permission filters", () => {
    expect(
      resolveAuditPresentation({ intent: "highRiskPermissions" }).initialState
        .permissionFilters,
    ).toMatchObject({ risk: ["high"] });
    expect(
      resolveAuditPresentation({ intent: "unrequestedPermissions" })
        .initialState.permissionFilters,
    ).toMatchObject({ classification: ["notDeclared"] });
  });

  it("opens the applications and Function Apps views", () => {
    expect(
      resolveAuditPresentation({ applicationName: "Contoso Intranet" })
        .initialState,
    ).toMatchObject({
      view: "applications",
      applicationSearch: "Contoso Intranet",
      focus: { intent: "appPermissions" },
    });
    expect(
      resolveAuditPresentation({
        intent: "functionAppAudit",
        functionAppStatus: "review",
      }).initialState,
    ).toEqual({ view: "functions", functionStatus: "review" });
  });
});
