// Jest stub for the internal "@msinternal/ecs-flight" package required while
// @microsoft/sp-core-library loads (SPFlight). The SPFx webpack build
// externalizes the package, so Jest maps the specifier to this stub via
// config/jest.config.json. SPFlight only calls these functions during live
// flight evaluation, which unit tests never perform.
"use strict";
module.exports = {
  initializeEcsClientFeatures: function initializeEcsClientFeatures() {},
  isEcsFlightEnabled: function isEcsFlightEnabled() {
    return false;
  },
};