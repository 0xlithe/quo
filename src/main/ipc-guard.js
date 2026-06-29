"use strict";

const { ipcMain } = require("electron");
const { fail } = require("./ipc-result");

/**
 * Register an invoke handler that only accepts calls from the trusted main window.
 */
function createGuardedIpc(isTrustedSender) {
  return function guardedHandle(channel, handler) {
    ipcMain.handle(channel, (event, ...args) => {
      if (!isTrustedSender(event.sender)) {
        return fail("untrusted sender");
      }
      return handler(event, ...args);
    });
  };
}

module.exports = { createGuardedIpc };
