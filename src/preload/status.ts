import { contextBridge, ipcRenderer } from "electron";

const VALID_STATUSES = ["online", "idle", "dnd", "invisible"] as const;

contextBridge.exposeInMainWorld("statusAPI", {
  onLog: (callback: (entry: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, entry: unknown) => callback(entry);
    ipcRenderer.on("log", handler);
    return () => ipcRenderer.removeListener("log", handler);
  },
  onInit: (callback: (entries: unknown[]) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, entries: unknown[]) => callback(entries);
    ipcRenderer.on("init", handler);
    return () => ipcRenderer.removeListener("init", handler);
  },
  onSummary: (callback: (summary: string) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, summary: string) => callback(summary);
    ipcRenderer.on("summary", handler);
    return () => ipcRenderer.removeListener("summary", handler);
  },
  onAccounts: (callback: (list: unknown[]) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, list: unknown[]) => callback(list);
    ipcRenderer.on("accounts", handler);
    return () => ipcRenderer.removeListener("accounts", handler);
  },
  onLanes: (callback: (lanes: unknown[]) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, lanes: unknown[]) => callback(lanes);
    ipcRenderer.on("lanes", handler);
    return () => ipcRenderer.removeListener("lanes", handler);
  },
  onAlerts: (callback: (data: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
    ipcRenderer.on("alerts", handler);
    return () => ipcRenderer.removeListener("alerts", handler);
  },
  onInboxDms: (callback: (data: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
    ipcRenderer.on("inbox-dms", handler);
    return () => ipcRenderer.removeListener("inbox-dms", handler);
  },
  onTickets: (callback: (list: unknown[]) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, list: unknown[]) => callback(list);
    ipcRenderer.on("tickets", handler);
    return () => ipcRenderer.removeListener("tickets", handler);
  },
  onClosedTickets: (callback: (list: unknown[]) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, list: unknown[]) => callback(list);
    ipcRenderer.on("closed-tickets", handler);
    return () => ipcRenderer.removeListener("closed-tickets", handler);
  },
  onCampaigns: (callback: (list: unknown[]) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, list: unknown[]) => callback(list);
    ipcRenderer.on("campaigns", handler);
    return () => ipcRenderer.removeListener("campaigns", handler);
  },
  onOptIn: (callback: (data: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
    ipcRenderer.on("opt-in", handler);
    return () => ipcRenderer.removeListener("opt-in", handler);
  },
  setStatus: (id: number, status: string) => {
    if (!Number.isInteger(id) || !VALID_STATUSES.includes(status as (typeof VALID_STATUSES)[number])) {
      return Promise.resolve({ ok: false });
    }
    return ipcRenderer.invoke("set-status", { id, status });
  },
  setAllStatus: (status: string) => {
    if (!VALID_STATUSES.includes(status as (typeof VALID_STATUSES)[number])) {
      return Promise.resolve({ ok: false });
    }
    return ipcRenderer.invoke("set-all-status", { status });
  },
  reconnectAccount: (id: number) => {
    if (!Number.isInteger(id)) return Promise.resolve({ ok: false });
    return ipcRenderer.invoke("reconnect-account", { id });
  },
  addAccounts: (tokens: string[], status: string, lane?: string) => {
    if (!Array.isArray(tokens)) return Promise.resolve({ ok: false, added: 0 });
    const clean = tokens.map((t) => String(t || "").trim()).filter(Boolean);
    const st = VALID_STATUSES.includes(status as (typeof VALID_STATUSES)[number]) ? status : "online";
    return ipcRenderer.invoke("add-accounts", { tokens: clean, status: st, lane: lane || "general" });
  },
  removeAccount: (id: number) => {
    if (!Number.isInteger(id)) return Promise.resolve({ ok: false });
    return ipcRenderer.invoke("remove-account", { id });
  },
  setAccountLane: (id: number, lane: string) => {
    if (!Number.isInteger(id) || typeof lane !== "string") return Promise.resolve({ ok: false });
    return ipcRenderer.invoke("set-account-lane", { id, lane });
  },
  markAlertRead: (id: string) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return ipcRenderer.invoke("mark-alert-read", { id: id.trim() });
  },
  markAllAlertsRead: () => ipcRenderer.invoke("mark-all-alerts-read"),
  clearAlerts: () => ipcRenderer.invoke("clear-alerts"),
  syncInbox: () => ipcRenderer.invoke("sync-inbox"),
  markInboxRead: (id: string) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return ipcRenderer.invoke("mark-inbox-read", { id: id.trim() });
  },
  markAllInboxRead: (accountId?: number) =>
    ipcRenderer.invoke("mark-all-inbox-read", accountId != null ? { accountId } : {}),
  assignTicket: (id: string) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return ipcRenderer.invoke("assign-ticket", { id: id.trim() });
  },
  resolveTicket: (id: string) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return ipcRenderer.invoke("resolve-ticket", { id: id.trim() });
  },
  getTicketToolConfig: () => ipcRenderer.invoke("get-ticket-tool-config"),
  closeTicketTool: (id: string) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return ipcRenderer.invoke("close-ticket-tool", { id: id.trim() });
  },
  deleteTicketTool: (id: string) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return ipcRenderer.invoke("delete-ticket-tool", { id: id.trim() });
  },
  clearClosedTickets: () => ipcRenderer.invoke("clear-closed-tickets"),
  createCampaign: (payload: unknown) => ipcRenderer.invoke("create-campaign", payload || {}),
  sendMessages: (payload: unknown) => ipcRenderer.invoke("send-messages", payload || {}),
  joinAccountsInvite: (payload: unknown) => ipcRenderer.invoke("join-accounts-invite", payload || {}),
  previewMessageLink: (payload: unknown) => ipcRenderer.invoke("preview-message-link", payload || {}),
  listReactionChannels: (payload: unknown) =>
    ipcRenderer.invoke("list-reaction-channels", payload || {}),
  reactToMessage: (payload: unknown) => ipcRenderer.invoke("react-to-message", payload || {}),
  startCampaign: (id: string) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return ipcRenderer.invoke("start-campaign", { id: id.trim() });
  },
  pauseCampaign: (id: string) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return ipcRenderer.invoke("pause-campaign", { id: id.trim() });
  },
  cancelCampaign: (id: string) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false, success: false });
    return ipcRenderer.invoke("cancel-campaign", { id: id.trim() });
  },
  clearCampaignHistory: () => ipcRenderer.invoke("clear-campaign-history"),
  validateAllAccounts: (deep = false) => ipcRenderer.invoke("validate-all-accounts", { deep }),
  retryCampaignFailed: (id: string, message: string) =>
    ipcRenderer.invoke("retry-campaign-failed", { id, message }),
  resolveGuildMembers: (payload: unknown) => ipcRenderer.invoke("resolve-guild-members", payload || {}),
  probeAccountStudio: (payload: unknown) => ipcRenderer.invoke("probe-account-studio", payload || {}),
  updateAccountStudioProfile: (payload: unknown) =>
    ipcRenderer.invoke("update-account-studio-profile", payload || {}),
  updateAccountStudioStatus: (payload: unknown) =>
    ipcRenderer.invoke("update-account-studio-status", payload || {}),
  updateAccountStudioCustomStatus: (payload: unknown) =>
    ipcRenderer.invoke("update-account-studio-custom-status", payload || {}),
  updateAccountStudioAvatar: (payload: unknown) =>
    ipcRenderer.invoke("update-account-studio-avatar", payload || {}),
  updateAccountStudioHypesquad: (payload: unknown) =>
    ipcRenderer.invoke("update-account-studio-hypesquad", payload || {}),
  updateAccountStudioAbout: (payload: unknown) =>
    ipcRenderer.invoke("update-account-studio-about", payload || {}),
  updateAccountStudioClan: (payload: unknown) =>
    ipcRenderer.invoke("update-account-studio-clan", payload || {}),
  joinAccountStudioInvite: (payload: unknown) =>
    ipcRenderer.invoke("join-account-studio-invite", payload || {}),
  leaveAccountStudioGuild: (payload: unknown) =>
    ipcRenderer.invoke("leave-account-studio-guild", payload || {}),
  getAppInfo: () => ipcRenderer.invoke("get-app-info"),
  getCheckpoints: () => ipcRenderer.invoke("get-checkpoints"),
  solveCheckpoint: (id: string) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false });
    return ipcRenderer.invoke("solve-checkpoint", { id: id.trim() });
  },
  dismissCheckpoint: (id: string) => {
    if (typeof id !== "string" || !id.trim()) return Promise.resolve({ ok: false });
    return ipcRenderer.invoke("dismiss-checkpoint", { id: id.trim() });
  },
  onCheckpoints: (callback: (list: unknown[]) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, list: unknown[]) => callback(list);
    ipcRenderer.on("checkpoints", handler);
    return () => ipcRenderer.removeListener("checkpoints", handler);
  },
  onAccountInvalid: (callback: (payload: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
    ipcRenderer.on("account-invalid", handler);
    return () => ipcRenderer.removeListener("account-invalid", handler);
  },
  getOptInStats: () => ipcRenderer.invoke("get-opt-in-stats"),
  winMinimize: () => ipcRenderer.send("win-minimize"),
  winMaximizeToggle: () => ipcRenderer.send("win-maximize"),
  winClose: () => ipcRenderer.send("win-close"),
  ready: () => ipcRenderer.send("logs-ready"),
});
