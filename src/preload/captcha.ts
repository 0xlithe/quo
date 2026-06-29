import { contextBridge, ipcRenderer } from "electron";

const DISCORD_HOSTS = new Set(["discord.com", "www.discord.com", "discord.gg"]);

function isAllowedExternalUrl(url: unknown): boolean {
  if (typeof url !== "string" || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== "https:") return false;
    return DISCORD_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

contextBridge.exposeInMainWorld("captchaAPI", {
  submit: (token: string) => ipcRenderer.send("captcha-solved", token),
  ready: () => ipcRenderer.send("captcha-ready"),
  fail: (message: string) => ipcRenderer.send("captcha-failed", message),
  openUrl: (url: string) => {
    if (isAllowedExternalUrl(url)) ipcRenderer.send("captcha-open-url", url.trim());
  },
});
