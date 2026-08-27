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

const HYPESQUAD_HOUSES = {
  1: { id: 1, flag: 1 << 6, label: "Bravery" },
  2: { id: 2, flag: 1 << 7, label: "Brilliance" },
  3: { id: 3, flag: 1 << 8, label: "Balance" },
};

function hypesquadHouseFromUser(user) {
  const flags = Number((user && (user.public_flags ?? user.flags)) || 0);
  if (!Number.isFinite(flags) || flags <= 0) return null;
  for (const house of Object.values(HYPESQUAD_HOUSES)) {
    if (flags & house.flag) return house.id;
  }
  return null;
}

function normalizeHypesquadHouse(value) {
  if (value === null || value === undefined || value === "" || value === 0 || value === "0" || value === "none") {
    return null;
  }
  const id = Number(value);
  if (id === 1 || id === 2 || id === 3) return id;
  return undefined;
}

async function setHypesquadHouse(token, houseId) {
  if (houseId == null) {
    try {
      await discordRequest(token, "DELETE", "/hypesquad/online");
    } catch (err) {
      if (err.status !== 404 && err.status !== 400) throw err;
    }
    return null;
  }

  try {
    await discordRequest(token, "POST", "/hypesquad/online", { house_id: houseId });
    return houseId;
  } catch (err) {
    if (err.status === 400 || err.status === 403) {
      await discordRequest(token, "DELETE", "/hypesquad/online").catch(() => {});
      await discordRequest(token, "POST", "/hypesquad/online", { house_id: houseId });
      return houseId;
    }
    throw err;
  }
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

async function fetchUserProfile(token, userId) {
  const qs = "with_mutual_guilds=false&with_mutual_friends=false&with_mutual_friends_count=false";
  const paths = [];
  if (userId) paths.push(`/users/${userId}/profile?${qs}`);
  paths.push(`/users/@me/profile?${qs}`);
  for (const path of paths) {
    try {
      return await discordRequest(token, "GET", path);
    } catch {
      /* try next */
    }
  }
  return null;
}

function parseProfileAbout(rawProfile, user) {
  const meta = (rawProfile && rawProfile.user_profile) || {};
  const nested = (rawProfile && rawProfile.user) || {};
  const bio = String(meta.bio || nested.bio || (user && user.bio) || "").slice(0, 190);
  const pronouns = String(meta.pronouns || nested.pronouns || (user && user.pronouns) || "").slice(0, 40);
  return { bio, pronouns };
}

function parseClan(user) {
  const clan = user && user.primary_guild;
  if (!clan || !clan.identity_guild_id) {
    return { clanGuildId: null, clanTag: null, clanEnabled: false };
  }
  return {
    clanGuildId: String(clan.identity_guild_id),
    clanTag: clan.tag ? String(clan.tag).slice(0, 8) : null,
    clanEnabled: clan.identity_enabled !== false,
  };
}

async function patchUserProfile(token, { bio, pronouns }) {
  const body = {};
  if (bio !== undefined) body.bio = String(bio || "").slice(0, 190);
  if (pronouns !== undefined) body.pronouns = String(pronouns || "").slice(0, 40);
  if (!Object.keys(body).length) return null;
  return discordRequest(token, "PATCH", "/users/@me/profile", body);
}

async function setClanIdentity(token, guildId) {
  const body =
    guildId == null
      ? { identity_guild_id: null, identity_enabled: false }
      : { identity_guild_id: String(guildId), identity_enabled: true };

  try {
    return await discordRequest(token, "PUT", "/users/@me/clan", body);
  } catch (err) {
    if (err.status === 405 || err.status === 404) {
      return discordRequest(token, "PATCH", "/users/@me/clan", body);
    }
    throw err;
  }
}

/**
 * Load a full profile snapshot for the Account Studio card (no token persistence).
 */
async function probeAccount(token) {
  const user = await fetchMe(token);
  const [settings, guilds, rawProfile] = await Promise.all([
    fetchSettings(token),
    fetchGuilds(token),
    fetchUserProfile(token, user && user.id),
  ]);
  const custom = formatCustomStatus(settings);
  const about = parseProfileAbout(rawProfile, user);
  const clan = parseClan(user);
  return {
    userId: user.id,
    username: user.username,
    globalName: user.global_name || null,
    avatarUrl: avatarUrl(user),
    status: normalizeStatus(settings && settings.status),
    customStatus: custom.text,
    customEmoji: custom.emojiName,
    hypesquadHouse: hypesquadHouseFromUser(user),
    bio: about.bio,
    pronouns: about.pronouns,
    clanGuildId: clan.clanEnabled ? clan.clanGuildId : null,
    clanTag: clan.clanEnabled ? clan.clanTag : null,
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

async function joinInvite(token, inviteInput, opts = {}) {
  try {
    return await acceptGuildInvite(token, inviteInput, opts);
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
  hypesquadHouseFromUser,
  normalizeHypesquadHouse,
  setHypesquadHouse,
  HYPESQUAD_HOUSES,
  patchUserProfile,
  setClanIdentity,
  parseClan,
};
