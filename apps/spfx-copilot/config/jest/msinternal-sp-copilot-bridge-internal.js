// Jest stub for the internal "@msinternal/sp-copilot-bridge-internal" package
// required while @microsoft/sp-copilot-component loads. The SPFx webpack build
// externalizes the package, so Jest maps the specifier to this stub via
// config/jest.config.json. Tests never construct a real SPCopilotBridge; they
// inject a jest.fn()-driven fake through MockCopilotComponentContext, so the
// internal transport class is never instantiated.
"use strict";
module.exports = {
  _SPCopilotBridgeInternal: class _SPCopilotBridgeInternal {},
  _toTelemetryExtraData: function _toTelemetryExtraData() {
    return undefined;
  },
};