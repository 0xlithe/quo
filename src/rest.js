"use strict";

const API = "https://discord.com/api/v10";

/** Match gateway identify properties so REST and presence look like the same client. */
const CLIENT_BUILD_NUMBER = 300000;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function buildSuperProperties() {
  const props = {
    os: "Windows",
    browser: "Chrome",
    device: "",
    system_locale: "en-US",
    browser_user_agent: USER_AGENT,
    browser_version: "125.0.0.0",
    os_version: "10",
    referrer: "",
    referring_domain: "",
    referrer_current: "",
    referring_domain_current: "",
    release_channel: "stable",
    client_build_number: CLIENT_BUILD_NUMBER,
    client_event_source: null,
  };
  return Buffer.from(JSON.stringify(props)).toString("base64");
}

function buildDiscordHeaders(token, opts = {}) {
  const headers = {
    Authorization: token,
    Accept: "*/*",
    "Accept-Language": "en-US,en;q=0.9",
    Origin: "https://discord.com",
    Referer: opts.referer || "https://discord.com/channels/@me",
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Site": "same-origin",
    "User-Agent": USER_AGENT,
    "X-Discord-Locale": "en-US",
    "X-Super-Properties": buildSuperProperties(),
    ...buildCaptchaHeaders(opts),
  };
  if (opts.debugOptions) headers["X-Debug-Options"] = "bugReporterEnabled";
  if (opts.contextProperties) {
    headers["X-Context-Properties"] =
      typeof opts.contextProperties === "string"
        ? opts.contextProperties
        : Buffer.from(JSON.stringify(opts.contextProperties)).toString("base64");
  }
  return headers;
}

function formatCaptchaRejectReason(data) {
  if (!data || typeof data !== "object") return "invalid-response";
  const keys = data.captcha_key;
  if (Array.isArray(keys) && keys.length) return keys.join(", ");
  return "invalid-response";
}

function extractCaptchaChallenge(data) {
  if (!data || typeof data !== "object") return null;
  if (!("captcha_key" in data) && !("captcha_sitekey" in data)) return null;
  return {
    sitekey: data.captcha_sitekey || null,
    rqdata: data.captcha_rqdata || null,
    rqtoken: data.captcha_rqtoken || null,
    sessionId: data.captcha_session_id || null,
    invisible: Boolean(data.should_serve_invisible),
    service: data.captcha_service || "hcaptcha",
  };
}

function isCaptcha(data) {
  return extractCaptchaChallenge(data) !== null;
}

function isQuarantine(data, status, message) {
  const m = (message || "").toLowerCase();
  const body = JSON.stringify(data || "").toLowerCase();
  if (status === 403 && /quarantine|spam|abusive|blocked/i.test(m + body)) return true;
  if (/quarantine|anti-spam|cannot send messages to this user/i.test(m)) return true;
  return false;
}

function classifyError(err) {
  const status = err.status || 0;
  const data = err.data;
  const message = err.message || "";
  if (isCaptcha(data)) return "captcha";
  if (isQuarantine(data, status, message)) return "quarantine";
  if (status === 429) return "rate_limit";
  return "normal";
}

function buildCaptchaHeaders(opts = {}) {
  const headers = {};
  if (!opts.captchaKey) return headers;
  headers["X-Captcha-Key"] = String(opts.captchaKey);
  if (opts.captchaRqtoken) headers["X-Captcha-Rqtoken"] = String(opts.captchaRqtoken);
  if (opts.captchaSessionId) headers["X-Captcha-Session-Id"] = String(opts.captchaSessionId);
  // rqdata is only passed into the hCaptcha widget — Discord retry uses Key + Rqtoken + Session-Id.
  return headers;
}

/**
 * Discord REST client for user tokens. Pass captchaKey (+ rqtoken/sessionId)
 * in opts to retry after the user solves an hCaptcha challenge.
 */
async function discordRequest(token, method, path, body, opts = {}) {
  const headers = buildDiscordHeaders(token, opts);
  const hasBody = body != null;
  if (hasBody) headers["Content-Type"] = "application/json";

  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: hasBody ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }

  if (res.status === 429 && !opts.noRetry) {
    const retry = (data && data.retry_after ? data.retry_after : 1) * 1000;
    await sleep(retry + 200);
    return discordRequest(token, method, path, body, opts);
  }

  if (!res.ok) {
    const msg = (data && data.message) || res.statusText || "request failed";
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    err.kind = classifyError(err);
    err.captchaChallenge = extractCaptchaChallenge(data);
    throw err;
  }

  return data;
}

async function fetchUser(token, userId) {
  return discordRequest(token, "GET", `/users/${userId}`);
}

async function setStatusSetting(token, status) {
  return discordRequest(token, "PATCH", "/users/@me/settings", { status: String(status) });
}

async function openDM(token, userId, captchaOpts = {}) {
  return discordRequest(
    token,
    "POST",
    "/users/@me/channels",
    { recipient_id: String(userId) },
    captchaOpts
  );
}

async function sendMessage(token, channelId, content, captchaOpts = {}) {
  return discordRequest(
    token,
    "POST",
    `/channels/${channelId}/messages`,
    { content: String(content) },
    captchaOpts
  );
}

async function fetchChannelMessages(token, channelId, limit = 50) {
  const cap = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const data = await discordRequest(token, "GET", `/channels/${channelId}/messages?limit=${cap}`);
  if (!Array.isArray(data)) return [];
  return data
    .map((m) => ({
      messageId: m.id,
      content: String(m.content || "").slice(0, 2000),
      authorId: m.author?.id || null,
      authorName: (m.author && (m.author.global_name || m.author.username)) || null,
      timestamp: m.timestamp ? Date.parse(m.timestamp) : Date.now(),
    }))
    .reverse();
}

/** Full message objects (includes reactions) for emoji lookup. */
async function fetchRecentChannelMessages(token, channelId, limit = 100) {
  const cap = Math.min(Math.max(Number(limit) || 100, 1), 100);
  const data = await discordRequest(token, "GET", `/channels/${channelId}/messages?limit=${cap}`);
  return Array.isArray(data) ? data : [];
}

async function fetchChannel(token, channelId, opts = {}) {
  return discordRequest(token, "GET", `/channels/${channelId}`, null, opts);
}

async function fetchGuildChannels(token, guildId, opts = {}) {
  const data = await discordRequest(token, "GET", `/guilds/${guildId}/channels`, null, opts);
  return Array.isArray(data) ? data : [];
}

async function fetchChannelMessage(token, channelId, messageId, opts = {}) {
  const guildId = opts.guildId || "@me";
  return discordRequest(token, "GET", `/channels/${channelId}/messages/${messageId}`, null, {
    ...opts,
    referer: opts.referer || `https://discord.com/channels/${guildId}/${channelId}/${messageId}`,
  });
}

async function addReaction(token, channelId, messageId, emojiEncoded, captchaOpts = {}) {
  const guildId = captchaOpts.guildId || "@me";
  return discordRequest(
    token,
    "PUT",
    `/channels/${channelId}/messages/${messageId}/reactions/${emojiEncoded}/@me`,
    null,
    {
      ...captchaOpts,
      referer: captchaOpts.referer || `https://discord.com/channels/${guildId}/${channelId}/${messageId}`,
    }
  );
}

async function sendDM(token, userId, content, captchaOpts = {}) {
  const ch = await openDM(token, userId, captchaOpts);
  return sendMessage(token, ch.id, content, captchaOpts);
}

async function fetchDMChannels(token) {
  const data = await discordRequest(token, "GET", "/users/@me/channels");
  if (!Array.isArray(data)) return [];
  return data.filter((ch) => ch && (ch.type === 1 || ch.type === 3));
}

async function getInvite(token, code, captchaOpts = {}) {
  return discordRequest(
    token,
    "GET",
    `/invites/${encodeURIComponent(code)}?with_counts=true&with_expiration=true`,
    null,
    captchaOpts
  );
}

/** @deprecated Use acceptGuildInvite from join-invite.js */
async function joinInvite(token, code, captchaOpts = {}) {
  return discordRequest(token, "POST", `/invites/${encodeURIComponent(code)}`, {}, captchaOpts);
}

module.exports = {
  discordRequest,
  openDM,
  sendMessage,
  sendDM,
  fetchUser,
  setStatusSetting,
  fetchChannelMessages,
  fetchRecentChannelMessages,
  fetchChannel,
  fetchGuildChannels,
  fetchChannelMessage,
  addReaction,
  fetchDMChannels,
  getInvite,
  joinInvite,
  sleep,
  API,
  classifyError,
  isCaptcha,
  isQuarantine,
  extractCaptchaChallenge,
  buildCaptchaHeaders,
  buildDiscordHeaders,
  formatCaptchaRejectReason,
  USER_AGENT,
  CLIENT_BUILD_NUMBER,
};
