// Jest stub for the internal "@msinternal/odsp-core-bundle" package required
// while @microsoft/sp-core-library loads (SPExperiment and the library index).
// The SPFx webpack build externalizes the package, so Jest maps the specifier
// to this stub via config/jest.config.json. SPFx only calls these functions
// during live experiment evaluation and versioned path resolution, which unit
// tests never perform.
"use strict";
module.exports = {
  getVariantAndLogExposure: function getVariantAndLogExposure() {
    return undefined;
  },
  _getVariantWithoutLogging: function _getVariantWithoutLogging() {
    return undefined;
  },
  getPrimaryVersionedPath: function getPrimaryVersionedPath(path) {
    return path;
  },
  // @microsoft/sp-diagnostics (QosMonitor) formats unexpected failures with
  // these while the component lifecycle runs.
  getErrorMessage: function getErrorMessage(error) {
    return error instanceof Error ? error.message : String(error);
  },
  CustomError: class CustomError extends Error {},
  getQosEndSchemaFromError: function getQosEndSchemaFromError() {
    return undefined;
  },
};