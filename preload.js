// src/preload/status.ts
var import_electron = require("electron");
var VALID_STATUSES = ["online", "idle", "dnd", "invisible"];
import_electron.contextBridge.exposeInMainWorld("statusAPI", {
  onLog: (callback) => {
    const handler = (_e, entry) => callback(entry);
    import_electron.ipcRenderer.on("log", handler);
    return () => import_electron.ipcRenderer.removeListener("log", handler);
  },
  onInit: (callback) => {
    const handler = (_e, entries) => callback(entries);
    import_electron.ipcRenderer.on("init", handler);
    return () => import_electron.ipcRenderer.removeListener("init", handler);
  },
  onSummary: (callback) => {
    const handler = (_e, summary) => callback(summary);
    import_electron.ipcRenderer.on("summary", handler);
    return () => import_electron.ipcRenderer.removeListener("summary", handler);
  },
  onAccounts: (callback) => {
    const handler = (_e, list) => callback(list);
    import_electron.ipcRenderer.on("accounts", handler);
    return () => import_electron.ipcRenderer.removeListener("accounts", handler);
  },
  onLanes: (callback) => {
    const handler = (_e, lanes) => callback(lanes);
    import_electron.ipcRenderer.on("lanes", handler);
    return () => import_electron.ipcRenderer.removeListener("lanes", handler);
  },
  onAlerts: (callback) => {
    const handler = (_e, data) => callback(data);
    import_electron.ipcRenderer.on("alerts", handler);
    return () => import_electron.ipcRenderer.removeListener("alerts", handler);
  },
  onInboxDms: (callback) => {
    const handler = (_e, data) => callback(data);
    import_electron.ipcRenderer.on("inbox-dms", handler);
    return () => import_electron.ipcRenderer.removeListener("inbox-dms", handler);
  },
  onTickets: (callback) => {
    const handler = (_e, list) => callback(list);
    import_electron.ipcRenderer.on("tickets", handler);
    return () => import_electron.ipcRenderer.removeListener("tickets", handler);
  },
  onClosedTickets: (callback) => {
    const handler = (_e, list) => callback(list);
    import_electron.ipcRenderer.on("closed-tickets", handler);
    return () => import_electron.ipcRenderer.removeListener("closed-tickets", handler);
  },
  onCampaigns: (callback) => {
    const handler = (_e, list) => callback(list);
    import_electron.ipcRenderer.on("campaigns", handler);
    return () => import_electron.ipcRenderer.removeListener("campaigns", handler);
  },
  onOptIn: (callback) => {
    const handler = (_e, data) => callback(data);
    import_electron.ipcRenderer.on("opt-in", handler);
    return () => import_electron.ipcRenderer.removeListener("opt-in", handler);
  },
  setStatus: (id, status) => {
    if (!Number.isInteger(id) || !VALID_STATUSES.includes(status)) {
      return Promise.resolve({ ok: false });
    }
    return import_electron.ipcRenderer.invoke("set-status", { id, status });
  },
  setAllStatus: (status) => {
    if (!VALID_STATUSES.includes(status)) {
      return Promise.resolve({ ok: false });
    }
    return import_electron.ipcRenderer.invoke("set-all-status", { status });
  },
  reconnectAccount: (id) => {
    if (!Number.isInteger(id)) return Promise.resolve({ ok: false });
    return import_electron.ipcRenderer.invoke("reconnect-account", { id });
  },
  addAccounts: (tokens, status, lane) => {
    if (!Array.isArray(tokens)) return Promise.resolve({ ok: false, added: 0 });
    const clean = tokens.map((t) => String(t || "").trim()).filter(Boolean);
    const st = VALID_STATUSES.includes(status) ? status : "online";
    return import_electron.ipcRenderer.invoke("add-accounts", { tokens: clean, status: st, lane: lane || "general" });
  },
  removeAccount: (id) => {
    if (!Number.isInteger(id)) return Promise.resolve({ ok: false });
    return import_electron.ipcRenderer.invoke("remove-account", { id });
  },
  setAccountLane: (id, lane) => {
    if (!Number.isInteger(id) || typeof lane !== "string") return Promise.resolve({ ok: false });
    return import_electron.ipcRenderer.invoke("set-account-lane", { id, lane });
  },
  markAlertRead: (id) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return import_electron.ipcRenderer.invoke("mark-alert-read", { id: id.trim() });
  },
  markAllAlertsRead: () => import_electron.ipcRenderer.invoke("mark-all-alerts-read"),
  clearAlerts: () => import_electron.ipcRenderer.invoke("clear-alerts"),
  syncInbox: () => import_electron.ipcRenderer.invoke("sync-inbox"),
  markInboxRead: (id) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return import_electron.ipcRenderer.invoke("mark-inbox-read", { id: id.trim() });
  },
  markAllInboxRead: (accountId) => import_electron.ipcRenderer.invoke("mark-all-inbox-read", accountId != null ? { accountId } : {}),
  assignTicket: (id) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return import_electron.ipcRenderer.invoke("assign-ticket", { id: id.trim() });
  },
  resolveTicket: (id) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return import_electron.ipcRenderer.invoke("resolve-ticket", { id: id.trim() });
  },
  getTicketToolConfig: () => import_electron.ipcRenderer.invoke("get-ticket-tool-config"),
  closeTicketTool: (id) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return import_electron.ipcRenderer.invoke("close-ticket-tool", { id: id.trim() });
  },
  deleteTicketTool: (id) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return import_electron.ipcRenderer.invoke("delete-ticket-tool", { id: id.trim() });
  },
  clearClosedTickets: () => import_electron.ipcRenderer.invoke("clear-closed-tickets"),
  createCampaign: (payload) => import_electron.ipcRenderer.invoke("create-campaign", payload || {}),
  sendMessages: (payload) => import_electron.ipcRenderer.invoke("send-messages", payload || {}),
  joinAccountsInvite: (payload) => import_electron.ipcRenderer.invoke("join-accounts-invite", payload || {}),
  previewMessageLink: (payload) => import_electron.ipcRenderer.invoke("preview-message-link", payload || {}),
  listReactionChannels: (payload) => import_electron.ipcRenderer.invoke("list-reaction-channels", payload || {}),
  reactToMessage: (payload) => import_electron.ipcRenderer.invoke("react-to-message", payload || {}),
  startCampaign: (id) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return import_electron.ipcRenderer.invoke("start-campaign", { id: id.trim() });
  },
  pauseCampaign: (id) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return import_electron.ipcRenderer.invoke("pause-campaign", { id: id.trim() });
  },
  cancelCampaign: (id) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return import_electron.ipcRenderer.invoke("cancel-campaign", { id: id.trim() });
  },
  clearCampaignHistory: () => import_electron.ipcRenderer.invoke("clear-campaign-history"),
  validateAllAccounts: (deep = false) => import_electron.ipcRenderer.invoke("validate-all-accounts", { deep }),
  retryCampaignFailed: (id, message) => import_electron.ipcRenderer.invoke("retry-campaign-failed", { id, message }),
  resolveGuildMembers: (payload) => import_electron.ipcRenderer.invoke("resolve-guild-members", payload || {}),
  probeAccountStudio: (payload) => import_electron.ipcRenderer.invoke("probe-account-studio", payload || {}),
  updateAccountStudioProfile: (payload) => import_electron.ipcRenderer.invoke("update-account-studio-profile", payload || {}),
  updateAccountStudioStatus: (payload) => import_electron.ipcRenderer.invoke("update-account-studio-status", payload || {}),
  updateAccountStudioCustomStatus: (payload) => import_electron.ipcRenderer.invoke("update-account-studio-custom-status", payload || {}),
  updateAccountStudioAvatar: (payload) => import_electron.ipcRenderer.invoke("update-account-studio-avatar", payload || {}),
  updateAccountStudioHypesquad: (payload) => import_electron.ipcRenderer.invoke("update-account-studio-hypesquad", payload || {}),
  updateAccountStudioAbout: (payload) => import_electron.ipcRenderer.invoke("update-account-studio-about", payload || {}),
  updateAccountStudioClan: (payload) => import_electron.ipcRenderer.invoke("update-account-studio-clan", payload || {}),
  joinAccountStudioInvite: (payload) => import_electron.ipcRenderer.invoke("join-account-studio-invite", payload || {}),
  leaveAccountStudioGuild: (payload) => import_electron.ipcRenderer.invoke("leave-account-studio-guild", payload || {}),
  getAppInfo: () => import_electron.ipcRenderer.invoke("get-app-info"),
  getCheckpoints: () => import_electron.ipcRenderer.invoke("get-checkpoints"),
  solveCheckpoint: (id) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false });
    return import_electron.ipcRenderer.invoke("solve-checkpoint", { id: id.trim() });
  },
  dismissCheckpoint: (id) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false });
    return import_electron.ipcRenderer.invoke("dismiss-checkpoint", { id: id.trim() });
  },
  onCheckpoints: (callback) => {
    const handler = (_e, list) => callback(list);
    import_electron.ipcRenderer.on("checkpoints", handler);
    return () => import_electron.ipcRenderer.removeListener("checkpoints", handler);
  },
  onAccountInvalid: (callback) => {
    const handler = (_e, payload) => callback(payload);
    import_electron.ipcRenderer.on("account-invalid", handler);
    return () => import_electron.ipcRenderer.removeListener("account-invalid", handler);
  },
  getOptInStats: () => import_electron.ipcRenderer.invoke("get-opt-in-stats"),
  winMinimize: () => import_electron.ipcRenderer.send("win-minimize"),
  winMaximizeToggle: () => import_electron.ipcRenderer.send("win-maximize"),
  winClose: () => import_electron.ipcRenderer.send("win-close"),
  ready: () => import_electron.ipcRenderer.send("logs-ready")
});
