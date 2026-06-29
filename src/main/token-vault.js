"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { app, safeStorage } = require("electron");

function generateAccountId() {
  return `acc_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
}

class TokenVault {
  constructor(dataDir) {
    this.path = path.join(dataDir, "token-vault.json");
    /** @type {{ version: number, tokens: Record<string, string>, method: string }} */
    this.data = { version: 1, tokens: {}, method: "none" };
    this._loaded = false;
  }

  load() {
    if (this._loaded) return;
    try {
      if (fs.existsSync(this.path)) {
        const raw = JSON.parse(fs.readFileSync(this.path, "utf8"));
        if (raw && typeof raw === "object") {
          this.data = {
            version: raw.version || 1,
            tokens: raw.tokens && typeof raw.tokens === "object" ? raw.tokens : {},
            method: raw.method || "safeStorage",
          };
        }
      }
    } catch {
      /* start empty */
    }
    this._loaded = true;
  }

  save() {
    fs.mkdirSync(path.dirname(this.path), { recursive: true });
    fs.writeFileSync(this.path, JSON.stringify(this.data, null, 2) + "\n", "utf8");
  }

  isEncryptionAvailable() {
    try {
      return safeStorage.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  _deriveFallbackKey() {
    const userData = app.getPath("userData");
    return crypto.scryptSync(userData, "quo-token-vault-v1", 32);
  }

  _encrypt(plain) {
    if (this.isEncryptionAvailable()) {
      this.data.method = "safeStorage";
      return safeStorage.encryptString(plain).toString("base64");
    }
    this.data.method = "aes-gcm-fallback";
    const key = this._deriveFallbackKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, enc]).toString("base64");
  }

  _decrypt(blob) {
    if (!blob) return null;
    try {
      if (this.data.method === "safeStorage" || this.isEncryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(blob, "base64"));
      }
    } catch {
      /* try fallback */
    }
    try {
      const buf = Buffer.from(blob, "base64");
      const iv = buf.subarray(0, 12);
      const tag = buf.subarray(12, 28);
      const data = buf.subarray(28);
      const key = this._deriveFallbackKey();
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
    } catch {
      return null;
    }
  }

  setToken(accountId, token) {
    this.load();
    if (!accountId || !token) return false;
    this.data.tokens[accountId] = this._encrypt(token);
    this.save();
    return true;
  }

  getToken(accountId) {
    this.load();
    return this._decrypt(this.data.tokens[accountId]);
  }

  removeToken(accountId) {
    this.load();
    if (!this.data.tokens[accountId]) return false;
    delete this.data.tokens[accountId];
    this.save();
    return true;
  }

  /**
   * Migrate plaintext tokens from config accounts into vault; strip token from config.
   * @returns {{ accounts: object[], migrated: number, configChanged: boolean }}
   */
  migrateAccounts(rawAccounts) {
    this.load();
    let migrated = 0;
    const accounts = (Array.isArray(rawAccounts) ? rawAccounts : []).map((acct) => {
      if (!acct || typeof acct !== "object") return acct;
      const copy = { ...acct };
      let id = copy.id && typeof copy.id === "string" ? copy.id : generateAccountId();
      copy.id = id;

      const plain = typeof copy.token === "string" ? copy.token.trim() : "";
      if (plain && !plain.includes("PUT_YOUR_TOKEN_HERE")) {
        this.setToken(id, plain);
        migrated += 1;
      }
      delete copy.token;
      return copy;
    });
    return { accounts, migrated, configChanged: migrated > 0 };
  }

  resolveTokenForAccount(acct) {
    if (!acct || typeof acct !== "object") return null;
    if (acct.token && typeof acct.token === "string" && acct.token.trim()) {
      return acct.token.trim();
    }
    if (acct.id) return this.getToken(acct.id);
    return null;
  }
}

module.exports = { TokenVault, generateAccountId };
