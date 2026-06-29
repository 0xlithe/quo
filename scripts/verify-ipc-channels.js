"use strict";

/**
 * Verifies preload invoke channels match registry AND main-process handlers exist.
 * Run in CI: node scripts/verify-ipc-channels.js
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const { INVOKE_CHANNELS, SEND_CHANNELS } = require("../src/main/ipc-channels");

const preloadPath = path.join(ROOT, "preload.js");
const registerIpcPath = path.join(ROOT, "src", "main", "register-ipc.js");

const preload = fs.readFileSync(preloadPath, "utf8");
const registerIpc = fs.readFileSync(registerIpcPath, "utf8");

const invokeMatches = [...preload.matchAll(/ipcRenderer\.invoke\("([^"]+)"/g)].map((m) => m[1]);
const sendMatches = [...preload.matchAll(/ipcRenderer\.send\("([^"]+)"/g)].map((m) => m[1]);
const handlerMatches = [
  ...registerIpc.matchAll(/guardedHandle\("([^"]+)"/g),
  ...registerIpc.matchAll(/ipcMain\.handle\("([^"]+)"/g),
].map((m) => m[1]);

const registeredHandlers = [...new Set(handlerMatches)];

const missingInvoke = invokeMatches.filter((ch) => !INVOKE_CHANNELS.includes(ch));
const missingSend = sendMatches.filter((ch) => !SEND_CHANNELS.includes(ch));
const extraInvoke = INVOKE_CHANNELS.filter((ch) => !invokeMatches.includes(ch));
const missingHandlers = INVOKE_CHANNELS.filter((ch) => !registeredHandlers.includes(ch));
const orphanHandlers = registeredHandlers.filter((ch) => !INVOKE_CHANNELS.includes(ch));

let failed = false;

if (missingInvoke.length) {
  console.error("Preload invoke channels missing from registry:", missingInvoke);
  failed = true;
}
if (missingSend.length) {
  console.error("Preload send channels missing from registry:", missingSend);
  failed = true;
}
if (extraInvoke.length) {
  console.error("Registry invoke channels not used in preload:", extraInvoke);
  failed = true;
}
if (missingHandlers.length) {
  console.error("Registry invoke channels missing ipcMain handler in register-ipc.js:", missingHandlers);
  failed = true;
}
if (orphanHandlers.length) {
  console.error("Handlers registered but not in INVOKE_CHANNELS registry:", orphanHandlers);
  failed = true;
}

if (failed) process.exit(1);
console.log(
  `IPC channel check passed (${invokeMatches.length} invoke, ${sendMatches.length} send, ${registeredHandlers.length} handlers).`
);
