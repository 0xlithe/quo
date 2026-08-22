"use strict";

const path = require("path");
const { app } = require("electron");

let autoUpdater = null;

function getAutoUpdater() {
  if (autoUpdater) return autoUpdater;
  try {
    ({ autoUpdater } = require("electron-updater"));
  } catch {
    return null;
  }
  return autoUpdater;
}

/** Default update feed: https://github.com/0xlithe/statusquo/releases */
function getGithubPublishConfig() {
  const envRepo = !app.isPackaged ? process.env.QUO_UPDATE_REPO : null;
  if (envRepo && envRepo.includes("/")) {
    const [owner, name] = envRepo.split("/").map((s) => s.trim());
    if (owner && name) return { owner, repo: name };
  }

  try {
    const pkgPath = path.join(app.getAppPath(), "package.json");
    const pkg = require(pkgPath);
    if (pkg.publish && pkg.publish.provider === "github" && pkg.publish.owner && pkg.publish.repo) {
      return { owner: pkg.publish.owner, repo: pkg.publish.repo };
    }
  } catch {
    /* fall through */
  }

  return { owner: "0xlithe", repo: "statusquo" };
}

/**
 * Check for updates in packaged builds only. Never exposed to renderer via IPC.
 */
function initAutoUpdater({ pushLog, getLogWindow, onUpdateAvailable, onUpdateDownloaded }) {
  if (!app.isPackaged) return;

  const updater = getAutoUpdater();
  if (!updater) return;

  updater.autoDownload = false;
  updater.allowDowngrade = false;
  updater.autoInstallOnAppQuit = true;

  const { owner, repo } = getGithubPublishConfig();
  updater.setFeedURL({ provider: "github", owner, repo });

  updater.on("update-available", (info) => {
    pushLog("[update]", `Version ${info.version} available`, "connecting");
    if (typeof onUpdateAvailable === "function") {
      onUpdateAvailable(info);
    }
  });

  updater.on("update-not-available", () => {
    /* silent */
  });

  updater.on("error", (err) => {
    pushLog("[update]", err.message || "update check failed", "offline");
  });

  updater.on("update-downloaded", (info) => {
    pushLog("[update]", `Downloaded ${info.version} — ready to install on quit`, "online");
    if (typeof onUpdateDownloaded === "function") {
      onUpdateDownloaded(info);
    }
  });

  setTimeout(() => {
    updater.checkForUpdates().catch(() => {});
  }, 15_000);
}

module.exports = { initAutoUpdater, getAutoUpdater, getGithubPublishConfig };
