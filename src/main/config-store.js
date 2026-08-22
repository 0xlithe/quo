"use strict";

const fs = require("fs");
const path = require("path");
const { normalizeLanes, sanitizeAccountLane } = require("../lanes");
const { CONFIG_PATH, BUNDLED_EXAMPLE_PATH } = require("./constants");

/**
 * Read/write config.json without ever persisting tokens (vault holds secrets).
 */
class ConfigStore {
  constructor(tokenVault, pushLog) {
    this.tokenVault = tokenVault;
    this.pushLog = pushLog || (() => {});
  }

  /** Create a fresh config in userData on first packaged launch. */
  ensureConfigExists() {
    if (fs.existsSync(CONFIG_PATH)) return false;

    fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });

    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(BUNDLED_EXAMPLE_PATH, "utf8"));
      if (!raw || typeof raw !== "object") throw new Error("bad example");
      delete raw._comment;
      raw.accounts = [];
    } catch {
      raw = { defaults: { status: "online" }, accounts: [] };
    }

    if (!Array.isArray(raw.accounts)) raw.accounts = [];
    if (!raw.defaults || typeof raw.defaults !== "object") raw.defaults = { status: "online" };

    const saved = this.writeRaw(raw);
    if (saved.ok) {
      this.pushLog("[system]", "Created config — add accounts in Settings", "connecting");
    }
    return saved.ok;
  }

  readRaw() {
    try {
      const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
      if (!raw || typeof raw !== "object") throw new Error("bad");
      if (!Array.isArray(raw.accounts)) raw.accounts = [];
      if (!raw.defaults || typeof raw.defaults !== "object") raw.defaults = { status: "online" };
      const lanes = normalizeLanes(raw.lanes);
      raw.lanes = lanes;
      raw.accounts = raw.accounts.map((a) => {
        if (!a || typeof a !== "object") return a;
        return { ...a, lane: sanitizeAccountLane(a.lane, lanes) };
      });
      return raw;
    } catch {
      return { defaults: { status: "online" }, accounts: [] };
    }
  }

  writeRaw(raw) {
    try {
      fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
      const safe = { ...raw };
      if (Array.isArray(safe.accounts)) {
        safe.accounts = safe.accounts.map((a) => {
          if (!a || typeof a !== "object") return a;
          const copy = { ...a };
          delete copy.token;
          return copy;
        });
      }
      fs.writeFileSync(CONFIG_PATH, JSON.stringify(safe, null, 2) + "\n", "utf8");
      return { ok: true };
    } catch (err) {
      this.pushLog("[error]", `failed to save config: ${err.message}`, "offline");
      return { ok: false, error: err.message };
    }
  }

  /** Migrate tokens to vault on first tray launch after upgrade. */
  ensureVaultMigration() {
    const raw = this.readRaw();
    const { accounts, migrated, configChanged } = this.tokenVault.migrateAccounts(raw.accounts);
    if (configChanged) {
      raw.accounts = accounts;
      this.writeRaw(raw);
      this.pushLog("[system]", `migrated ${migrated} token(s) to encrypted vault`, "online");
    }
    return raw;
  }

  loadForRuntime() {
    this.ensureConfigExists();

    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
    } catch (err) {
      return { error: `config.json is not valid JSON:\n${err.message}` };
    }

    raw = this.ensureVaultMigration();
    const accounts = Array.isArray(raw.accounts) ? raw.accounts : [];
    const lanes = normalizeLanes(raw.lanes);

    const valid = accounts
      .map((a) => {
        if (!a || typeof a !== "object") return null;
        const token = this.tokenVault.resolveTokenForAccount(a);
        if (!token || token.includes("PUT_YOUR_TOKEN_HERE")) return null;
        return {
          ...a,
          token,
          lane: sanitizeAccountLane(a.lane, lanes),
        };
      })
      .filter(Boolean);

    return {
      defaults: raw.defaults || { status: "online" },
      accounts: valid,
      lanes,
      triage: raw.triage,
      campaigns: raw.campaigns,
      ticketTool: raw.ticketTool,
      tickets: raw.tickets,
      accountSync: raw.accountSync,
    };
  }
}

module.exports = { ConfigStore };
