"use strict";

const { fetchMe, probeAccount, avatarUrl, applyCustomStatusToClient } = require("./account-studio");
const { sleep } = require("./rest");

const DEFAULT_SYNC = {
  onWindowFocus: true,
  focusMinIntervalMs: 300000,
  backgroundIntervalHours: 12,
  startupDelayMs: 1500,
  persistProfileCache: true,
  perAccountMinIntervalMs: 120000,
  autoReconnect: true,
  aggressiveRecovery: true,
  offlineReconnectDelayMs: 5000,
  offlineSweepIntervalMs: 60000,
  stuckConnectingMs: 45000,
  stuckOfflineMs: 90000,
  offlineValidationIntervalMs: 180000,
};

const DEFAULT_NOTIFICATIONS = {
  invalidDialog: false,
  invalidNotification: true,
  invalidNotificationSilent: true,
  invalidLogLine: true,
  invalidBanner: true,
};

function normalizeNotificationConfig(raw) {
  const root = raw && raw.accountSync && typeof raw.accountSync === "object" ? raw.accountSync : {};
  const n = root.notifications && typeof root.notifications === "object" ? root.notifications : {};
  return {
    invalidDialog: n.invalidDialog === true,
    invalidNotification: n.invalidNotification !== false,
    invalidNotificationSilent: n.invalidNotificationSilent !== false,
    invalidLogLine: n.invalidLogLine !== false,
    invalidBanner: n.invalidBanner !== false,
  };
}

function normalizeSyncConfig(raw) {
  const c = raw && raw.accountSync && typeof raw.accountSync === "object" ? raw.accountSync : {};
  return {
    onWindowFocus: c.onWindowFocus !== false,
    focusMinIntervalMs: Math.max(60000, Number(c.focusMinIntervalMs) || DEFAULT_SYNC.focusMinIntervalMs),
    backgroundIntervalHours: Math.max(0, Number(c.backgroundIntervalHours) || DEFAULT_SYNC.backgroundIntervalHours),
    startupDelayMs: Math.max(0, Number(c.startupDelayMs) || DEFAULT_SYNC.startupDelayMs),
    persistProfileCache: c.persistProfileCache !== false,
    perAccountMinIntervalMs: Math.max(60000, Number(c.perAccountMinIntervalMs) || DEFAULT_SYNC.perAccountMinIntervalMs),
    autoReconnect: c.autoReconnect !== false,
    aggressiveRecovery: c.aggressiveRecovery !== false,
    offlineReconnectDelayMs: Math.max(3000, Number(c.offlineReconnectDelayMs) || DEFAULT_SYNC.offlineReconnectDelayMs),
    offlineSweepIntervalMs: Math.max(30000, Number(c.offlineSweepIntervalMs) || DEFAULT_SYNC.offlineSweepIntervalMs),
    stuckConnectingMs: Math.max(20000, Number(c.stuckConnectingMs) || DEFAULT_SYNC.stuckConnectingMs),
    stuckOfflineMs: Math.max(30000, Number(c.stuckOfflineMs) || DEFAULT_SYNC.stuckOfflineMs),
    offlineValidationIntervalMs: Math.max(
      60000,
      Number(c.offlineValidationIntervalMs) || DEFAULT_SYNC.offlineValidationIntervalMs
    ),
  };
}

function displayNameFromUser(user) {
  if (!user) return "Account";
  return user.global_name || user.username || "Account";
}

function profileFromUser(user) {
  return {
    userId: user.id ? String(user.id) : null,
    displayName: displayNameFromUser(user),
    username: user.username || "",
    avatar: user.avatar || null,
    avatarUrl: avatarUrl(user),
  };
}

function isAuthFailure(err) {
  if (!err) return false;
  if (err.status === 401) return true;
  const msg = String(err.message || "").toLowerCase();
  return err.status === 403 && /unauthorized|invalid token|401/.test(msg);
}

/**
 * Central account identity + token health sync (gateway events + light REST).
 */
class AccountSyncService {
  constructor(ctx) {
    this.ctx = ctx;
    this.syncConfig = { ...DEFAULT_SYNC };
    this.notificationConfig = { ...DEFAULT_NOTIFICATIONS };
    this.queue = [];
    this.queueRunning = false;
    this.globalPausedUntil = 0;
    this.backgroundTimer = null;
    this.watchdogTimer = null;
    this.lastFocusValidation = 0;
    /** @type {Map<number, ReturnType<typeof setTimeout>>} */
    this.recoveryTimers = new Map();
    /** @type {Map<number, { offlineAt: number, connectingAt: number }>} */
    this.slotTimestamps = new Map();
  }

  configure(raw) {
    this.syncConfig = normalizeSyncConfig(raw);
    this.notificationConfig = normalizeNotificationConfig(raw);
    this._restartBackground();
    this._restartWatchdog();
  }

  getNotificationConfig() {
    return this.notificationConfig;
  }

  _getTimestamps(slot) {
    if (!this.slotTimestamps.has(slot.id)) {
      this.slotTimestamps.set(slot.id, { offlineAt: 0, connectingAt: 0 });
    }
    return this.slotTimestamps.get(slot.id);
  }

  onStateChange(slot, state) {
    if (!slot) return;
    const ts = this._getTimestamps(slot);
    const now = Date.now();
    if (state === "offline") {
      if (!ts.offlineAt) ts.offlineAt = now;
      ts.connectingAt = 0;
    } else if (state === "connecting") {
      if (!ts.connectingAt) ts.connectingAt = now;
    } else if (state === "online") {
      ts.offlineAt = 0;
      ts.connectingAt = 0;
      this._clearRecoveryTimer(slot.id);
    }
  }

  onConnectionLost(slot) {
    if (!slot || slot.tokenStatus === "invalid" || !this.syncConfig.autoReconnect) return;
    this.onStateChange(slot, "offline");
    if (this.recoveryTimers.has(slot.id)) return;
    const delay = this.syncConfig.offlineReconnectDelayMs;
    const timer = setTimeout(() => {
      this.recoveryTimers.delete(slot.id);
      this._attemptRecovery(slot);
    }, delay);
    this.recoveryTimers.set(slot.id, timer);
  }

  _clearRecoveryTimer(slotId) {
    const t = this.recoveryTimers.get(slotId);
    if (t) {
      clearTimeout(t);
      this.recoveryTimers.delete(slotId);
    }
  }

  _attemptRecovery(slot) {
    if (!slot || slot.tokenStatus === "invalid" || slot.state === "online") return;
    this.queueLightValidation(slot, "recovery", { force: true });
    const shouldReconnect =
      this.ctx.reconnectSlot &&
      (slot.client.stopped || this.syncConfig.aggressiveRecovery);
    if (shouldReconnect) {
      this.ctx.reconnectSlot(slot, { silent: true });
    }
  }

  _watchdogSweep() {
    const slots = this.ctx.getManaged();
    const now = Date.now();
    for (const slot of slots) {
      if (slot.tokenStatus === "invalid") continue;
      const ts = this._getTimestamps(slot);

      if (
        slot.state === "connecting" &&
        ts.connectingAt &&
        now - ts.connectingAt > this.syncConfig.stuckConnectingMs
      ) {
        ts.connectingAt = now;
        if (this.ctx.reconnectSlot) this.ctx.reconnectSlot(slot, { silent: true });
      }

      if (slot.state === "offline") {
        if (slot.client.stopped && this.ctx.reconnectSlot) {
          this.ctx.reconnectSlot(slot, { silent: true });
        } else if (ts.offlineAt && now - ts.offlineAt > this.syncConfig.stuckOfflineMs && this.ctx.reconnectSlot) {
          ts.offlineAt = now;
          this.ctx.reconnectSlot(slot, { silent: true });
        }
        const lastSweep = slot.lastRecoverySweep || 0;
        if (now - lastSweep > this.syncConfig.offlineValidationIntervalMs) {
          slot.lastRecoverySweep = now;
          this.queueLightValidation(slot, "recovery", { force: true });
        }
      }
    }
  }

  _restartWatchdog() {
    if (this.watchdogTimer) clearInterval(this.watchdogTimer);
    this.watchdogTimer = null;
    if (!this.syncConfig.autoReconnect) return;
    const ms = this.syncConfig.offlineSweepIntervalMs;
    this.watchdogTimer = setInterval(() => this._watchdogSweep(), ms);
  }

  applyCachedProfileToSlot(slot, acct) {
    if (!slot || !acct) return;
    if (acct.displayName) {
      slot.label = acct.displayName;
      slot.client.displayName = acct.displayName;
    }
    if (acct.username) slot.username = acct.username;
    if (acct.userId) slot.client.userId = acct.userId;
    if (acct.avatar && acct.userId) {
      slot.avatar = acct.avatar;
      slot.avatarUrl = avatarUrl({ id: acct.userId, avatar: acct.avatar, discriminator: "0" });
    }
    slot.lastValidatedAt = acct.lastValidatedAt || 0;
    if (acct.tokenStatus === "invalid") {
      slot.tokenStatus = "invalid";
      slot.health = "invalid";
    } else if (acct.tokenStatus === "valid") {
      slot.tokenStatus = "valid";
      slot.health = "unknown";
    } else {
      slot.tokenStatus = "unknown";
      slot.health = "unknown";
    }
  }

  applyProfileToSlot(slot, profile, opts = {}) {
    const { persist = true, propagateLabels = true, tokenStatus = null } = opts;
    if (!slot || !profile) return;

    if (profile.displayName) {
      slot.label = profile.displayName;
      slot.client.displayName = profile.displayName;
    }
    if (profile.userId) slot.client.userId = profile.userId;
    if (profile.username) slot.username = profile.username;
    if (profile.avatar !== undefined) slot.avatar = profile.avatar;
    if (profile.avatarUrl !== undefined) slot.avatarUrl = profile.avatarUrl;

    slot.lastValidatedAt = Date.now();

    if (tokenStatus === "valid") {
      slot.tokenStatus = "valid";
      slot.invalidReason = null;
      slot.health = slot.state === "online" ? "healthy" : "degraded";
    } else if (tokenStatus === "invalid") {
      slot.tokenStatus = "invalid";
      slot.health = "invalid";
    } else {
      slot.health =
        slot.state === "online"
          ? "healthy"
          : slot.state === "connecting"
            ? "unknown"
            : "degraded";
    }

    if (persist && this.syncConfig.persistProfileCache && slot.configId) {
      this._persistProfileCache(slot);
    }

    if (propagateLabels && profile.displayName) {
      const updated = this.ctx.unifiedInbox.propagateAccountLabel(slot.id, profile.displayName);
      if (updated > 0) {
        this.ctx.broadcastInboxDms(this.ctx.unifiedInbox.snapshot());
      }
    }

    this.ctx.refreshTray();
    this.ctx.scheduleRefresh();
  }

  _persistProfileCache(slot) {
    const raw = this.ctx.readRawConfig();
    const acct = raw.accounts.find((a) => a && a.id === slot.configId);
    if (!acct) return;
    acct.displayName = slot.label;
    if (slot.username) acct.username = slot.username;
    if (slot.client.userId) acct.userId = slot.client.userId;
    if (slot.avatar) acct.avatar = slot.avatar;
    acct.lastValidatedAt = slot.lastValidatedAt || Date.now();
    if (slot.tokenStatus) acct.tokenStatus = slot.tokenStatus;
    this.ctx.writeRawConfig(raw);
  }

  markTokenInvalid(slot, reason) {
    if (!slot) return;
    const wasInvalid = slot.tokenStatus === "invalid";
    slot.tokenStatus = "invalid";
    slot.health = "invalid";
    slot.invalidReason = reason || "invalid token";
    slot.state = "offline";
    this._clearRecoveryTimer(slot.id);
    try {
      slot.client.stop();
    } catch {
      /* ignore */
    }

    if (slot.configId && this.syncConfig.persistProfileCache) {
      const raw = this.ctx.readRawConfig();
      const acct = raw.accounts.find((a) => a && a.id === slot.configId);
      if (acct) {
        acct.tokenStatus = "invalid";
        acct.lastValidatedAt = Date.now();
        this.ctx.writeRawConfig(raw);
      }
    }

    this.ctx.refreshTray();
    this.ctx.scheduleRefresh();

    if (!wasInvalid && this.ctx.notifyInvalidToken) {
      this.ctx.notifyInvalidToken(slot, reason || "invalid token");
    }
  }

  clearInvalidStatus(slot) {
    if (!slot) return;
    slot.tokenStatus = "unknown";
    slot.health = "unknown";
    slot.invalidReason = null;
    if (slot.configId && this.syncConfig.persistProfileCache) {
      const raw = this.ctx.readRawConfig();
      const acct = raw.accounts.find((a) => a && a.id === slot.configId);
      if (acct) {
        acct.tokenStatus = "unknown";
        this.ctx.writeRawConfig(raw);
      }
    }
  }

  onGatewayReady(slot, user) {
    if (!user) return;
    this._clearRecoveryTimer(slot.id);
    this.onStateChange(slot, "online");
    this.applyProfileToSlot(slot, profileFromUser(user), { tokenStatus: "valid" });
  }

  onGatewayUserUpdate(slot, user) {
    if (!user || !slot.client.userId || String(user.id) !== String(slot.client.userId)) return;
    const tokenStatus = slot.tokenStatus === "invalid" ? "invalid" : "valid";
    this.applyProfileToSlot(slot, profileFromUser(user), { tokenStatus });
  }

  onGatewaySettingsUpdate(slot, settings) {
    if (!slot || !settings) return;
    if (settings.custom) {
      slot.client.customStatus = settings.custom.text || "";
      slot.client.emoji = settings.custom.emoji || null;
    } else {
      slot.client.customStatus = "";
      slot.client.emoji = null;
    }
    const VALID = ["online", "idle", "dnd", "invisible"];
    if (settings.status && slot.client.statusAuto && VALID.includes(settings.status)) {
      slot.client.status = settings.status;
    }
    if (typeof slot.client.updatePresence === "function") {
      slot.client.updatePresence();
    }
    this.ctx.scheduleRefresh();
  }

  onGatewayFatal(slot, reason) {
    if (reason && /invalid token/i.test(reason)) {
      this.markTokenInvalid(slot, "invalid token (gateway)");
    }
  }

  _hasOpenCheckpoint(slot) {
    const list = this.ctx.checkpointStore?.snapshot() || [];
    return list.some((cp) => cp.accountId === slot.id);
  }

  queueLightValidation(slot, reason = "scheduled", opts = {}) {
    if (!slot || slot.tokenStatus === "invalid") return;
    if (this._hasOpenCheckpoint(slot)) return;

    const force = Boolean(opts.force);
    const now = Date.now();
    if (
      !force &&
      slot.lastRestValidated &&
      now - slot.lastRestValidated < this.syncConfig.perAccountMinIntervalMs
    ) {
      return;
    }

    if (!this.queue.some((q) => q.slot.id === slot.id)) {
      this.queue.push({ slot, reason });
    }
    this._drainQueue();
  }

  async _drainQueue() {
    if (this.queueRunning) return;
    this.queueRunning = true;
    while (this.queue.length) {
      if (Date.now() < this.globalPausedUntil) {
        await sleep(this.globalPausedUntil - Date.now() + 100);
      }
      const item = this.queue.shift();
      if (!item) break;
      await this._runLightValidation(item.slot, item.reason);
      await sleep(500);
    }
    this.queueRunning = false;
  }

  async _runLightValidation(slot, reason) {
    const token = slot.client?.token;
    if (!token) return;

    try {
      const user = await fetchMe(token);
      slot.lastRestValidated = Date.now();
      this.applyProfileToSlot(slot, profileFromUser(user), { tokenStatus: "valid" });
      if (reason === "manual") {
        this.ctx.pushLog(slot.label, "token validated", slot.state);
      }
    } catch (err) {
      if (isAuthFailure(err)) {
        this.markTokenInvalid(slot, "token rejected by Discord");
      } else if (err.status === 429) {
        const retry = (err.data && err.data.retry_after ? err.data.retry_after : 60) * 1000;
        this.globalPausedUntil = Date.now() + retry + 200;
        this.queue.unshift({ slot, reason });
      } else {
        slot.health = slot.state === "online" ? "healthy" : "degraded";
        this.ctx.scheduleRefresh();
      }
    }
  }

  scheduleStartup(slots) {
    if (!Array.isArray(slots)) return;
    slots.forEach((slot, i) => {
      const delay = this.syncConfig.startupDelayMs + i * 2500;
      setTimeout(() => this.queueLightValidation(slot, "startup"), delay);
    });
  }

  onWindowFocus() {
    if (!this.syncConfig.onWindowFocus) return;
    const now = Date.now();
    if (now - this.lastFocusValidation < this.syncConfig.focusMinIntervalMs) return;
    this.lastFocusValidation = now;
    const slots = this.ctx.getManaged();
    slots.forEach((slot, i) => {
      setTimeout(() => this.queueLightValidation(slot, "window-focus"), i * 1500);
    });
  }

  _restartBackground() {
    if (this.backgroundTimer) clearInterval(this.backgroundTimer);
    this.backgroundTimer = null;
    const hours = this.syncConfig.backgroundIntervalHours;
    if (!hours || hours <= 0) return;
    const ms = hours * 60 * 60 * 1000;
    this.backgroundTimer = setInterval(() => {
      const slots = this.ctx.getManaged();
      slots.forEach((slot, i) => {
        setTimeout(() => this.queueLightValidation(slot, "background"), i * 3000);
      });
    }, ms);
  }

  stop() {
    if (this.backgroundTimer) clearInterval(this.backgroundTimer);
    this.backgroundTimer = null;
    if (this.watchdogTimer) clearInterval(this.watchdogTimer);
    this.watchdogTimer = null;
    for (const t of this.recoveryTimers.values()) clearTimeout(t);
    this.recoveryTimers.clear();
    this.queue = [];
    this.queueRunning = false;
  }

  async validateAll(opts = {}) {
    const deep = Boolean(opts.deep);
    const slots = this.ctx.getManaged();
    const results = [];

    for (const slot of slots) {
      if (deep) {
        try {
          const profile = await probeAccount(slot.client.token);
          this.applyProfileToSlot(
            slot,
            {
              userId: profile.userId,
              displayName: profile.globalName || profile.username,
              username: profile.username,
              avatarUrl: profile.avatarUrl,
            },
            { tokenStatus: "valid" }
          );
          slot.client.customStatus = profile.customStatus || "";
          applyCustomStatusToClient(slot.client, profile.customStatus, profile.customEmoji);
          results.push({ id: slot.id, ok: true });
        } catch (err) {
          if (isAuthFailure(err)) {
            this.markTokenInvalid(slot, "invalid token");
            results.push({ id: slot.id, ok: false, error: "invalid" });
          } else {
            results.push({ id: slot.id, ok: false, error: err.message || "failed" });
          }
        }
      } else {
        await this._runLightValidation(slot, "manual");
        results.push({ id: slot.id, ok: slot.tokenStatus !== "invalid" });
      }
      await sleep(600);
    }

    return results;
  }
}

module.exports = {
  AccountSyncService,
  normalizeSyncConfig,
  normalizeNotificationConfig,
  profileFromUser,
  displayNameFromUser,
  DEFAULT_NOTIFICATIONS,
};
