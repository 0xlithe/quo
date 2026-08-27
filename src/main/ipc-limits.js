"use strict";

const {
  MAX_TOKENS_PER_ADD,
  MAX_MESSAGE_LENGTH,
  MAX_RECIPIENTS,
  MAX_GUILD_ID_LENGTH,
  MAX_ROLE_ID_LENGTH,
  MAX_CAMPAIGN_NAME_LENGTH,
  VALID_STATUSES,
} = require("./constants");
const { sanitizeMessageInput } = require("../message-react");

function clampString(value, maxLen) {
  if (typeof value !== "string") return "";
  return value.slice(0, maxLen);
}

function parseRecipientIds(input, max = MAX_RECIPIENTS) {
  let list;
  if (Array.isArray(input)) {
    list = input.map((s) => String(s || "").trim()).filter(Boolean);
  } else {
    list = String(input || "")
      .split(/[\r\n,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [...new Set(list)].slice(0, max);
}

function validateStatus(status) {
  return VALID_STATUSES.includes(status);
}

function validateAccountId(id) {
  return Number.isInteger(id) && id > 0;
}

function validateAccountIds(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of input) {
    const id = typeof raw === "number" ? raw : parseInt(String(raw), 10);
    if (!validateAccountId(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function validateTokensArray(tokens) {
  if (!Array.isArray(tokens)) return [];
  return tokens
    .map((t) => String(t || "").trim())
    .filter(Boolean)
    .slice(0, MAX_TOKENS_PER_ADD);
}

function validateCampaignMessage(message) {
  const m = clampString(String(message || "").trim(), MAX_MESSAGE_LENGTH);
  return m.length > 0 ? m : null;
}

function validateCampaignName(name) {
  if (!name) return undefined;
  return clampString(String(name), MAX_CAMPAIGN_NAME_LENGTH);
}

function validateGuildId(guildId) {
  const g = String(guildId || "").trim();
  if (!g || g.length > MAX_GUILD_ID_LENGTH) return null;
  if (!/^\d+$/.test(g)) return null;
  return g;
}

function validateRoleId(roleId) {
  if (!roleId) return null;
  const r = String(roleId).trim();
  if (!r || r.length > MAX_ROLE_ID_LENGTH) return null;
  if (!/^\d+$/.test(r)) return null;
  return r;
}

function validateEntityId(id) {
  if (typeof id !== "string" || !id.trim()) return null;
  const s = id.trim();
  if (s.length > 128) return null;
  return s;
}

function validateStudioToken(token) {
  const t = String(token || "").trim();
  if (!t || t.length > 256) return null;
  if (/[\r\n]/.test(t)) return null;
  return t;
}

function validateDisplayName(name) {
  if (name === undefined || name === null) return undefined;
  return clampString(String(name), 32).trim() || null;
}

function validateUsername(name) {
  if (name === undefined || name === null) return undefined;
  const u = clampString(String(name).trim(), 32);
  if (!u || u.length < 2) return null;
  return u;
}

function validateCustomStatusText(text) {
  if (text === undefined || text === null) return "";
  return clampString(String(text), 128);
}

function validateBio(text) {
  if (text === undefined || text === null) return "";
  return clampString(String(text), 190);
}

function validatePronouns(text) {
  if (text === undefined || text === null) return "";
  return clampString(String(text), 40);
}

function validateAvatarDataUri(dataUri) {
  if (dataUri === null || dataUri === undefined || dataUri === "") return null;
  const s = String(dataUri);
  if (!s.startsWith("data:image/")) return null;
  if (s.length > 6_000_000) return null;
  return s;
}

function validateInviteInput(input) {
  const s = String(input || "").trim();
  if (!s || s.length > 256) return null;
  return s;
}

function validateSendDistribution(mode) {
  if (mode === "each" || mode === "split") return mode;
  return "split";
}

function validateMessageLinkInput(input) {
  const s = sanitizeMessageInput(input);
  if (!s || s.length > 512) return null;
  return s;
}

function validateReactionEmojiInput(input) {
  const s = String(input || "").trim();
  if (!s || s.length > 128) return null;
  return s;
}

module.exports = {
  parseRecipientIds,
  validateStatus,
  validateAccountId,
  validateAccountIds,
  validateTokensArray,
  validateCampaignMessage,
  validateCampaignName,
  validateGuildId,
  validateRoleId,
  validateEntityId,
  validateStudioToken,
  validateDisplayName,
  validateUsername,
  validateCustomStatusText,
  validateBio,
  validatePronouns,
  validateAvatarDataUri,
  validateInviteInput,
  validateSendDistribution,
  validateMessageLinkInput,
  validateReactionEmojiInput,
  MAX_MESSAGE_LENGTH,
  MAX_RECIPIENTS,
  MAX_TOKENS_PER_ADD,
};
