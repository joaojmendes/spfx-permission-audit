// Jest stub for the internal "@msinternal/sp-safehtml" package required while
// @microsoft/sp-component-base loads (PropertyMetadataProcessor). The SPFx
// webpack build externalizes the package, so Jest maps the specifier to this
// stub via config/jest.config.json. The functions are only called while
// sanitizing live property-pane HTML, which unit tests never perform.
"use strict";
module.exports = {
  SafeHtml: {
    isSafeLinkProtocol: function isSafeLinkProtocol() {
      return true;
    },
    clean: function clean(html) {
      return html;
    },
  },
};