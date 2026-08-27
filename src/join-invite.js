"use strict";

const { discordRequest } = require("./rest");

const INVITE_CODE_RE = /^[a-zA-Z0-9-]{2,256}$/;

/**
 * Parse discord.gg / discord.com/invite URLs and bare invite codes.
 */
function parseInviteCode(input) {
  const s = String(input || "").trim();
  if (!s) return null;
  const urlMatch = s.match(
    /(?:https?:\/\/)?(?:www\.)?(?:discord\.(?:gg|com\/invite)|discordapp\.com\/invite)\/([a-zA-Z0-9-]+)/i
  );
  if (urlMatch) return urlMatch[1];
  if (INVITE_CODE_RE.test(s)) return s;
  return null;
}

function encodeContextProperties(props) {
  return Buffer.from(JSON.stringify(props)).toString("base64");
}

function inviteGuildId(invite) {
  if (!invite || typeof invite !== "object") return null;
  return invite.guild?.id || invite.guild_id || null;
}

function inviteChannelId(invite) {
  if (!invite || typeof invite !== "object") return null;
  return invite.channel?.id || null;
}

function inviteChannelType(invite) {
  if (!invite || typeof invite !== "object") return 0;
  const t = invite.channel?.type;
  return typeof t === "number" ? t : 0;
}

/**
 * Context properties Discord expects when accepting an invite in the client.
 */
function buildAcceptInviteContext(invite) {
  const guildId = inviteGuildId(invite);
  const channelId = inviteChannelId(invite);
  const props = {
    location: "Accept Invite Page",
    location_guild_id: guildId ? String(guildId) : "0",
    location_channel_id: channelId ? String(channelId) : "0",
    location_channel_type: inviteChannelType(invite),
  };
  return encodeContextProperties(props);
}

function buildInviteReferer(invite) {
  const guildId = inviteGuildId(invite);
  const channelId = inviteChannelId(invite);
  if (guildId && channelId) {
    return `https://discord.com/channels/${guildId}/${channelId}`;
  }
  return "https://discord.com/channels/@me";
}

/**
 * Fetch invite metadata without joining (validates code + supplies context for accept).
 * Never send captcha headers here — a solved token must be used on the POST only.
 */
async function fetchInvitePreview(token, inviteInput, opts = {}) {
  const code = parseInviteCode(inviteInput);
  if (!code) throw new Error("invalid invite link or code");
  const previewOpts = { ...opts };
  delete previewOpts.captchaKey;
  delete previewOpts.captchaRqtoken;
  delete previewOpts.captchaSessionId;
  const data = await discordRequest(
    token,
    "GET",
    `/invites/${encodeURIComponent(code)}?with_counts=true&with_expiration=true`,
    null,
    previewOpts
  );
  return { code, invite: data };
}

function normalizeJoinResult(data, code) {
  const guild = data?.guild || {};
  const channel = data?.channel || {};
  return {
    code,
    inviteType: typeof data?.type === "number" ? data.type : 0,
    guildId: guild.id || data?.guild_id || null,
    guildName: guild.name || "Server",
    channelId: channel.id || null,
    channelName: channel.name || null,
    approximateMemberCount: data?.approximate_member_count ?? null,
    expiresAt: data?.expires_at || null,
  };
}

/**
 * Accept a guild / group DM invite with browser-like headers.
 * captchaOpts.discordSessionId = gateway session (not hCaptcha session).
 * captchaOpts.invitePreview = reuse GET result from an earlier account in the same batch.
 */
async function acceptGuildInvite(token, inviteInput, captchaOpts = {}) {
  const code = parseInviteCode(inviteInput);
  if (!code) throw new Error("invalid invite link or code");

  let invite = captchaOpts.invitePreview;
  if (!invite) {
    const preview = await fetchInvitePreview(token, inviteInput);
    invite = preview.invite;
  }

  if (invite?.expires_at) {
    const expires = Date.parse(invite.expires_at);
    if (!Number.isNaN(expires) && expires < Date.now()) {
      const err = new Error("invite has expired");
      err.code = "INVITE_EXPIRED";
      throw err;
    }
  }

  const body = {};
  if (captchaOpts.discordSessionId) {
    body.session_id = String(captchaOpts.discordSessionId);
  }

  const joinOpts = {
    captchaKey: captchaOpts.captchaKey,
    captchaRqtoken: captchaOpts.captchaRqtoken,
    captchaSessionId: captchaOpts.captchaSessionId,
    contextProperties: buildAcceptInviteContext(invite),
    referer: buildInviteReferer(invite),
    debugOptions: true,
  };

  const data = await discordRequest(
    token,
    "POST",
    `/invites/${encodeURIComponent(code)}`,
    body,
    joinOpts
  );

  return { ...normalizeJoinResult(data, code), invitePreview: invite };
}

/**
 * Map Discord / transport errors to short UI messages.
 */
function formatJoinError(err) {
  if (!err) return "Could not join server.";
  if (err.code === "INVITE_EXPIRED") return "This invite has expired.";
  if (err.kind === "captcha") return "CAPTCHA required — use Verify to continue.";
  if (err.kind === "quarantine") return "Account is rate-limited or quarantined.";

  const data = err.data;
  const apiCode = data?.code;
  const msg = String(err.message || "");
  const captchaKeys = Array.isArray(data?.captcha_key)
    ? data.captcha_key.filter((k) => typeof k === "string" && k.trim())
    : [];
  const captchaText = captchaKeys.join(" ");

  if (/update your app/i.test(captchaText) || /update your app/i.test(msg)) {
    return "Discord wants a newer client build — restart QuO and try again.";
  }
  if (apiCode === 10006 || /unknown invite/i.test(msg)) return "Invite invalid or expired.";
  if (apiCode === 30001 || /maximum number of guilds/i.test(msg)) {
    return "Account is in too many servers (Discord limit is 100).";
  }
  if (apiCode === 40007 || /banned/i.test(msg)) return "This account is banned from that server.";
  if (apiCode === 50013 || /missing access/i.test(msg)) return "Missing permission to join this server.";
  if (apiCode === 50009 || /explicit content/i.test(msg)) return "Cannot join — server has explicit content restrictions.";
  if (err.status === 429 || err.kind === "rate_limit") return "Rate limited — wait a moment and try again.";

  return msg || "Could not join server.";
}

module.exports = {
  parseInviteCode,
  fetchInvitePreview,
  acceptGuildInvite,
  normalizeJoinResult,
  formatJoinError,
  buildAcceptInviteContext,
  buildInviteReferer,
};
