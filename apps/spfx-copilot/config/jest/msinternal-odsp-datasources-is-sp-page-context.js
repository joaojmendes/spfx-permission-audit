// Jest stub for the internal "@msinternal/odsp-datasources" module that
// @microsoft/sp-http-base requires while loading (DigestCache). The SPFx
// webpack build externalizes the package, so Jest maps the specifier to this
// stub via config/jest.config.json. The function is only called behind an
// SPFlight check during live digest resolution, which unit tests never perform.
"use strict";
module.exports = {
  getSafeWebServerRelativeUrl: function getSafeWebServerRelativeUrl() {
    return "";
  },
};