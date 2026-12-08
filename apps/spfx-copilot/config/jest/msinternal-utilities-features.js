// Jest stub for the internal "@msinternal/utilities-features" package required
// while @microsoft/sp-http-base loads (SPBrowserCookieRefresher). The SPFx
// webpack build externalizes the package, so Jest maps the specifier to this
// stub via config/jest.config.json. The flags are only read while building the
// live cookie-refresh popup URL, which unit tests never perform.
"use strict";
module.exports = {
  FeatureOverrides: {
    CanOverride: false,
  },
};