"use strict";

const { app, Tray, Menu, BrowserWindow, nativeImage, shell, dialog, protocol, net, session, Notification } = require("electron");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const { PresenceClient } = require("./src/gateway");
const { OpsHub } = require("./src/ops");
const { CampaignRunner } = require("./src/campaigns");
const { OptInStore } = require("./src/optin");
const { pickAccountForTicket } = require("./src/ticket-tool");
const { filterSplycTickets } = require("./src/splyc-tickets");
const { ClosedTicketStore, mergeMessages } = require("./src/closed-tickets");
const { fetchChannelMessages, setStatusSetting } = require("./src/rest");
const { UnifiedInboxStore } = require("./src/unified-inbox");
const { CheckpointStore } = require("./src/checkpoints");
const { openCaptchaSolverWindow } = require("./src/captcha-window");
const {
  DATA_DIR,
  CONFIG_PATH,
  ICON_PATH,
  TRAY_PNG,
  ICON_FALLBACK,
  RENDERER_HTML,
  PRELOAD,
  VALID_STATUSES,
  STATUS_LABEL,
  MAX_LOG_BUFFER,
} = require("./src/main/constants");
const APP_USER_MODEL_ID = "com.quo.statusquo";
if (process.platform === "win32") app.setAppUserModelId(APP_USER_MODEL_ID);
const { TokenVault } = require("./src/main/token-vault");
const { ConfigStore } = require("./src/main/config-store");
const { SECURITY_HEADERS, createSenderGuard, registerWebContentsSecurity, safeOpenExternal } = require("./src/main/security");
const { registerIpcHandlers } = require("./src/main/register-ipc");
const { initAutoUpdater, getAutoUpdater, getGithubPublishConfig } = require("./src/main/updater");
const { AccountSyncService } = require("./src/account-sync");

// Serve the built renderer from a real secure origin (app://local/...) so ES
// modules, fonts, and CORS behave like a normal web app instead of file://.
protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);

let tray = null;
let logWindow = null;
let isQuitting = false;

/** @type {{id: number, client: PresenceClient, label: string, state: string}[]} */
let managed = [];
let nextId = 1;
const logBuffer = []; // ring buffer of recent log entries
/** @type {import('./src/account-sync').AccountSyncService | null} */
let accountSync = null;

const tokenVault = new TokenVault(DATA_DIR);
/** @type {import('./src/main/config-store').ConfigStore} */
let configStore;

const opsHub = new OpsHub();
const optInStore = new OptInStore(DATA_DIR);
const campaignRunner = new CampaignRunner(DATA_DIR, { optInStore });
const closedTicketStore = new ClosedTicketStore(DATA_DIR);
const unifiedInbox = new UnifiedInboxStore(DATA_DIR);
const checkpointStore = new CheckpointStore();

campaignRunner.setCheckpointStore(checkpointStore);

let checkpointNotifyBooted = false;
const checkpointSeenIds = new Set();

function notifyCheckpointRequired(cp) {
  if (!cp) return;
  const win = logWindow && !logWindow.isDestroyed() ? logWindow : null;
  if (win && win.isVisible() && win.isFocused()) return;

  if (Notification.isSupported()) {
    try {
      const n = new Notification({
        title: "QuO — Verification required",
        body: `${cp.accountLabel}: ${cp.operationLabel || "Complete CAPTCHA to continue"}`,
        silent: true,
      });
      n.on("click", () => showLogWindow());
      n.show();
    } catch {
      /* ignore */
    }
  }
}

checkpointStore.setOnUpdate((snap) => {
  broadcastCheckpoints(snap);

  if (!checkpointNotifyBooted) {
    checkpointNotifyBooted = true;
    snap.forEach((cp) => checkpointSeenIds.add(cp.id));
    return;
  }

  for (const cp of snap) {
    if (!checkpointSeenIds.has(cp.id)) {
      checkpointSeenIds.add(cp.id);
      notifyCheckpointRequired(cp);
    }
  }
  for (const id of checkpointSeenIds) {
    if (!snap.some((cp) => cp.id === id)) checkpointSeenIds.delete(id);
  }
});
campaignRunner.setOnUpdate((snap) => broadcastCampaigns(snap));
campaignRunner.setTokenResolver((accountId) => {
  const slot = managed.find((m) => m.id === accountId);
  return slot ? slot.client.token : null;
});
campaignRunner.setOnMessageSent(({ username, message, time, accountLabel }) => {
  const label = accountLabel || username || "Send";
  pushLog(label, `${username} messaged ${message} at ${time}`, "online");
});
campaignRunner.setOnCritical(({ kind, detail, campaignName, campaignId }) => {
  const title = kind === "captcha" ? "CAPTCHA required — send paused" : "Rate limited — send paused";
  opsHub.alertStore.add({
    type: "message",
    accountId: 0,
    accountLabel: "Send",
    lane: "general",
    laneLabel: "Send",
    priority: "urgent",
    title,
    body: `${campaignName || campaignId}: ${detail}`,
  });
  broadcastAlerts(opsHub.alertStore.snapshot(), opsHub.alertStore.unreadCount());
  pushLog("[campaign]", title, "offline");
});
opsHub.setOptInHandler((meta) => {
  optInStore.add(meta.userId, meta);
  if (logWindow && !logWindow.isDestroyed()) {
    logWindow.webContents.send("opt-in", { count: optInStore.count() });
  }
});
opsHub.setBroadcasters({
  onAlerts: (alerts, unread) => broadcastAlerts(alerts, unread),
  onTickets: (tickets) => broadcastTickets(tickets),
});

// ---- single instance ----------------------------------------------------
const IS_E2E_RUN = process.argv.includes("--quo-e2e");
const IS_TEST_RUN = process.argv.includes("--quo-test") || IS_E2E_RUN;

if (!IS_TEST_RUN) {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
  } else {
    app.on("second-instance", (_e, argv) => {
      if (argv.includes("--relaunch")) {
        app.relaunch({ args: process.argv.slice(1).filter((a) => a !== "--relaunch") });
        app.quit();
        return;
      }
      showLogWindow();
    });
  }
}

// ---- config -------------------------------------------------------------
function loadConfig() {
  return configStore.loadForRuntime();
}

// ---- logging ------------------------------------------------------------
function pushLog(name, msg, state) {
  const entry = { name, msg, state: state || "connecting", time: new Date().toLocaleTimeString() };
  logBuffer.push(entry);
  while (logBuffer.length > MAX_LOG_BUFFER) logBuffer.shift();
  if (logWindow && !logWindow.isDestroyed()) {
    logWindow.webContents.send("log", entry);
  }
}

/** Gateway reconnect noise — recovery is automatic; don't flood the activity log. */
function isRoutineGatewayLog(msg) {
  const m = String(msg || "").toLowerCase();
  return (
    m.startsWith("connecting") ||
    m.startsWith("reconnecting") ||
    m.startsWith("disconnected") ||
    m.includes("session resumed") ||
    m.includes("zombie") ||
    m.includes("reconnect requested") ||
    m.includes("session invalidated") ||
    m.includes("socket error")
  );
}

function broadcastAccountInvalid(payload) {
  if (logWindow && !logWindow.isDestroyed()) {
    logWindow.webContents.send("account-invalid", payload);
  }
}

function notifyInvalidToken(slot, reason) {
  const label = slot?.label || "Account";
  const nc = accountSync?.getNotificationConfig() || {
    invalidDialog: false,
    invalidNotification: true,
    invalidNotificationSilent: true,
    invalidLogLine: true,
    invalidBanner: true,
  };

  if (nc.invalidLogLine) {
    pushLog(label, `Invalid token (${reason})`, "offline");
  }
  if (nc.invalidBanner) {
    broadcastAccountInvalid({ id: slot.id, label, reason });
  }

  const win = logWindow && !logWindow.isDestroyed() ? logWindow : null;
  if (nc.invalidDialog && win && win.isVisible()) {
    dialog
      .showMessageBox(win, {
        type: "warning",
        title: "QuO — Invalid token",
        message: `${label} is no longer authorized`,
        detail:
          "Discord rejected this account's token. Update the token in Settings or remove the account from QuO.",
        buttons: ["OK"],
      })
      .catch(() => {});
    return;
  }

  if (nc.invalidNotification && Notification.isSupported()) {
    try {
      const n = new Notification({
        title: "QuO — Invalid token",
        body: `${label}: token rejected. Open QuO to fix.`,
        silent: nc.invalidNotificationSilent,
      });
      n.on("click", () => showLogWindow());
      n.show();
    } catch {
      /* ignore */
    }
  }
}

configStore = new ConfigStore(tokenVault, pushLog);

function summaryText() {
  const online = managed.filter((m) => m.state === "online").length;
  const invalid = managed.filter((m) => m.tokenStatus === "invalid").length;
  let text = `${online}/${managed.length} online`;
  if (invalid > 0) text += ` · ${invalid} invalid`;
  return text;
}

function managedRef() {
  return managed.map((s) => ({
    id: s.id,
    label: s.label,
    state: s.state,
    lane: s.client.lane || "general",
  }));
}

function accountsSnapshot() {
  return managed.map((m) => ({
    id: m.id,
    label: m.label,
    state: m.state,
    status: m.client.status,
    custom: m.client.customStatus || "",
    customEmoji: m.client.emoji?.name || "",
    lane: m.client.lane || "general",
    tokenPreview: "••••••••",
    username: m.username || "",
    avatarUrl: m.avatarUrl || null,
    health: m.health || "unknown",
    tokenStatus: m.tokenStatus || "unknown",
  }));
}

function lanesSnapshot() {
  return opsHub.lanes.map((l) => ({ id: l.id, label: l.label }));
}

function broadcastInboxDms(entries) {
  if (logWindow && !logWindow.isDestroyed()) {
    logWindow.webContents.send("inbox-dms", {
      dms: entries ?? unifiedInbox.snapshot(),
      unread: unifiedInbox.unreadCount(),
    });
  }
  if (tray) {
    const u = unifiedInbox.unreadCount();
    tray.setToolTip(`QuO — ${summaryText()}${u ? ` · ${u} unread DM(s)` : ""}`);
  }
}

function inboxConfig() {
  return { lanes: opsHub.lanes, triage: opsHub.triageConfig };
}

async function syncUnifiedInbox() {
  await unifiedInbox.syncAll(managed, inboxConfig());
  broadcastInboxDms(unifiedInbox.snapshot());
  return unifiedInbox.snapshot();
}

function broadcastAlerts(alerts, unread) {
  if (logWindow && !logWindow.isDestroyed()) {
    logWindow.webContents.send("alerts", { alerts, unread: unread ?? opsHub.alertStore.unreadCount() });
  }
}

function broadcastTickets(tickets) {
  if (logWindow && !logWindow.isDestroyed()) {
    logWindow.webContents.send("tickets", tickets);
  }
}

function closedTicketsSnapshot() {
  return filterSplycTickets(closedTicketStore.closedSnapshot(), opsHub.ticketsConfig);
}

function hydrateTicketHistory() {
  opsHub.setTicketHistory(closedTicketStore);
  const open = filterSplycTickets(closedTicketStore.openSnapshot(), opsHub.ticketsConfig);
  for (const t of open) {
    opsHub.ticketStore.upsert({ ...t, messages: t.messages || [] });
  }
  if (open.length > 0) {
    broadcastTickets(opsHub.ticketsSnapshot());
  }
}

function broadcastClosedTickets(tickets) {
  if (logWindow && !logWindow.isDestroyed()) {
    logWindow.webContents.send("closed-tickets", tickets);
  }
}

async function archiveActiveTicket(ticketId, reason = "closed") {
  const id = String(ticketId);
  const ticket = opsHub.ticketStore.tickets.get(id);
  if (!ticket) return null;

  let messages = ticket.messages || [];
  const slot = pickAccountForTicket(ticket, managed);
  if (slot?.client?.token && ticket.channelId && ticket.guildId) {
    try {
      const fetched = await fetchChannelMessages(slot.client.token, ticket.channelId, 100);
      messages = mergeMessages(messages, fetched);
    } catch {
      /* keep cached messages only */
    }
  }

  const archived = closedTicketStore.archive({ ...ticket, messages }, { reason });
  opsHub.ticketStore.remove(id);
  broadcastTickets(opsHub.ticketsSnapshot());
  broadcastClosedTickets(closedTicketsSnapshot());
  return archived;
}

function broadcastCampaigns(campaigns) {
  if (logWindow && !logWindow.isDestroyed()) {
    logWindow.webContents.send("campaigns", campaigns);
  }
}

function broadcastCheckpoints(checkpoints) {
  if (logWindow && !logWindow.isDestroyed()) {
    logWindow.webContents.send("checkpoints", checkpoints ?? checkpointStore.snapshot());
  }
}

function broadcastAccounts() {
  if (logWindow && !logWindow.isDestroyed()) {
    logWindow.webContents.send("accounts", accountsSnapshot());
  }
}

function persistAccountStatus(slot, status) {
  if (!slot?.configId || !configStore) return;
  const raw = configStore.readRaw();
  const acct = raw.accounts.find((a) => a && a.id === slot.configId);
  if (!acct) return;
  acct.status = status;
  configStore.writeRaw(raw);
}

function applyStatus(slot, status, options = {}) {
  if (!slot || !VALID_STATUSES.includes(status)) return false;
  slot.client.statusAuto = false;
  slot.client.updatePresence({ status });
  persistAccountStatus(slot, status);
  syncSavedStatus(slot, status);
  pushLog(slot.label, `status set to ${status}`, slot.state);
  if (!options.skipBroadcast) {
    broadcastAccounts();
  }
  scheduleRefresh();
  return true;
}

// Push the account-wide saved status via REST so it sticks across every session
// of the account (gateway presence alone is overridden by an online client).
function syncSavedStatus(slot, status) {
  const token = slot?.client?.token;
  if (!token || !VALID_STATUSES.includes(status)) return;
  setStatusSetting(token, status).catch((err) => {
    pushLog(slot.label, `status sync failed: ${err.message}`, slot.state);
  });
}

function reconnectSlot(slot, options = {}) {
  if (!slot) return;
  const silent = Boolean(options.silent);
  if (accountSync && slot.tokenStatus === "invalid") {
    accountSync.clearInvalidStatus(slot);
  }
  slot.state = "connecting";
  slot.health = "unknown";
  if (accountSync) accountSync.onStateChange(slot, "connecting");
  slot.client.stop();
  if (slot._startTimer) clearTimeout(slot._startTimer);
  slot._startTimer = setTimeout(() => {
    slot._startTimer = null;
    slot.client.start();
  }, 400);
  if (!silent) {
    pushLog(slot.label, "reconnecting…", "connecting");
  }
  scheduleRefresh();
}

// ---- client management --------------------------------------------------
function startClients() {
  const cfg = loadConfig();
  if (cfg.error) {
    pushLog("[error]", cfg.error.replace(/\n+/g, " "), "offline");
    dialog
      .showMessageBox({
        type: "warning",
        title: "QuO",
        message: "Could not load settings",
        detail: cfg.error,
        buttons: ["Open settings folder", "OK"],
        defaultId: 1,
      })
      .then((res) => {
        if (res.response === 0) shell.showItemInFolder(path.dirname(CONFIG_PATH));
      });
    refreshTray();
    return;
  }

  opsHub.configure(cfg);
  hydrateTicketHistory();
  campaignRunner.setDefaults(cfg.campaigns || readRawConfig().campaigns);
  if (accountSync) accountSync.configure(readRawConfig());

  cfg.accounts.forEach((acct, i) => {
    const client = new PresenceClient(acct, cfg.defaults);
    const slot = {
      id: nextId++,
      client,
      label: acct.displayName || `Account ${i + 1}`,
      state: "connecting",
      configId: acct.id || null,
      username: acct.username || "",
      avatarUrl: null,
      tokenStatus: acct.tokenStatus || "unknown",
      health: "unknown",
      lastValidatedAt: acct.lastValidatedAt || 0,
      lastRestValidated: 0,
      invalidReason: null,
    };
    if (accountSync) accountSync.applyCachedProfileToSlot(slot, acct);
    attachHandlers(slot);
    managed.push(slot);
    if (acct.tokenStatus === "invalid") {
      slot.state = "offline";
      return;
    }
    setTimeout(() => client.start(), i * 1200);
  });

  if (accountSync) accountSync.scheduleStartup(managed);

  if (cfg.accounts.length === 0) {
    pushLog("[system]", "No accounts yet — open Settings to add tokens", "connecting");
  }

  refreshTray();
  broadcastAccounts();
}

function attachHandlers(slot) {
  const { client } = slot;
  client.on("ready", (user, _displayName) => {
    slot.state = "online";
    if (accountSync) accountSync.onGatewayReady(slot, user);
    // Enforce the configured status account-wide on connect (unless this account
    // is set to "auto", in which case we mirror whatever Discord already has).
    if (!client.statusAuto) {
      syncSavedStatus(slot, client.status);
    }
    unifiedInbox
      .syncAccount(slot, inboxConfig())
      .then(() => broadcastInboxDms(unifiedInbox.snapshot()))
      .catch(() => {});
    scheduleRefresh();
  });
  client.on("log", (msg) => {
    if (isRoutineGatewayLog(msg)) return;
    pushLog(slot.label, msg, slot.state);
  });
  client.on("status", (st) => {
    const next = st === "online" ? "online" : "offline";
    slot.state = next;
    if (accountSync) {
      accountSync.onStateChange(slot, next);
      if (next === "offline" && slot.tokenStatus !== "invalid") {
        accountSync.onConnectionLost(slot);
      }
    }
    if (accountSync && slot.tokenStatus === "valid") {
      slot.health = next === "online" ? "healthy" : "degraded";
    }
    scheduleRefresh();
  });
  client.on("fatal", (reason) => {
    if (accountSync) accountSync.onGatewayFatal(slot, reason);
    slot.state = "offline";
    if (!reason || !/invalid token/i.test(reason)) {
      pushLog(slot.label, `stopped: ${reason}`, "offline");
    }
    scheduleRefresh();
  });
  client.on("userUpdate", (user) => {
    if (accountSync) accountSync.onGatewayUserUpdate(slot, user);
  });
  client.on("settingsUpdate", (settings) => {
    if (accountSync) accountSync.onGatewaySettingsUpdate(slot, settings);
  });
  client.on("channel", (ch) => {
    const ctx = { id: slot.id, label: slot.label, managedRef: managedRef() };
    const result = opsHub.handleChannel(ctx, ch);
    if (result?.ticket && ch.created) {
      pushLog(slot.label, `ticket: ${ch.name || "new"}`, slot.state);
    }
  });
  client.on("message", (d) => {
    const ctx = { id: slot.id, label: slot.label, managedRef: managedRef() };
    const result = opsHub.handleMessage(ctx, d, client.userId);
    if (d.guild_id == null) {
      unifiedInbox.ingestMessage(slot, d, {
        lanes: opsHub.lanes,
        triage: opsHub.triageConfig,
        triageResult: result?.triage,
      });
      broadcastInboxDms(unifiedInbox.snapshot());
    }
    if (result && result.alert) {
      pushLog(slot.label, `[${result.triage.laneLabel}] ${result.triage.summary.slice(0, 60)}`, slot.state);
    }
  });
  client.on("thread", (d) => {
    const ctx = { id: slot.id, label: slot.label, managedRef: managedRef() };
    opsHub.handleThread(ctx, d);
    pushLog(slot.label, `thread: ${d.name || "new"}`, slot.state);
  });
}

function readRawConfig() {
  return configStore.readRaw();
}

function writeRawConfig(raw) {
  return configStore.writeRaw(raw);
}

function stopClients() {
  if (accountSync) accountSync.stop();
  managed.forEach((m) => {
    try {
      m.client.stop();
    } catch {
      /* ignore */
    }
  });
  managed = [];
}

function reloadConfig() {
  pushLog("[system]", "reloading config…", "connecting");
  stopClients();
  setTimeout(startClients, 600);
}

function reconnectAll() {
  pushLog("[system]", "reconnecting all…", "connecting");
  managed.forEach((m, i) => {
    m.state = "connecting";
    m.client.stop();
    setTimeout(() => m.client.start(), 400 + i * 600);
  });
  scheduleRefresh();
}

// ---- tray ---------------------------------------------------------------
function appIconPath() {
  if (process.platform === "win32" && fs.existsSync(ICON_PATH)) return ICON_PATH;
  return fs.existsSync(TRAY_PNG) ? TRAY_PNG : ICON_FALLBACK;
}

/** Windows uses the Start Menu shortcut icon for the taskbar when AUMID is set. */
function ensureWindowsTaskbarShortcut() {
  if (process.platform !== "win32") return;
  app.setAppUserModelId(APP_USER_MODEL_ID);

  const icon = app.isPackaged ? process.execPath : ICON_PATH;
  if (!icon || !fs.existsSync(icon)) return;

  const shortcutPath = path.join(
    app.getPath("appData"),
    "Microsoft",
    "Windows",
    "Start Menu",
    "Programs",
    "QuO.lnk"
  );

  const args = process.argv
    .slice(1)
    .filter((a) => a !== "--relaunch")
    .map((a) => (/\s/.test(a) ? `"${a}"` : a))
    .join(" ");

  const opts = {
    target: process.execPath,
    args,
    cwd: app.isPackaged ? path.dirname(process.execPath) : __dirname,
    appUserModelId: APP_USER_MODEL_ID,
    description: "QuO",
    icon,
    iconIndex: 0,
  };

  const mode = fs.existsSync(shortcutPath) ? "replace" : "create";
  try {
    if (!shell.writeShortcutLink(shortcutPath, mode, opts)) {
      shell.writeShortcutLink(shortcutPath, "create", opts);
    }
  } catch {
    /* ignore */
  }
}

function trayIcon() {
  const src = nativeImage.createFromPath(fs.existsSync(TRAY_PNG) ? TRAY_PNG : ICON_FALLBACK);
  if (src.isEmpty()) return nativeImage.createEmpty();

  const s16 = src.resize({ width: 16, height: 16, quality: "best" });
  const s32 = src.resize({ width: 32, height: 32, quality: "best" });
  const multi = nativeImage.createEmpty();
  multi.addRepresentation({ scaleFactor: 1.0, width: 16, height: 16, buffer: s16.toPNG() });
  multi.addRepresentation({ scaleFactor: 2.0, width: 32, height: 32, buffer: s32.toPNG() });
  return multi;
}

let refreshTimer = null;
function scheduleRefresh() {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    refreshTray();
  }, 200);
}

function refreshTray() {
  if (!tray) return;
  const summary = summaryText();
  tray.setToolTip(`QuO — ${summary}`);
  if (logWindow && !logWindow.isDestroyed()) logWindow.webContents.send("summary", summary);
  broadcastAccounts();

  const accountItems = managed.map((m) => {
    const dot = m.state === "online" ? "🟢" : m.state === "connecting" ? "🟡" : "🔴";
    return {
      label: `${dot} ${m.label}`,
      submenu: [
        { label: m.state, enabled: false },
        { type: "separator" },
        ...VALID_STATUSES.map((s) => ({
          label: STATUS_LABEL[s],
          type: "radio",
          checked: m.client.status === s,
          click: () => applyStatus(m, s),
        })),
        { type: "separator" },
        { label: "Reconnect", click: () => reconnectSlot(m) },
      ],
    };
  });

  const template = [
    { label: "QuO", enabled: false },
    { label: summary, enabled: false },
    { type: "separator" },
    {
      label: "Accounts",
      enabled: accountItems.length > 0,
      submenu: accountItems.length ? accountItems : [{ label: "none", enabled: false }],
    },
    { type: "separator" },
    { label: "Reconnect All", click: reconnectAll },
    { label: managed.length ? "Stop All" : "Start All", click: () => (managed.length ? stopClients() : startClients()) },
    { label: "Reload Config", click: reloadConfig },
    { type: "separator" },
    { label: "Open Dashboard", click: showLogWindow },
    { label: "Open config.json", click: openConfig },
    { type: "separator" },
    { label: "Quit", click: quitApp },
  ];

  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function openConfig() {
  if (fs.existsSync(CONFIG_PATH)) {
    shell.openPath(CONFIG_PATH);
  } else {
    shell.showItemInFolder(path.dirname(CONFIG_PATH));
  }
}

// ---- log window ---------------------------------------------------------
function createLogWindow({ showOnReady = false } = {}) {
  logWindow = new BrowserWindow({
    width: 960,
    height: 720,
    minWidth: 640,
    minHeight: 520,
    show: false,
    frame: false,
    title: "QuO",
    backgroundColor: "#000000",
    icon: appIconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webviewTag: false,
      allowRunningInsecureContent: false,
      experimentalFeatures: false,
      spellcheck: false,
    },
  });

  const iconPath = appIconPath();
  if (iconPath && fs.existsSync(iconPath)) {
    try {
      logWindow.setIcon(iconPath);
    } catch {
      /* ignore */
    }
  }

  logWindow.webContents.on("before-input-event", (event, input) => {
    if (!app.isPackaged && input.type === "keyDown" && input.control && !input.shift && !input.alt && (input.key === "R" || input.key === "r")) {
      event.preventDefault();
      logWindow.webContents.reloadIgnoringCache();
      return;
    }
    if (app.isPackaged) {
      const combo =
        input.key === "F12" ||
        (input.control && input.shift && (input.key === "I" || input.key === "i")) ||
        (input.control && input.shift && (input.key === "J" || input.key === "j"));
      if (combo) event.preventDefault();
    }
  });

  if (fs.existsSync(RENDERER_HTML)) {
    logWindow.loadURL("app://local/index.html");
  } else if (app.isPackaged) {
    dialog.showErrorBox(
      "QuO",
      "The dashboard UI is missing from this installation. Please reinstall the application."
    );
    isQuitting = true;
    app.quit();
    return;
  } else {
    logWindow.loadURL(
      "data:text/html;charset=utf-8," +
        encodeURIComponent(
          "<body style='font-family:sans-serif;background:#000;color:#ededed;padding:24px'>" +
            "<h2>UI not built</h2><p>Run <code>npm run build</code> (or <code>npm run tray</code>) to compile the interface.</p></body>"
        )
    );
  }

  // Hide instead of close so the app keeps running in the tray.
  logWindow.on("close", (e) => {
    if (!isQuitting) {
      e.preventDefault();
      logWindow.hide();
    }
  });

  if (showOnReady) {
    logWindow.once("ready-to-show", () => {
      if (!logWindow.isDestroyed()) {
        logWindow.show();
        logWindow.focus();
      }
    });
  }
}

function hideLogWindow() {
  const win = getLogWindow();
  if (win && !win.isDestroyed()) win.hide();
}

function showLogWindow() {
  if (!logWindow || logWindow.isDestroyed()) createLogWindow({ showOnReady: true });
  logWindow.show();
  logWindow.focus();
  if (accountSync) accountSync.onWindowFocus();
}

function getLogWindow() {
  return logWindow;
}

const isTrustedSender = createSenderGuard(getLogWindow);

accountSync = new AccountSyncService({
  getManaged: () => managed,
  readRawConfig,
  writeRawConfig,
  unifiedInbox,
  checkpointStore,
  pushLog,
  refreshTray,
  scheduleRefresh,
  broadcastInboxDms,
  reconnectSlot,
  notifyInvalidToken,
});

registerIpcHandlers({
  isTrustedSender,
  getLogWindow,
  hideLogWindow,
  logBuffer,
  summaryText,
  accountsSnapshot,
  lanesSnapshot,
  opsHub,
  unifiedInbox,
  closedTicketStore,
  campaignRunner,
  optInStore,
  managed,
  getManaged: () => managed,
  setManaged: (m) => {
    managed = m;
  },
  getNextId: () => nextId,
  setNextId: (n) => {
    nextId = n;
  },
  applyStatus,
  reconnectSlot,
  attachHandlers,
  configStore,
  tokenVault,
  pushLog,
  refreshTray,
  scheduleRefresh,
  broadcastInboxDms,
  broadcastAlerts,
  broadcastTickets,
  broadcastClosedTickets,
  broadcastCampaigns,
  broadcastCheckpoints,
  checkpointStore,
  syncUnifiedInbox,
  archiveActiveTicket,
  managedRef,
  VALID_STATUSES,
  accountSync,
});

// ---- lifecycle ----------------------------------------------------------
function quitApp() {
  isQuitting = true;
  stopClients();
  setTimeout(() => app.quit(), 400);
}

app.on("window-all-closed", (e) => {
  // Keep running in the tray; do not quit when the log window closes.
});

app.whenReady().then(() => {
  ensureWindowsTaskbarShortcut();

  fs.mkdirSync(DATA_DIR, { recursive: true });

  const RENDERER_DIR = path.join(__dirname, "dist", "renderer");

  protocol.handle("app", async (request) => {
    try {
      const { pathname } = new URL(request.url);
      let rel = decodeURIComponent(pathname);
      if (rel === "/" || rel === "") rel = "/index.html";
      const filePath = path.normalize(path.join(RENDERER_DIR, rel));
      if (filePath !== RENDERER_DIR && !filePath.startsWith(RENDERER_DIR + path.sep)) {
        return new Response("Forbidden", { status: 403 });
      }
      const res = await net.fetch(pathToFileURL(filePath).toString());
      const headers = new Headers(res.headers);
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
      return new Response(res.body, { status: res.status, headers });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });

  registerWebContentsSecurity(app, getLogWindow);

  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, _perm, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);

  if (!tokenVault.isEncryptionAvailable()) {
    pushLog("[system]", "OS encryption unavailable — tokens use fallback vault key", "connecting");
  }

  tray = new Tray(trayIcon());
  tray.setToolTip("QuO");
  tray.on("click", showLogWindow);
  tray.on("double-click", showLogWindow);

  createLogWindow({ showOnReady: !IS_TEST_RUN });
  refreshTray();

  initAutoUpdater({
    pushLog,
    getLogWindow,
    onUpdateAvailable: (info) => {
      const { owner, repo } = getGithubPublishConfig();
      const releasesUrl = `https://github.com/${owner}/${repo}/releases/latest`;

      const promptDownload = () => {
        const win = getLogWindow();
        if (!win || win.isDestroyed()) return;
        dialog
          .showMessageBox(win, {
            type: "info",
            title: "QuO — Update available",
            message: `Version ${info.version} is ready`,
            detail: "Download now to install on next quit, or grab the installer from GitHub.",
            buttons: ["Download", "Open GitHub", "Later"],
            defaultId: 0,
            cancelId: 2,
          })
          .then((res) => {
            if (res.response === 0) {
              getAutoUpdater()
                ?.downloadUpdate()
                .catch(() => safeOpenExternal(releasesUrl));
            } else if (res.response === 1) {
              safeOpenExternal(releasesUrl);
            }
          })
          .catch(() => {});
      };

      if (Notification.isSupported()) {
        try {
          const n = new Notification({
            title: "QuO — Update available",
            body: `Version ${info.version} is ready to download.`,
            silent: false,
          });
          n.on("click", () => {
            showLogWindow();
            promptDownload();
          });
          n.show();
        } catch {
          /* ignore */
        }
      }

      promptDownload();
    },
    onUpdateDownloaded: (info) => {
      const win = getLogWindow();
      if (!win || win.isDestroyed()) return;
      dialog
        .showMessageBox(win, {
          type: "info",
          title: "QuO — Update ready",
          message: `Version ${info.version} downloaded`,
          detail: "Quit QuO to install the update.",
          buttons: ["Quit and install", "Later"],
          defaultId: 0,
          cancelId: 1,
        })
        .then((res) => {
          if (res.response === 0) {
            isQuitting = true;
            getAutoUpdater()?.quitAndInstall(false, true);
          }
        })
        .catch(() => {});
    },
  });

  if (IS_TEST_RUN && !IS_E2E_RUN) {
    // A test/smoke boot must NOT open real gateway sessions or linger in the
    // background: it bypasses the single-instance lock, so leaving it running
    // would leak a second set of live sessions and corrupt status aggregation
    // (a stale "online" session wins over the real app's status).
    pushLog("[system]", "test run — skipping gateway connections", "connecting");
    setTimeout(() => app.quit(), 3000);
  } else {
    startClients();
  }
});

app.on("before-quit", () => {
  isQuitting = true;
  stopClients();
});
