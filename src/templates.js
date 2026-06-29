"use strict";

/** Replace {username}, {userId}, {lane}, {displayName}, {globalName}. */
function applyTemplate(text, vars) {
  if (!text) return "";
  return String(text).replace(/\{(\w+)\}/g, (_, key) => {
    const v = vars[key];
    return v != null && v !== "" ? String(v) : `{${key}}`;
  });
}

module.exports = { applyTemplate };
