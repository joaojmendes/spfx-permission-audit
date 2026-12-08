// Jest setup for the Copilot tests. The jsdom environment used by the SPFx rig
// does not implement the User Timing API (performance.mark/measure), which
// @microsoft/sp-copilot-component calls while measuring component lifecycle
// phases. Node's perf_hooks implementation is wired in when it is missing.
"use strict";

if (typeof performance !== "undefined" && typeof performance.mark !== "function") {
  const { performance: nodePerformance } = require("node:perf_hooks");
  performance.mark = nodePerformance.mark.bind(nodePerformance);
  performance.measure = nodePerformance.measure.bind(nodePerformance);
  performance.clearMarks = nodePerformance.clearMarks.bind(nodePerformance);
  performance.clearMeasures = nodePerformance.clearMeasures.bind(
    nodePerformance,
  );
}

// The SPFx system shell normally initializes kill switches before any component
// loads. Without it, @microsoft/sp-core-library throws "Killswitches are not
// initialized" the first time a component checks one. Initializing with no
// activated switches reproduces the production default: every switch off.
const { _SPKillSwitch } = require("@microsoft/sp-core-library");
if (!_SPKillSwitch._isInitialized) {
  _SPKillSwitch.initialize(undefined);
}