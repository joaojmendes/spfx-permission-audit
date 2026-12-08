// Jest stub for the internal "@msinternal/sp-telemetry" package required while
// @microsoft/sp-component-base loads (WebPartLoadDataCollector). The SPFx
// webpack build externalizes the package, so Jest maps the specifier to this
// stub via config/jest.config.json. The functions are only called while
// collecting live performance telemetry, which unit tests never perform.
"use strict";
module.exports = {
  _PerformanceLogger: {
    now: function now() {
      return 0;
    },
    fullPageLoad: function fullPageLoad() {},
    getScenarioId: function getScenarioId() {
      return "";
    },
    getWebpartFlightsAndExperiments: function getWebpartFlightsAndExperiments() {
      return "";
    },
    readComponentBreakdown: function readComponentBreakdown() {
      return undefined;
    },
    readTempData: function readTempData() {
      return undefined;
    },
    readFullEUPLBreakDown: function readFullEUPLBreakDown() {
      return {};
    },
  },
  _PerformanceDataDimensions: {
    Layout: "Layout",
    DataProvider: "DataProvider",
  },
};