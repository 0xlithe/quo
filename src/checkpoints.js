"use strict";

const { discordRequest, formatCaptchaRejectReason } = require("./rest");

/**
 * Pending CAPTCHA checkpoints — queue + retry after human solve.
 */
class CheckpointStore {
  constructor() {
    /** @type {Map<string, object>} */
    this.items = new Map();
    this.onUpdate = null;
    this._seq = 0;
  }

  setOnUpdate(fn) {
    this.onUpdate = typeof fn === "function" ? fn : null;
  }

  _emit() {
    if (this.onUpdate) this.onUpdate(this.snapshot());
  }

  _public(cp) {
    return {
      id: cp.id,
      accountLabel: cp.accountLabel,
      accountId: cp.accountId,
      operation: cp.operation,
      operationLabel: cp.operationLabel,
      createdAt: cp.createdAt,
      challenge: {
        sitekey: cp.challenge?.sitekey || null,
        invisible: Boolean(cp.challenge?.invisible),
        service: cp.challenge?.service || "hcaptcha",
      },
      meta: cp.meta || {},
    };
  }

  snapshot() {
    return [...this.items.values()]
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((cp) => this._public(cp));
  }

  get(id) {
    const cp = this.items.get(id);
    return cp ? this._public(cp) : null;
  }

  getInternal(id) {
    return this.items.get(id) || null;
  }

  enqueue(entry) {
    const id = `cp-${Date.now()}-${this._seq++}`;
    const cp = {
      id,
      accountLabel: entry.accountLabel || "Account",
      accountId: entry.accountId ?? null,
      operation: entry.operation || "request",
      operationLabel: entry.operationLabel || "Complete verification",
      token: entry.token,
      method: entry.method,
      path: entry.path,
      body: entry.body,
      challenge: entry.challenge,
      meta: entry.meta || {},
      onSolved: entry.onSolved || null,
      customRetry: entry.customRetry || null,
      createdAt: Date.now(),
    };
    this.items.set(id, cp);
    this._emit();
    return id;
  }

  remove(id) {
    if (!this.items.has(id)) return false;
    this.items.delete(id);
    this._emit();
    return true;
  }

  removeForAccount(accountId) {
    let removed = 0;
    for (const [id, cp] of this.items) {
      if (cp && cp.accountId === accountId) {
        this.items.delete(id);
        removed += 1;
      }
    }
    if (removed > 0) this._emit();
    return removed;
  }

  /**
   * Retry the blocked request with a fresh hCaptcha token.
   * On captcha rejection, refresh stored challenge fields (rqdata/rqtoken) for another solve.
   */
  async solve(id, captchaKey, captchaOpts = {}) {
    const cp = this.items.get(id);
    if (!cp) throw new Error("checkpoint not found");
    if (!captchaKey) throw new Error("missing captcha solution");

    const opts = {
      captchaKey,
      captchaRqtoken: captchaOpts.rqtoken || cp.challenge?.rqtoken,
      captchaSessionId: captchaOpts.sessionId || cp.challenge?.sessionId,
    };

    try {
      let result;
      if (cp.customRetry) {
        result = await cp.customRetry(cp.token, opts, cp);
      } else {
        result = await discordRequest(cp.token, cp.method, cp.path, cp.body, opts);
      }

      if (cp.onSolved) await cp.onSolved(result, cp);
      this.items.delete(id);
      this._emit();
      return result;
    } catch (err) {
      if (err.kind === "captcha" && err.captchaChallenge) {
        cp.challenge = {
          ...cp.challenge,
          ...err.captchaChallenge,
        };
        const reason = formatCaptchaRejectReason(err.data);
        err.message = `Discord rejected captcha (${reason})`;
        this._emit();
      }
      throw err;
    }
  }
}

module.exports = { CheckpointStore };
