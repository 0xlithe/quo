"use strict";

const path = require("path");
const { app } = require("electron");

const ROOT = path.join(__dirname, "..", "..");
const packaged = app.isPackaged;
/** Writable profile root — install dir in dev, userData when packaged. */
const USER_ROOT = packaged ? app.getPath("userData") : ROOT;

module.exports = {
  ROOT,
  USER_ROOT,
  DATA_DIR: path.join(USER_ROOT, "data"),
  CONFIG_PATH: path.join(USER_ROOT, "config.json"),
  /** Shipped template (read-only inside asar when packaged). */
  BUNDLED_EXAMPLE_PATH: path.join(ROOT, "config.example.json"),
  ICON_PATH: path.join(ROOT, "assets", "icon.ico"),
  TRAY_PNG: path.join(ROOT, "assets", "tray.png"),
  ICON_FALLBACK: path.join(ROOT, "assets", "tray.png"),
  RENDERER_HTML: path.join(ROOT, "dist", "renderer", "index.html"),
  PRELOAD: path.join(ROOT, "preload.js"),
  VALID_STATUSES: ["online", "idle", "dnd", "invisible"],
  STATUS_LABEL: { online: "Online", idle: "Idle", dnd: "Do Not Disturb", invisible: "Invisible" },
  MAX_LOG_BUFFER: 1000,
  /** IPC / payload limits */
  MAX_TOKENS_PER_ADD: 20,
  MAX_MESSAGE_LENGTH: 2000,
  MAX_RECIPIENTS: 5000,
  MAX_GUILD_ID_LENGTH: 32,
  MAX_ROLE_ID_LENGTH: 32,
  MAX_CAMPAIGN_NAME_LENGTH: 120,
  MAX_OPT_IN_USERS_RETURN: 50,
};
