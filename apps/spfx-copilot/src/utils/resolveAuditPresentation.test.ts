import { resolveAuditPresentation } from "./resolveAuditPresentation";

describe("resolveAuditPresentation", () => {
  it("opens every permission when no or incomplete properties are supplied", () => {
    for (const properties of [undefined, {}]) {
      const { initialState, query } = resolveAuditPresentation(properties);
      expect(initialState.view).toBe("permissions");
      expect(initialState.permissionSearch).toBeUndefined();
      expect(initialState.permissionFilters?.risk).toBeUndefined();
      expect(initialState.permissionFilters?.usage).toBeUndefined();
      expect(query.intent).toBe("auditSummary");
      expect(query.includeFunctionApps).toBeUndefined();
    }
  });

  it("preserves an explicit includeFunctionApps opt-out through the fallback", () => {
    // Copilot Workbench form defaults: the first value of every field.
    const { initialState, query } = resolveAuditPresentation({
      intent: "permissionUsage",
      permission: "",
      resource: "  ",
      applicationName: "",
      applicationId: "",
      risk: "high" as const,
      deploymentStatus: "deployed" as const,
      functionAppStatus: "ok" as const,
      includeFunctionApps: false,
    });
    expect(initialState.view).toBe("permissions");
    expect(initialState.permissionSearch).toBeUndefined();
    expect(initialState.permissionFilters?.risk).toBeUndefined();
    expect(initialState.permissionFilters?.usage).toBeUndefined();
    expect(query.intent).toBe("auditSummary");
    // The fallback drops the incidental search filters, but the documented
    // contract keeps an explicit opt-out: false skips the Azure scan.
    expect(query.includeFunctionApps).toBe(false);
  });

  it("keeps an explicit includeFunctionApps opt-in through the fallback", () => {
    const { query } = resolveAuditPresentation({
      intent: "permissionUsage",
      includeFunctionApps: true,
    });
    expect(query).toEqual({
      intent: "auditSummary",
      includeFunctionApps: true,
    });
  });

  // Regression: every query path must preserve the explicitly supplied
  // includeFunctionApps, including the incomplete permissionUsage fallback.
  it("preserves includeFunctionApps on every query path", () => {
    for (const includeFunctionApps of [true, false, undefined]) {
      const cases: [string, Parameters<typeof resolveAuditPresentation>[0]][] = [
        ["auditSummary", { intent: "auditSummary" }],
        ["functionAppAudit", { intent: "functionAppAudit" }],
        ["permissionDetails", { intent: "permissionDetails", permission: "User.Read" }],
        ["appPermissions", { applicationName: "Contoso Intranet" }],
        ["incomplete permissionUsage", { intent: "permissionUsage" }],
      ];
      for (const [, properties] of cases) {
        const { query } = resolveAuditPresentation({
          ...properties,
          includeFunctionApps,
        });
        expect(query.includeFunctionApps).toBe(includeFunctionApps);
      }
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
