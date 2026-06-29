"use strict";

/** Consistent IPC result envelope (skill: success / data / error). */
function ok(data = {}) {
  return { success: true, ok: true, ...data };
}

function fail(error, extra = {}) {
  const message = typeof error === "string" ? error : error?.message || "unknown error";
  return { success: false, ok: false, error: message, ...extra };
}

module.exports = { ok, fail };
