"use strict";

const { shell } = require("electron");

/** Hostnames allowed for shell.openExternal (https only). */
const TRUSTED_EXTERNAL_HOSTS = new Set([
  "discord.com",
  "www.discord.com",
  "discord.gg",
  "github.com",
  "www.github.com",
  "raw.githubusercontent.com",
]);

const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
  "font-src 'self' data:; img-src 'self' data: https://cdn.discordapp.com https://media.discordapp.net; " +
  "connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const SECURITY_HEADERS = {
  "Content-Security-Policy": CSP,
  "X-Content-Type-Options": "nosniff",
};

function isTrustedExternalUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return TRUSTED_EXTERNAL_HOSTS.has(host);
  } catch {
    return false;
  }
}

function safeOpenExternal(url) {
  if (!isTrustedExternalUrl(url)) return false;
  shell.openExternal(url);
  return true;
}

function createSenderGuard(getLogWindow) {
  return function isTrustedSender(webContents) {
    const win = getLogWindow();
    if (!win || win.isDestroyed()) return false;
    return webContents === win.webContents;
  };
}

function registerWebContentsSecurity(app, getLogWindow) {
  app.on("web-contents-created", (_e, contents) => {
    contents.on("will-navigate", (event, url) => {
      if (!url.startsWith("app://")) event.preventDefault();
    });
    contents.setWindowOpenHandler(({ url }) => {
      safeOpenExternal(url);
      return { action: "deny" };
    });
  });
}

module.exports = {
  CSP,
  SECURITY_HEADERS,
  TRUSTED_EXTERNAL_HOSTS,
  isTrustedExternalUrl,
  safeOpenExternal,
  createSenderGuard,
  registerWebContentsSecurity,
};
