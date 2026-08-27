"use strict";

const {
  addReaction,
  fetchChannelMessage,
  fetchChannel,
  fetchRecentChannelMessages,
} = require("./rest");

/** Fallback names used before the full emoji-mart map loads. */
const EMOJI_BY_NAME = {
  grinning: "😀",
  sunglasses: "😎",
  fire: "🔥",
  skull: "💀",
  100: "💯",
  sparkles: "✨",
  video_game: "🎮",
  headphones: "🎧",
  zzz: "💤",
  books: "📚",
  coffee: "☕",
  crescent_moon: "🌙",
  rainbow: "🌈",
  heart: "❤️",
  blue_heart: "💙",
  purple_heart: "💜",
  green_heart: "💚",
  yellow_heart: "💛",
  black_heart: "🖤",
  zap: "⚡",
  white_check_mark: "✅",
  x: "❌",
  eyes: "👀",
  saluting_face: "🫡",
  thumbsup: "👍",
  thumbsdown: "👎",
  "+1": "👍",
  "-1": "👎",
};

let martEmojiByName = null;

function loadMartEmojiMap() {
  if (martEmojiByName) return martEmojiByName;
  const map = Object.assign(Object.create(null), EMOJI_BY_NAME);
  try {
    const data = require("@emoji-mart/data");
    for (const emoji of Object.values(data.emojis || {})) {
      const native = emoji && emoji.skins && emoji.skins[0] && emoji.skins[0].native;
      if (!native) continue;
      const id = String(emoji.id || "").toLowerCase();
      map[id] = native;
      map[id.replace(/-/g, "_")] = native;
      map[id.replace(/_/g, "-")] = native;
    }
    for (const [alias, id] of Object.entries(data.aliases || {})) {
      const native = map[id];
      if (!native) continue;
      const key = String(alias).toLowerCase();
      map[key] = native;
      map[key.replace(/-/g, "_")] = native;
      map[key.replace(/_/g, "-")] = native;
    }
  } catch {
    // Renderer still sends unicode for picker selections.
  }
  martEmojiByName = map;
  return map;
}

const DISCORD_MESSAGE_LINK =
  /^(?:https?:\/\/)?(?:(?:www|ptb|canary)\.)?(?:discord(?:app)?\.com|discord\.com)\/channels\/(@me|\d+)\/(\d+)\/(\d+)\/?(?:\?.*)?$/i;

const DISCORD_MESSAGE_LINK_QUERY =
  /^(?:https?:\/\/)?(?:(?:www|ptb|canary)\.)?(?:discord(?:app)?\.com|discord\.com)\/channels\/(@me|\d+)\/(\d+).*[?&]message_id=(\d+)/i;

const DISCORD_PROTOCOL_LINK =
  /^discord:\/\/(?:discord(?:app)?\.com|discord\.com)\/channels\/(@me|\d+)\/(\d+)\/(\d+)/i;

const CUSTOM_EMOJI_RE = /^[\w~+-]+:\d{15,22}$/;
const DISCORD_EMOJI_MARKUP_RE = /^<(?:a)?:([\w~+-]+):(\d{15,22})>$/i;
const PLACEHOLDER_EMOJI_NAMES = new Set([
  "name",
  "emoji_name",
  "emoji_id",
  "emojiname",
  "emojiid",
  "emoji",
]);
const PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u;

/** Discord snowflakes — allow 15–22 digits (covers older/shorter copies). */
const SNOWFLAKE_RE = /\d{15,22}/g;

function sanitizeMessageInput(input) {
  let raw = String(input ?? "")
    .trim()
    .replace(/[\u200B-\u200D\uFEFF]/g, "");

  const mdUrl = raw.match(/\((https?:\/\/[^)\s]+)\)/i);
  if (mdUrl) raw = mdUrl[1];

  raw = raw.replace(/^<([^>]+)>$/, "$1").trim();
  raw = raw.replace(/^discord:\/\//i, "https://");

  return raw.trim();
}

function extractSnowflakes(raw) {
  const cleaned = sanitizeMessageInput(raw);
  if (!cleaned) return [];

  const compact = cleaned.replace(/[^\d/@.:/\-?_=&a-z]+/gi, " ");
  const matches = compact.match(SNOWFLAKE_RE);
  if (matches && matches.length) {
    return [...new Set(matches)];
  }

  const digitsOnly = cleaned.replace(/\D/g, "");
  if (/^\d{15,22}$/.test(digitsOnly)) return [digitsOnly];

  return [];
}

function normalizeMessageLinkInput(input) {
  let raw = sanitizeMessageInput(input);
  if (!raw) return null;

  if (!/^https?:\/\//i.test(raw)) {
    if (/^(?:(?:www|ptb|canary)\.)?(?:discord(?:app)?\.com|discord\.com)\//i.test(raw)) {
      raw = `https://${raw.replace(/^\/\//, "")}`;
    } else if (/^channels\//i.test(raw)) {
      raw = `https://discord.com/${raw.replace(/^channels\//i, "channels/")}`;
    } else if (/^(@me|\d+)\/\d+\/\d+/.test(raw)) {
      raw = `https://discord.com/channels/${raw}`;
    } else if (/^\d+\/\d+\/\d+/.test(raw)) {
      raw = `https://discord.com/channels/${raw}`;
    } else if (/^\d+\/\d+$/.test(raw)) {
      return raw;
    }
  }
  return raw;
}

function parseMessageLink(input) {
  const raw = sanitizeMessageInput(input);
  if (!raw) return null;

  const normalized = normalizeMessageLinkInput(raw);
  if (normalized) {
    let m = normalized.match(DISCORD_MESSAGE_LINK);
    if (m) {
      return {
        guildId: m[1] === "@me" ? null : m[1],
        channelId: m[2],
        messageId: m[3],
        needsChannelResolve: false,
      };
    }

    m = normalized.match(DISCORD_MESSAGE_LINK_QUERY);
    if (m) {
      return {
        guildId: m[1] === "@me" ? null : m[1],
        channelId: m[2],
        messageId: m[3],
        needsChannelResolve: false,
      };
    }

    m = normalized.match(DISCORD_PROTOCOL_LINK);
    if (m) {
      return {
        guildId: m[1] === "@me" ? null : m[1],
        channelId: m[2],
        messageId: m[3],
        needsChannelResolve: false,
      };
    }

    if (/^\d+\/\d+$/.test(normalized)) {
      const [channelId, messageId] = normalized.split("/");
      return { guildId: null, channelId, messageId, needsChannelResolve: false };
    }
  }

  const ids = extractSnowflakes(raw);
  if (ids.length === 0) return null;

  if (ids.length >= 3) {
    return {
      guildId: ids[ids.length - 3],
      channelId: ids[ids.length - 2],
      messageId: ids[ids.length - 1],
      needsChannelResolve: false,
    };
  }

  if (ids.length === 2) {
    return {
      guildId: null,
      channelId: ids[0],
      messageId: ids[1],
      needsChannelResolve: false,
    };
  }

  return {
    guildId: null,
    channelId: null,
    messageId: ids[0],
    needsChannelResolve: true,
  };
}

async function resolveMessageTarget(token, target, channelCandidates = [], maxAttempts = 24) {
  if (!target) return null;
  if (target.channelId) return target;

  const candidates = [...new Set(channelCandidates.map(String).filter(Boolean))].slice(0, maxAttempts);
  for (const channelId of candidates) {
    try {
      await fetchChannelMessage(token, channelId, target.messageId);
      return { ...target, channelId, needsChannelResolve: false };
    } catch (err) {
      // Wrong channel or no access — keep probing other known channels.
      if (err.status === 404 || err.status === 403) continue;
      throw err;
    }
  }

  return null;
}

function isPlaceholderEmojiName(name) {
  if (!name) return true;
  return PLACEHOLDER_EMOJI_NAMES.has(String(name).toLowerCase());
}

function parseCustomEmojiInput(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;

  let m = s.match(DISCORD_EMOJI_MARKUP_RE);
  if (m) return { name: m[1], id: m[2] };

  m = s.match(/^([\w~+-]+):(\d{15,22})$/);
  if (m) return { name: m[1], id: m[2] };

  if (/^\d{15,22}$/.test(s)) return { name: null, id: s };

  return null;
}

function encodeCustomEmoji(name, id) {
  return encodeURIComponent(`${name}:${id}`);
}

async function resolveGuildId(token, context = {}) {
  if (context.guildId) return context.guildId;
  if (!context.channelId) return null;
  try {
    const ch = await fetchChannel(token, context.channelId);
    return (ch && ch.guild_id) || null;
  } catch {
    return null;
  }
}

function emojiNameFromMessage(message, emojiId) {
  if (!message) return null;
  for (const reaction of message.reactions || []) {
    const emoji = reaction && reaction.emoji;
    if (emoji && String(emoji.id) === String(emojiId) && emoji.name) {
      return emoji.name;
    }
  }
  const content = String(message.content || "");
  const contentMatch = content.match(new RegExp(`<(?:a)?:([\\w~+-]+):${emojiId}>`));
  return contentMatch ? contentMatch[1] : null;
}

async function findEmojiInChannelHistory(token, channelId, emojiId) {
  const messages = await fetchRecentChannelMessages(token, channelId, 100);
  const re = new RegExp(`<(?:a)?:([\\w~+-]+):${emojiId}>`);
  for (const msg of messages) {
    const fromReaction = emojiNameFromMessage(msg, emojiId);
    if (fromReaction) return fromReaction;
    const m = String(msg.content || "").match(re);
    if (m) return m[1];
  }
  return null;
}

async function lookupCustomEmojiName(token, emojiId, context = {}) {
  const { channelId, messageId, findGuildEmoji } = context;
  let guildId = context.guildId || null;

  if (channelId && messageId) {
    try {
      const message = await fetchChannelMessage(token, channelId, messageId, {
        guildId: guildId || "@me",
      });
      if (!guildId && message.guild_id) guildId = message.guild_id;
      const fromMessage = emojiNameFromMessage(message, emojiId);
      if (fromMessage) return fromMessage;
    } catch {
      /* fall through */
    }
  }

  if (!guildId) guildId = await resolveGuildId(token, { ...context, guildId });

  if (guildId && typeof findGuildEmoji === "function") {
    const cached = findGuildEmoji(guildId, emojiId);
    if (cached) return cached;
  }

  if (channelId) {
    try {
      const fromHistory = await findEmojiInChannelHistory(token, channelId, emojiId);
      if (fromHistory) return fromHistory;
    } catch {
      /* ignore */
    }
  }

  return null;
}

async function resolveReactionEmoji(primaryToken, raw, context = {}) {
  const s = String(raw || "").trim();
  if (!s) return null;

  const custom = parseCustomEmojiInput(s);
  if (custom) {
    if (!isPlaceholderEmojiName(custom.name)) {
      return encodeCustomEmoji(custom.name, custom.id);
    }
    const tokens = [...new Set([primaryToken, ...(context.extraTokens || [])].filter(Boolean))];
    for (const token of tokens) {
      const name = await lookupCustomEmojiName(token, custom.id, context);
      if (name) return encodeCustomEmoji(name, custom.id);
    }
    return null;
  }

  return encodeReactionEmoji(s);
}

function customEmojiResolutionError(raw) {
  const custom = parseCustomEmojiInput(String(raw || "").trim());
  if (!custom) return null;
  if (custom.name && isPlaceholderEmojiName(custom.name)) {
    return `Don't use the word "${custom.name}" — right-click the emoji in Discord → Copy Emoji, then paste the full <:name:id> here`;
  }
  if (!custom.name) {
    return `Couldn't find emoji name for ID ${custom.id} — in Discord right-click the emoji → Copy Emoji, then paste here (looks like <:name:${custom.id}>)`;
  }
  return `Unknown emoji "${custom.name}:${custom.id}" — verify the name in Discord (right-click → Copy Emoji)`;
}

function encodeReactionEmoji(raw) {
  const s = String(raw || "").trim();
  if (!s || s.length > 128) return null;

  const custom = parseCustomEmojiInput(s);
  if (custom && custom.name) {
    return encodeCustomEmoji(custom.name, custom.id);
  }

  if (PICTOGRAPHIC_RE.test(s) || /[\uFE0F\u200D\u20E3]/u.test(s)) {
    return encodeURIComponent(s);
  }

  const name = s.replace(/^:+|:+$/g, "").toLowerCase();
  const map = loadMartEmojiMap();
  const char = map[name] || map[name.replace(/-/g, "_")] || map[name.replace(/_/g, "-")];
  if (char) return encodeURIComponent(char);

  return null;
}

function formatMessagePreview(message, target) {
  if (!message || typeof message !== "object") return null;
  const author = message.author;
  const authorName = (author && (author.global_name || author.username)) || "Unknown";
  const content = String(message.content || "").trim();
  const snippet = content.length > 160 ? `${content.slice(0, 157)}…` : content;
  return {
    guildId: target.guildId,
    channelId: target.channelId,
    messageId: target.messageId,
    authorName,
    content: snippet || "(no text content)",
  };
}

function discordErrorDetail(err) {
  const msg = (err && err.message) || "request failed";
  const code = err && err.data && err.data.code;
  return code ? `${msg} (${code})` : msg;
}

function formatReactionError(err, opts = {}) {
  const stage = opts.stage || "react";
  const msg = (err && err.message) || "request failed";
  const code = err && err.data && err.data.code;
  const body = JSON.stringify((err && err.data) || "").toLowerCase();

  if (err && err.kind === "quarantine") {
    return "Account restricted by Discord anti-spam — open that account in the Discord app";
  }

  if (err && err.status === 403) {
    if (/only bots can use this endpoint/i.test(msg)) {
      return stage === "read"
        ? "Can't read that message with this account"
        : "Reaction failed — use the emoji picker for standard emojis, or paste <:name:id> for custom";
    }
    if (/onboarding|rules|verification|member screening|pending/i.test(msg + body)) {
      return "Complete server rules / member screening in the Discord app for this account";
    }
    if (code === 50001 || /missing access/i.test(msg)) {
      if (stage === "read") {
        return "Can't read channel — not in server, wrong channel ID, or member screening incomplete";
      }
      return "Missing access — custom emoji from another server, or incomplete member screening";
    }
    if (code === 50013 || /missing permissions/i.test(msg)) {
      if (stage === "read") {
        return "Can't read channel — missing View Channel or rules not accepted yet";
      }
      return "Missing Add Reactions — check role overrides, or accept server rules in Discord app";
    }
    if (code === 40002 || /verify your account/i.test(msg)) {
      return "Account needs verification — open this account in the Discord app and complete phone/email verification";
    }
    if (/unknown emoji|invalid emoji/i.test(msg)) {
      return "Unknown emoji — for custom emojis use name:emoji_id from that server";
    }
    return `Discord 403: ${discordErrorDetail(err)}`;
  }
  if (err && err.status === 404) {
    if (code === 10014 || /unknown emoji/i.test(msg)) {
      return "Unknown custom emoji — copy it from Discord (right-click → Copy Emoji), don't type the word 'name'";
    }
    return "Message or channel not found — check the link and account access";
  }
  if (/unknown emoji/i.test(msg)) {
    return "Unknown custom emoji — copy from Discord (right-click → Copy Emoji)";
  }
  return discordErrorDetail(err);
}

function messageTargetNotFoundError(needsChannelResolve) {
  if (needsChannelResolve) {
    return "Message ID needs a channel — paste channel/message IDs together or fill in Channel ID below";
  }
  return "Could not parse that — paste a message ID, channel/message IDs, or a Discord jump link";
}

module.exports = {
  parseMessageLink,
  parseCustomEmojiInput,
  resolveMessageTarget,
  encodeReactionEmoji,
  resolveReactionEmoji,
  customEmojiResolutionError,
  encodeCustomEmoji,
  addReaction,
  fetchChannelMessage,
  formatMessagePreview,
  formatReactionError,
  messageTargetNotFoundError,
  sanitizeMessageInput,
};
