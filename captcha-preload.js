// src/preload/captcha.ts
var import_electron = require("electron");
var DISCORD_HOSTS = /* @__PURE__ */ new Set(["discord.com", "www.discord.com", "discord.gg"]);
function isAllowedExternalUrl(url) {
  if (typeof url !== "string" || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== "https:") return false;
    return DISCORD_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}
import_electron.contextBridge.exposeInMainWorld("captchaAPI", {
  submit: (token) => import_electron.ipcRenderer.send("captcha-solved", token),
  ready: () => import_electron.ipcRenderer.send("captcha-ready"),
  fail: (message) => import_electron.ipcRenderer.send("captcha-failed", message),
  openUrl: (url) => {
    if (isAllowedExternalUrl(url)) import_electron.ipcRenderer.send("captcha-open-url", url.trim());
  }
});
