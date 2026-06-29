"use strict";

const fs = require("fs");
const path = require("path");

class OptInStore {
  constructor(dataDir) {
    this.filePath = path.join(dataDir, "optin.json");
    /** @type {Map<string, { userId, username, globalName, sourceAccountId, reason, timestamp }>} */
    this.users = new Map();
    this._load();
  }

  _load() {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
      if (!Array.isArray(raw)) return;
      raw.forEach((e) => {
        if (e && e.userId) this.users.set(String(e.userId), e);
      });
    } catch {
      /* ignore corrupt file */
    }
  }

  _save() {
    try {
      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      const list = [...this.users.values()].sort((a, b) => b.timestamp - a.timestamp);
      fs.writeFileSync(this.filePath, JSON.stringify(list, null, 2) + "\n", "utf8");
    } catch {
      /* ignore */
    }
  }

  add(userId, meta = {}) {
    const id = String(userId);
    if (!id) return;
    const entry = {
      userId: id,
      username: meta.username || this.users.get(id)?.username || null,
      globalName: meta.globalName || this.users.get(id)?.globalName || null,
      sourceAccountId: meta.sourceAccountId ?? null,
      reason: meta.reason || "dm",
      timestamp: Date.now(),
    };
    this.users.set(id, entry);
    this._save();
    return entry;
  }

  remove(userId) {
    const ok = this.users.delete(String(userId));
    if (ok) this._save();
    return ok;
  }

  has(userId) {
    return this.users.has(String(userId));
  }

  filterIds(ids) {
    return ids.filter((id) => this.has(id));
  }

  count() {
    return this.users.size;
  }

  snapshot() {
    return [...this.users.values()].sort((a, b) => b.timestamp - a.timestamp);
  }
}

module.exports = { OptInStore };
