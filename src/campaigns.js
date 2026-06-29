"use strict";

const fs = require("fs");
const path = require("path");
const { openDM, sendMessage, fetchUser, sleep } = require("./rest");
const { applyTemplate } = require("./templates");
const { appendLog, getFailedUserIds } = require("./campaign-logs");

const DEFAULT_NEW_DM_MS = 45000;
const DEFAULT_EXISTING_MS = 1200;

class CampaignRunner {
  constructor(dataDir, options = {}) {
    this.dataDir = dataDir;
    this.logDir = path.join(dataDir, "campaigns");
    this.optInStore = options.optInStore || null;
    this.onUpdate = null;
    this.onCritical = null;
    this.onMessageSent = null;
    this.tokenResolver = null;
    this.checkpointStore = null;
    this.defaults = {
      newDmDelayMs: DEFAULT_NEW_DM_MS,
      existingChannelDelayMs: DEFAULT_EXISTING_MS,
    };
    /** @type {Map<string, object>} */
    this.campaigns = new Map();
    this._loadState();
  }

  setDefaults(cfg = {}) {
    if (cfg.newDmDelayMs) this.defaults.newDmDelayMs = Math.max(5000, Number(cfg.newDmDelayMs));
    if (cfg.existingChannelDelayMs) this.defaults.existingChannelDelayMs = Math.max(800, Number(cfg.existingChannelDelayMs));
  }

  setOnUpdate(fn) {
    this.onUpdate = fn;
  }

  setOnCritical(fn) {
    this.onCritical = fn;
  }

  setOnMessageSent(fn) {
    this.onMessageSent = typeof fn === "function" ? fn : null;
  }

  setTokenResolver(fn) {
    this.tokenResolver = typeof fn === "function" ? fn : null;
  }

  setCheckpointStore(store) {
    this.checkpointStore = store || null;
  }

  _resolveToken(c) {
    if (c.token) return c.token;
    if (!this.tokenResolver) return null;
    const token = this.tokenResolver(c.accountId);
    if (token) c.token = token;
    return c.token || null;
  }

  _statePath() {
    return path.join(this.dataDir, "campaigns-state.json");
  }

  _loadState() {
    try {
      const p = this._statePath();
      if (!fs.existsSync(p)) return;
      const raw = JSON.parse(fs.readFileSync(p, "utf8"));
      if (!Array.isArray(raw)) return;
      raw.forEach((c) => {
        if (c && c.id) this.campaigns.set(c.id, c);
      });
    } catch {
      /* ignore */
    }
  }

  _persistState() {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      const list = [...this.campaigns.values()].map((c) => this._serialize(c));
      fs.writeFileSync(this._statePath(), JSON.stringify(list, null, 2) + "\n", "utf8");
    } catch {
      /* ignore */
    }
  }

  _emit() {
    this._persistState();
    if (this.onUpdate) this.onUpdate(this.snapshot());
  }

  _serialize(c) {
    return {
      id: c.id,
      name: c.name,
      accountId: c.accountId,
      accountLabel: c.accountLabel,
      lane: c.lane || "general",
      message: c.message,
      recipients: c.recipients,
      newDmDelayMs: c.newDmDelayMs,
      existingChannelDelayMs: c.existingChannelDelayMs,
      twoPhase: c.twoPhase,
      optInOnly: c.optInOnly,
      status: c.status,
      phase: c.phase || null,
      progress: { ...c.progress },
      channelMap: c.channelMap || {},
      errors: (c.errors || []).slice(-20),
      createdAt: c.createdAt,
      startedAt: c.startedAt,
      finishedAt: c.finishedAt,
    };
  }

  create({
    name,
    accountId,
    accountLabel,
    lane,
    token,
    message,
    recipients,
    newDmDelayMs,
    existingChannelDelayMs,
    twoPhase = true,
    optInOnly = true,
    retryFromCampaignId,
  }) {
    let list = Array.isArray(recipients)
      ? [...new Set(recipients.map((r) => String(r).trim()).filter(Boolean))]
      : [];

    if (retryFromCampaignId) {
      list = getFailedUserIds(this.logDir, retryFromCampaignId);
    }

    const rawCount = list.length;

    if (optInOnly && this.optInStore) {
      list = this.optInStore.filterIds(list);
    }

    if (!token || !String(message || "").trim()) {
      return { error: "Missing account token or message text." };
    }
    if (list.length === 0) {
      if (rawCount > 0 && optInOnly) {
        return {
          error: `All ${rawCount} recipient(s) removed by opt-in filter.`,
          rawCount,
          filteredCount: 0,
        };
      }
      return { error: "Add at least one user ID.", rawCount: 0, filteredCount: 0 };
    }

    const id = `c_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const campaign = {
      id,
      name: name || (retryFromCampaignId ? `Retry ${retryFromCampaignId}` : `Campaign ${new Date().toLocaleString()}`),
      accountId,
      accountLabel: accountLabel || "Account",
      lane: lane || "general",
      token,
      message: String(message || ""),
      recipients: list,
      newDmDelayMs: Math.max(5000, Number(newDmDelayMs) || this.defaults.newDmDelayMs),
      existingChannelDelayMs: Math.max(800, Number(existingChannelDelayMs) || this.defaults.existingChannelDelayMs),
      twoPhase,
      optInOnly,
      status: "queued",
      phase: null,
      progress: { sent: 0, failed: 0, opened: 0, total: list.length },
      channelMap: {},
      errors: [],
      createdAt: Date.now(),
      startedAt: null,
      finishedAt: null,
      retryFromCampaignId: retryFromCampaignId || null,
    };
    this.campaigns.set(id, campaign);
    this._emit();
    return { campaign, rawCount, skippedByOptIn: rawCount - list.length };
  }

  /** Create and immediately start a send job (no opt-in filter). */
  async sendBulk(opts) {
    const result = this.create({ ...opts, optInOnly: false });
    if (result.error) return result;
    await this.start(result.campaign.id);
    return result;
  }

  snapshot() {
    return [...this.campaigns.values()]
      .map((c) => {
        const s = this._serialize(c);
        return {
          id: s.id,
          name: s.name,
          accountId: s.accountId,
          accountLabel: s.accountLabel,
          lane: s.lane,
          message: s.message,
          recipientCount: s.recipients.length,
          newDmDelayMs: s.newDmDelayMs,
          existingChannelDelayMs: s.existingChannelDelayMs,
          twoPhase: s.twoPhase,
          optInOnly: s.optInOnly,
          delayMs: s.existingChannelDelayMs,
          status: s.status,
          phase: s.phase,
          progress: {
            sent: s.progress.sent,
            failed: s.progress.failed,
            total: s.progress.total,
            opened: s.progress.opened || 0,
          },
          errors: s.errors.slice(-5),
          createdAt: s.createdAt,
          startedAt: s.startedAt,
          finishedAt: s.finishedAt,
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  get(id) {
    return this.campaigns.get(id) || null;
  }

  pause(id) {
    const c = this.campaigns.get(id);
    if (c && (c.status === "running" || c.status === "opening")) {
      c.status = "paused";
      this._emit();
    }
  }

  _critical(c, kind, detail) {
    c.status = kind === "captcha" ? "paused_captcha" : "paused_quarantine";
    c.errors.push(`[${kind}] ${detail}`);
    this._emit();
    if (this.onCritical) {
      this.onCritical({ campaignId: c.id, kind, detail, campaignName: c.name });
    }
  }

  _queueCaptchaCheckpoint(c, err, context) {
    if (!this.checkpointStore || !err.captchaChallenge || !err.captchaChallenge.sitekey) return false;

    const { userId, phase, content } = context;
    let method = "POST";
    let path = "/users/@me/channels";
    let body = { recipient_id: String(userId) };
    let operation = "open_dm";
    let operationLabel = `Open DM for recipient ${userId}`;

    if (phase === "send") {
      const channelId = c.channelMap[userId];
      if (!channelId) return false;
      path = `/channels/${channelId}/messages`;
      body = { content: String(content || "") };
      operation = "send_message";
      operationLabel = `Send message to ${userId}`;
    }

    const checkpointId = this.checkpointStore.enqueue({
      accountLabel: c.accountLabel,
      accountId: c.accountId,
      operation,
      operationLabel,
      token: c.token,
      method,
      path,
      body,
      challenge: {
        ...err.captchaChallenge,
        operationLabel: `${c.accountLabel}: ${operationLabel}`,
      },
      meta: { campaignId: c.id, userId, phase },
      onSolved: async (result) => {
        c.progress.failed = Math.max(0, c.progress.failed - 1);
        if (phase === "open") {
          c.channelMap[userId] = result.id;
          c.progress.opened += 1;
          appendLog(this.logDir, c.id, "opened", { userId, channelId: result.id, captcha: true });
        } else {
          c.progress.sent += 1;
          appendLog(this.logDir, c.id, "success", { userId, channelId: c.channelMap[userId], captcha: true });
          this._notifyMessageSent(c, content || c.message, { userId });
        }
        c.lastCheckpointId = null;
        this.resumeAfterCaptcha(c.id);
      },
    });

    c.lastCheckpointId = checkpointId;
    this._critical(c, "captcha", "Solve the checkpoint in QuO to resume sending");
    return true;
  }

  resumeAfterCaptcha(id) {
    const c = this.campaigns.get(id);
    if (!c || c.status !== "paused_captcha") return c;
    if (c.twoPhase) {
      this._runTwoPhase(c);
    } else {
      this._runSinglePhase(c);
    }
    return c;
  }

  async _userMeta(token, userId, cache) {
    if (cache[userId]) return cache[userId];
    try {
      const u = await fetchUser(token, userId);
      const meta = {
        userId,
        username: u.username || userId,
        globalName: u.global_name || u.username || userId,
      };
      cache[userId] = meta;
      return meta;
    } catch {
      const meta = { userId, username: userId, globalName: userId };
      cache[userId] = meta;
      return meta;
    }
  }

  _templateMessage(c, userMeta) {
    return applyTemplate(c.message, {
      userId: userMeta.userId,
      username: userMeta.username,
      globalName: userMeta.globalName,
      displayName: c.accountLabel,
      lane: c.lane,
    });
  }

  _previewContent(text) {
    const one = String(text || "").replace(/\s+/g, " ").trim();
    if (one.length <= 120) return one;
    return `${one.slice(0, 117)}...`;
  }

  _notifyMessageSent(c, content, recipientMeta = {}) {
    if (!this.onMessageSent) return;
    const username = c.accountLabel || "Account";
    const message = this._previewContent(content);
    const time = new Date().toLocaleTimeString();
    this.onMessageSent({
      accountLabel: c.accountLabel,
      username,
      message,
      time,
      recipientId: recipientMeta.userId || null,
    });
  }

  async start(id) {
    const c = this.campaigns.get(id);
    if (!c || c.status === "running" || c.status === "opening") return c;
    const token = this._resolveToken(c);
    if (!token || !c.message || c.recipients.length === 0) {
      c.status = "failed";
      c.errors.push("Missing token, message, or recipients");
      this._emit();
      return c;
    }
    c.startedAt = c.startedAt || Date.now();
    if (c.twoPhase) {
      this._runTwoPhase(c);
    } else {
      this._runSinglePhase(c);
    }
    return c;
  }

  async _runTwoPhase(c) {
    const userCache = {};
    fs.mkdirSync(this.logDir, { recursive: true });

    // Phase 1 — open DM channels slowly
    c.status = "opening";
    c.phase = "opening";
    this._emit();

    for (let i = 0; i < c.recipients.length; i += 1) {
      if (c.status === "paused" || c.status === "paused_captcha" || c.status === "paused_quarantine") return;
      if (c.status === "cancelled") return;

      const userId = c.recipients[i];
      if (c.channelMap[userId]) {
        c.progress.opened += 1;
        continue;
      }

      try {
        const ch = await openDM(c.token, userId);
        c.channelMap[userId] = ch.id;
        c.progress.opened += 1;
        appendLog(this.logDir, c.id, "opened", { userId, channelId: ch.id });
      } catch (err) {
        c.progress.failed += 1;
        const msg = `${userId}: ${err.message}`;
        c.errors.push(msg);
        appendLog(this.logDir, c.id, "failed", { userId, error: err.message, phase: "open" });
        if (err.kind === "captcha") {
          if (this._queueCaptchaCheckpoint(c, err, { userId, phase: "open" })) return;
          this._critical(c, "captcha", err.message);
          return;
        }
        if (err.kind === "quarantine") {
          this._critical(c, "quarantine", err.message);
          return;
        }
      }
      this._emit();
      if (i < c.recipients.length - 1) await sleep(c.newDmDelayMs);
    }

    if (c.status === "paused_captcha" || c.status === "paused_quarantine" || c.status === "cancelled") return;

    // Phase 2 — send messages to opened channels
    c.status = "running";
    c.phase = "sending";
    this._emit();

    for (const userId of c.recipients) {
      if (c.status === "paused" || c.status === "paused_captcha" || c.status === "paused_quarantine") return;
      if (c.status === "cancelled") return;

      const channelId = c.channelMap[userId];
      if (!channelId) continue;

      try {
        const meta = await this._userMeta(c.token, userId, userCache);
        const content = this._templateMessage(c, meta);
        await sendMessage(c.token, channelId, content);
        c.progress.sent += 1;
        appendLog(this.logDir, c.id, "success", { userId, channelId });
        this._notifyMessageSent(c, content, meta);
      } catch (err) {
        c.progress.failed += 1;
        c.errors.push(`${userId}: ${err.message}`);
        appendLog(this.logDir, c.id, "failed", { userId, error: err.message, phase: "send" });
        if (err.kind === "captcha") {
          let sendContent = c.message;
          try {
            const meta = await this._userMeta(c.token, userId, userCache);
            sendContent = this._templateMessage(c, meta);
          } catch {
            /* use campaign message */
          }
          if (this._queueCaptchaCheckpoint(c, err, { userId, phase: "send", content: sendContent })) return;
          this._critical(c, "captcha", err.message);
          return;
        }
        if (err.kind === "quarantine") {
          this._critical(c, "quarantine", err.message);
          return;
        }
      }
      this._emit();
      await sleep(c.existingChannelDelayMs);
    }

    this._finish(c);
  }

  async _runSinglePhase(c) {
    const userCache = {};
    fs.mkdirSync(this.logDir, { recursive: true });
    c.status = "running";
    c.phase = "sending";
    this._emit();

    for (let i = 0; i < c.recipients.length; i += 1) {
      if (c.status === "paused" || c.status === "paused_captcha" || c.status === "paused_quarantine") return;
      if (c.status === "cancelled") return;

      const userId = c.recipients[i];
      const hadChannel = !!c.channelMap[userId];
      let outboundContent = null;
      try {
        let channelId = c.channelMap[userId];
        if (!channelId) {
          const ch = await openDM(c.token, userId);
          channelId = ch.id;
          c.channelMap[userId] = channelId;
          c.progress.opened += 1;
          appendLog(this.logDir, c.id, "opened", { userId, channelId });
        }
        const meta = await this._userMeta(c.token, userId, userCache);
        outboundContent = this._templateMessage(c, meta);
        await sendMessage(c.token, channelId, outboundContent);
        c.progress.sent += 1;
        appendLog(this.logDir, c.id, "success", { userId, channelId });
        this._notifyMessageSent(c, outboundContent, meta);
      } catch (err) {
        c.progress.failed += 1;
        c.errors.push(`${userId}: ${err.message}`);
        appendLog(this.logDir, c.id, "failed", { userId, error: err.message, phase: "send" });
        if (err.kind === "captcha") {
          const phase = c.channelMap[userId] ? "send" : "open";
          if (
            this._queueCaptchaCheckpoint(c, err, {
              userId,
              phase,
              content: phase === "send" ? outboundContent || c.message : undefined,
            })
          ) {
            return;
          }
          this._critical(c, "captcha", err.message);
          return;
        }
        if (err.kind === "quarantine") {
          this._critical(c, "quarantine", err.message);
          return;
        }
      }
      this._emit();
      const delay = hadChannel ? c.existingChannelDelayMs : c.newDmDelayMs;
      if (i < c.recipients.length - 1) await sleep(delay);
    }

    this._finish(c);
  }

  _finish(c) {
    c.phase = "done";
    c.status = c.progress.sent === 0 && c.progress.failed > 0 ? "failed" : "done";
    c.finishedAt = Date.now();
    this._emit();
  }

  cancel(id) {
    const c = this.campaigns.get(id);
    if (!c) return;
    c.status = "cancelled";
    c.finishedAt = Date.now();
    this._emit();
  }

  cancelForAccount(accountId) {
    let cancelled = 0;
    for (const [id, c] of this.campaigns) {
      if (c && c.accountId === accountId && this._isActive(c.status)) {
        this.cancel(id);
        cancelled += 1;
      }
    }
    return cancelled;
  }

  _isActive(status) {
    return status === "running" || status === "opening" || status === "queued";
  }

  clearHistory() {
    let removed = 0;
    for (const [id, c] of this.campaigns) {
      if (!this._isActive(c.status)) {
        this.campaigns.delete(id);
        removed += 1;
      }
    }
    this._persistState();
    if (this.onUpdate) this.onUpdate(this.snapshot());
    return removed;
  }

  retryFailed(sourceCampaignId, overrides = {}) {
    const src = this.campaigns.get(sourceCampaignId);
    if (!src) return { error: "source campaign not found" };
    return this.create({
      name: overrides.name || `Retry · ${src.name}`,
      accountId: overrides.accountId || src.accountId,
      accountLabel: overrides.accountLabel || src.accountLabel,
      lane: overrides.lane || src.lane,
      token: overrides.token || this._resolveToken(src),
      message: overrides.message || src.message,
      recipients: [],
      newDmDelayMs: overrides.newDmDelayMs || src.newDmDelayMs,
      existingChannelDelayMs: overrides.existingChannelDelayMs || src.existingChannelDelayMs,
      twoPhase: overrides.twoPhase ?? src.twoPhase,
      optInOnly: false,
      retryFromCampaignId: sourceCampaignId,
    });
  }
}

module.exports = { CampaignRunner, DEFAULT_NEW_DM_MS, DEFAULT_EXISTING_MS };
