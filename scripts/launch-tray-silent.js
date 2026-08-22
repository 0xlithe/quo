"use strict";

/**
 * Start QuO detached from any console — tray icon only, no CMD window.
 * Builds the UI first if dist/renderer is missing.
 */
const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const TRAY = path.join(ROOT, "tray.js");
const RENDERER = path.join(ROOT, "dist", "renderer", "index.html");

function electronBin() {
  try {
    return require("electron");
  } catch {
    return null;
  }
}

function buildIfNeeded() {
  if (fs.existsSync(RENDERER) && fs.existsSync(path.join(ROOT, "preload.js"))) return;
  const result = spawnSync("npm", ["run", "build"], {
    cwd: ROOT,
    stdio: "ignore",
    shell: true,
    windowsHide: true,
  });
  if (result.status !== 0) process.exit(result.status || 1);
}

function launch() {
  const bin = electronBin();
  if (!bin) {
    process.exit(1);
  }

  const child = spawn(bin, [TRAY], {
    cwd: ROOT,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    env: {
      ...process.env,
      ELECTRON_NO_ATTACH_CONSOLE: "1",
      ELECTRON_ENABLE_LOGGING: "0",
    },
  });
  child.unref();
}

buildIfNeeded();
launch();
