"use strict";

const { discordRequest, setStatusSetting } = require("./rest");
const {
  parseInviteCode,
  acceptGuildInvite,
  formatJoinError,
} = require("./join-invite");

function avatarUrl(user, size = 128) {
  if (!user || !user.id) return null;
  if (user.avatar) {
    const ext = String(user.avatar).startsWith("a_") ? "gif" : "png";
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=${size}`;
  }
  let idx = 0;
  if (user.discriminator && user.discriminator !== "0") {
    idx = parseInt(user.discriminator, 10) % 5;
  } else {
    try {
      idx = Number((BigInt(user.id) >> 22n) % 6n);
    } catch {
      idx = 0;
    }
  }
  return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
}

function guildIconUrl(guild) {
  if (!guild || !guild.id || !guild.icon) return null;
  const ext = String(guild.icon).startsWith("a_") ? "gif" : "png";
  return `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.${ext}?size=64`;
}

function normalizeStatus(raw) {
  const s = String(raw || "online").toLowerCase();
  if (s === "online" || s === "idle" || s === "dnd" || s === "invisible") return s;
  return "online";
}

function formatCustomStatus(settings) {
  const cs = settings && settings.custom_status;
  if (!cs) return { text: "", emojiName: "" };
  return {
    text: cs.text || "",
    emojiName: cs.emoji_name || "",
  };
}

/**
 * Build PATCH /users/@me/settings custom_status body.
 * - Cleared when both text and emoji are empty (custom_status: null).
 * - expires_at: null = Discord "Don't clear" duration.
 */
function buildCustomStatusBody({ text, emojiName } = {}) {
  const textVal =
    text !== undefined && text !== null ? String(text).trim().slice(0, 128) : "";
  const emojiVal =
    emojiName !== undefined && emojiName !== null ? String(emojiName).trim().slice(0, 32) : "";

  if (!textVal && !emojiVal) {
    return null;
  }

  return {
    text: textVal || null,
    emoji_id: null,
    emoji_name: emojiVal || null,
    expires_at: null,
  };
}

function gatewayEmojiFromName(emojiName) {
  const name = String(emojiName || "").trim().slice(0, 32);
  if (!name) return null;
  return { name };
}

/** Mirror saved custom status on the live gateway client + push presence. */
function applyCustomStatusToClient(client, text, emojiName) {
  if (!client) return;
  const body = buildCustomStatusBody({ text, emojiName });
  if (!body) {
    client.customStatus = "";
    client.emoji = null;
  } else {
    client.customStatus = body.text || "";
    client.emoji = gatewayEmojiFromName(body.emoji_name);
  }
  if (typeof client.updatePresence === "function") {
    client.updatePresence();
  }
}

async function fetchMe(token) {
  return discordRequest(token, "GET", "/users/@me");
}

async function fetchSettings(token) {
  try {
    return await discordRequest(token, "GET", "/users/@me/settings");
  } catch {
    return null;
  }
}

async function fetchGuilds(token) {
  try {
    const data = await discordRequest(token, "GET", "/users/@me/guilds?limit=200");
    if (!Array.isArray(data)) return [];
    return data.map((g) => ({
      id: g.id,
      name: g.name || "Server",
      iconUrl: guildIconUrl(g),
    }));
  } catch {
    return [];
  }
}

/**
 * Load a full profile snapshot for the Account Studio card (no token persistence).
 */
async function probeAccount(token) {
  const [user, settings, guilds] = await Promise.all([
    fetchMe(token),
    fetchSettings(token),
    fetchGuilds(token),
  ]);
  const custom = formatCustomStatus(settings);
  return {
    userId: user.id,
    username: user.username,
    globalName: user.global_name || null,
    avatarUrl: avatarUrl(user),
    status: normalizeStatus(settings && settings.status),
    customStatus: custom.text,
    customEmoji: custom.emojiName,
    guilds,
  };
}

async function patchProfile(token, { globalName, username, password }) {
  const body = {};
  if (globalName !== undefined) body.global_name = globalName || null;
  if (username !== undefined) body.username = username;
  if (password) body.password = password;
  if (!Object.keys(body).length) return fetchMe(token);
  return discordRequest(token, "PATCH", "/users/@me", body);
}

async function setCustomStatus(token, { text, emojiName }) {
  const custom_status = buildCustomStatusBody({ text, emojiName });
  await discordRequest(token, "PATCH", "/users/@me/settings", {
    custom_status,
  });
  return fetchSettings(token);
}

async function setAvatar(token, avatarDataUri) {
  return discordRequest(token, "PATCH", "/users/@me", {
    avatar: avatarDataUri || null,
  });
}

async function joinInvite(token, inviteInput) {
  try {
    return await acceptGuildInvite(token, inviteInput);
  } catch (err) {
    err.studioMessage = formatJoinError(err);
    throw err;
  }
}

async function leaveGuild(token, guildId) {
  await discordRequest(token, "DELETE", `/users/@me/guilds/${guildId}`);
}

module.exports = {
  parseInviteCode,
  avatarUrl,
  probeAccount,
  patchProfile,
  setStatusSetting,
  setCustomStatus,
  setAvatar,
  joinInvite,
  leaveGuild,
  fetchGuilds,
  fetchMe,
  formatJoinError,
  buildCustomStatusBody,
  gatewayEmojiFromName,
  applyCustomStatusToClient,
  formatCustomStatus,
};
