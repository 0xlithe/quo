"use strict";

const EventEmitter = require("events");
const WebSocket = require("ws");
const { extractFromReady, parseLegacy } = require("./settings");
const { getIdentifyProperties } = require("./discord-client");

const GATEWAY_URL = "wss://gateway.discord.gg/?v=10&encoding=json";

// Gateway opcodes we care about
const OP = {
  DISPATCH: 0,
  HEARTBEAT: 1,
  IDENTIFY: 2,
  PRESENCE_UPDATE: 3,
  RESUME: 6,
  RECONNECT: 7,
  INVALID_SESSION: 9,
  HELLO: 10,
  HEARTBEAT_ACK: 11,
  // op 8 = REQUEST_GUILD_MEMBERS. User tokens can't use the bot-only
  // GET /guilds/:id/members REST endpoint (403 Missing Access), but op 8 over
  // the gateway returns the full member list (incl. offline) as
  // GUILD_MEMBERS_CHUNK dispatches.
  REQUEST_GUILD_MEMBERS: 8,
};

const VALID_STATUSES = ["online", "idle", "dnd", "invisible"];

/**
 * Discord user-account Gateway client: presence + message/thread monitoring.
 */
class PresenceClient extends EventEmitter {
  constructor(account, defaults = {}) {
    super();
    // Display name is grabbed from the account on READY; this is just a fallback.
    this.displayName = account.name || "Account";
    this.token = (account.token || "").trim();
    this.lane = account.lane || "general";

    // status can be online/idle/dnd/invisible, or "auto" to mirror whatever the
    // account itself is set to.
    const desired = account.status || defaults.status || "online";
    this.statusAuto = desired === "auto";
    this.status = this.statusAuto
      ? "online"
      : VALID_STATUSES.includes(desired)
      ? desired
      : "online";

    // Custom status text + emoji are read automatically from the account.
    this.customStatus = "";
    this.emoji = null;
    this.userId = null;

    this.ws = null;
    this.heartbeatInterval = null;
    this.heartbeatTimer = null;
    this.lastSeq = null;
    this.sessionId = null;
    this.resumeGatewayUrl = null;
    this.awaitingAck = false;

    this.reconnectAttempts = 0;
    this.stopped = false;
    this.connected = false;

    // guildId -> { memberCount } captured from READY/GUILD_CREATE, used to
    // validate membership before a member fetch.
    this.guildInfo = new Map();
    // guildId -> Map(emojiId -> name) from READY/GUILD_CREATE/GUILD_EMOJIS_UPDATE
    this.guildEmojis = new Map();
    // The single in-flight member fetch (if any), keyed by a nonce.
    this._memberFetch = null;
  }

  log(msg) {
    this.emit("log", msg);
  }

  start() {
    this.stopped = false;
    this._connect();
  }

  stop() {
    this.stopped = true;
    this._clearReconnectTimer();
    this._cleanupSocket(1000, "client stop");
  }

  _connect() {
    if (this.stopped) return;
    this._clearReconnectTimer();
    this._cleanupSocket(4000, "new connection");

    const url = this.resumeGatewayUrl
      ? `${this.resumeGatewayUrl}/?v=10&encoding=json`
      : GATEWAY_URL;

    this.log(`connecting${this.sessionId ? " (resume)" : ""}...`);

    try {
      this.ws = new WebSocket(url);
    } catch (err) {
      this.log(`failed to open socket: ${err.message}`);
      this._scheduleReconnect();
      return;
    }

    this.ws.on("open", () => {
      this.reconnectAttempts = 0;
    });

    this.ws.on("message", (data) => {
      let payload;
      try {
        payload = JSON.parse(data.toString());
      } catch {
        return;
      }
      this._handlePayload(payload);
    });

    this.ws.on("close", (code, reason) => {
      this.connected = false;
      this._stopHeartbeat();
      this.emit("status", "offline");
      this.log(`disconnected (code ${code}${reason ? ": " + reason.toString() : ""})`);

      // 4004 = auth failed (bad token). Don't hammer Discord with retries.
      if (code === 4004) {
        this.log("authentication failed — token is invalid. Not retrying.");
        this.emit("fatal", "invalid token");
        return;
      }

      // Codes that mean our session is gone; force a fresh identify.
      if ([4007, 4009, 4990].includes(code)) {
        this.sessionId = null;
        this.lastSeq = null;
        this.resumeGatewayUrl = null;
      }

      this._scheduleReconnect();
    });

    this.ws.on("error", (err) => {
      this.log(`socket error: ${err.message}`);
      // 'close' will follow and handle reconnect.
    });
  }

  _handlePayload(payload) {
    const { op, d, s, t } = payload;
    if (s != null) this.lastSeq = s;

    switch (op) {
      case OP.HELLO:
        this.heartbeatInterval = d.heartbeat_interval;
        this._startHeartbeat();
        if (this.sessionId && this.lastSeq != null) {
          this._resume();
        } else {
          this._identify();
        }
        break;

      case OP.HEARTBEAT:
        // Discord asked us to heartbeat immediately.
        this._sendHeartbeat();
        break;

      case OP.HEARTBEAT_ACK:
        this.awaitingAck = false;
        break;

      case OP.RECONNECT:
        this.log("server requested reconnect");
        this._cleanupSocket(4000, "reconnect requested");
        this._scheduleReconnect(true);
        break;

      case OP.INVALID_SESSION:
        this.log("session invalidated");
        // d === true means it's resumable
        if (d === true && this.sessionId) {
          setTimeout(() => this._resume(), 1500);
        } else {
          this.sessionId = null;
          this.lastSeq = null;
          setTimeout(() => this._identify(), 1500 + Math.random() * 3000);
        }
        break;

      case OP.DISPATCH:
        this._handleDispatch(t, d);
        break;

      default:
        break;
    }
  }

  _buildPresence() {
    const activities = [];
    if (this.customStatus || this.emoji) {
      const activity = {
        type: 4, // Custom Status
        name: "Custom Status",
        state: this.customStatus || null,
      };
      if (this.emoji) activity.emoji = this.emoji;
      activities.push(activity);
    }
    return {
      status: this.status,
      since: this.status === "idle" ? Date.now() : 0,
      activities,
      afk: this.status === "idle",
    };
  }

  _identify() {
    const identify = {
      op: OP.IDENTIFY,
      d: {
        token: this.token,
        capabilities: 16381,
        properties: getIdentifyProperties(),
        presence: this._buildPresence(),
        compress: false,
        client_state: {
          guild_versions: {},
        },
      },
    };
    this._send(identify);
  }

  _resume() {
    this.log("attempting resume...");
    this._send({
      op: OP.RESUME,
      d: {
        token: this.token,
        session_id: this.sessionId,
        seq: this.lastSeq,
      },
    });
  }

  _handleDispatch(t, d) {
    if (t === "READY") {
      this.sessionId = d.session_id;
      if (d.resume_gateway_url) this.resumeGatewayUrl = d.resume_gateway_url;
      this.connected = true;

      if (d.user) {
        this.userId = d.user.id;
        this.displayName = d.user.global_name || d.user.username || this.displayName;
      }

      // User accounts ship full guilds (with channels + member_count) right in
      // READY, so capture them here for channel naming and member fetching.
      if (Array.isArray(d.guilds)) {
        for (const g of d.guilds) this._captureGuild(g);
      }

      const settings = extractFromReady(d);
      if (settings.custom) {
        this.customStatus = settings.custom.text || "";
        this.emoji = settings.custom.emoji || null;
      }
      if (this.statusAuto && settings.status && VALID_STATUSES.includes(settings.status)) {
        this.status = settings.status;
      }

      const cs = this.customStatus ? ` "${this.customStatus}"` : "";
      this.log(`online as ${this.displayName} [${this.status}]${cs}`);
      this.emit("status", "online");
      this.emit("ready", d.user, this.displayName);
      this.updatePresence();
      return;
    }

    if (t === "RESUMED") {
      this.connected = true;
      this.log("session resumed");
      this.emit("status", "online");
      this.updatePresence();
      return;
    }

    if (t === "USER_UPDATE" && d) {
      if (d.id && this.userId && String(d.id) === String(this.userId)) {
        this.displayName = d.global_name || d.username || this.displayName;
        this.emit("userUpdate", d);
      }
      return;
    }

    if (t === "USER_SETTINGS_UPDATE" && d) {
      const settings = parseLegacy(d);
      if (settings.custom) {
        this.customStatus = settings.custom.text || "";
        this.emoji = settings.custom.emoji || null;
      }
      if (this.statusAuto && settings.status && VALID_STATUSES.includes(settings.status)) {
        this.status = settings.status;
      }
      this.emit("settingsUpdate", settings);
      return;
    }

    if (t === "MESSAGE_CREATE" && d) {
      this.emit("message", d);
      return;
    }

    if ((t === "THREAD_CREATE" || t === "THREAD_UPDATE") && d) {
      this.emit("thread", d);
      return;
    }

    if ((t === "CHANNEL_CREATE" || t === "CHANNEL_UPDATE") && d) {
      this.emit("channel", {
        id: d.id,
        name: d.name,
        type: d.type,
        parentId: d.parent_id,
        guildId: d.guild_id,
        created: t === "CHANNEL_CREATE",
      });
      return;
    }

    if (t === "GUILD_CREATE" && d) {
      this._captureGuild(d);
      return;
    }

    if (t === "GUILD_EMOJIS_UPDATE" && d) {
      this._cacheGuildEmojis(d.guild_id, d.emojis);
      return;
    }

    if (t === "GUILD_MEMBERS_CHUNK" && d) {
      this._onMembersChunk(d);
      return;
    }
  }

  _cacheGuildEmojis(guildId, emojis) {
    if (!guildId || !Array.isArray(emojis)) return;
    const map = new Map();
    for (const e of emojis) {
      if (e && e.id && e.name) map.set(String(e.id), e.name);
    }
    if (map.size) this.guildEmojis.set(String(guildId), map);
  }

  findGuildEmoji(guildId, emojiId) {
    const map = this.guildEmojis.get(String(guildId));
    return map ? map.get(String(emojiId)) || null : null;
  }

  /**
   * Cache a guild's channels (for naming) and its member count + membership.
   * Works for both READY's d.guilds entries (user accounts) and GUILD_CREATE
   * dispatches (bot-style).
   */
  _captureGuild(g) {
    if (!g || !g.id) return;
    if (Array.isArray(g.emojis)) this._cacheGuildEmojis(g.id, g.emojis);
    if (Array.isArray(g.channels)) {
      for (const ch of g.channels) {
        this.emit("channel", {
          id: ch.id,
          name: ch.name,
          type: ch.type,
          parentId: ch.parent_id,
          guildId: g.id,
        });
      }
    }
    this.guildInfo.set(String(g.id), {
      memberCount: typeof g.member_count === "number" ? g.member_count : 0,
    });
  }

  /** Push a fresh presence update without reconnecting. */
  updatePresence(overrides = {}) {
    if (overrides.status && VALID_STATUSES.includes(overrides.status)) {
      this.status = overrides.status;
    }
    if ("customStatus" in overrides) this.customStatus = overrides.customStatus;
    if ("emoji" in overrides) this.emoji = overrides.emoji;

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this._send({ op: OP.PRESENCE_UPDATE, d: this._buildPresence() });
    }
  }

  /**
   * Enumerate a guild's members via op 8 (REQUEST_GUILD_MEMBERS), the same path
   * the Discord client uses for user accounts. Returns [{ userId, username,
   * globalName, roles }]. Optionally filters to a single role.
   *
   * Discord returns members across one or more GUILD_MEMBERS_CHUNK dispatches;
   * we accumulate until the final chunk (or a safety timeout).
   */
  fetchGuildMembers(guildId, { roleId = null, timeoutMs = 15000 } = {}) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error("account is not connected"));
        return;
      }
      const gid = String(guildId);
      if (!this.guildInfo.has(gid)) {
        reject(new Error("account isn't a member of that server"));
        return;
      }

      const collected = new Map();
      const nonce = `qm-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
      const fetch = { guildId: gid, nonce, collected, roleId };
      this._memberFetch = fetch;

      const finish = () => {
        if (this._memberFetch !== fetch) return;
        this._memberFetch = null;
        clearTimeout(fetch.timer);
        let list = [...collected.values()];
        if (roleId) {
          list = list.filter((m) => Array.isArray(m.roles) && m.roles.includes(String(roleId)));
        }
        resolve(list);
      };

      fetch.finish = finish;
      fetch.timer = setTimeout(finish, timeoutMs);

      // query="" + limit=0 asks for every member in the guild.
      this._send({
        op: OP.REQUEST_GUILD_MEMBERS,
        d: { guild_id: [gid], query: "", limit: 0, presences: false, nonce },
      });
    });
  }

  _onMembersChunk(d) {
    const fetch = this._memberFetch;
    if (!fetch || String(d.guild_id) !== fetch.guildId) return;
    if (d.nonce && fetch.nonce && d.nonce !== fetch.nonce) return;

    for (const m of d.members || []) {
      const user = m && m.user;
      if (!user || !user.id || user.bot) continue;
      fetch.collected.set(user.id, {
        userId: user.id,
        username: user.username,
        globalName: user.global_name || user.username,
        roles: Array.isArray(m.roles) ? m.roles : [],
      });
    }

    // chunk_index is 0-based; the last chunk is chunk_count - 1.
    const count = typeof d.chunk_count === "number" ? d.chunk_count : 1;
    const index = typeof d.chunk_index === "number" ? d.chunk_index : 0;
    if (index >= count - 1) fetch.finish();
  }

  _startHeartbeat() {
    this._stopHeartbeat();
    // First heartbeat with jitter, per Discord's docs.
    const firstDelay = this.heartbeatInterval * Math.random();
    this.heartbeatTimer = setTimeout(() => {
      this._sendHeartbeat();
      this.heartbeatTimer = setInterval(() => this._sendHeartbeat(), this.heartbeatInterval);
    }, firstDelay);
  }

  _stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearTimeout(this.heartbeatTimer);
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.awaitingAck = false;
  }

  _sendHeartbeat() {
    // Zombie-connection check: if last heartbeat never got an ACK, reconnect.
    if (this.awaitingAck) {
      this.log("no heartbeat ACK — connection is a zombie, reconnecting");
      this._cleanupSocket(4000, "zombie connection");
      this._scheduleReconnect(true);
      return;
    }
    this.awaitingAck = true;
    this._send({ op: OP.HEARTBEAT, d: this.lastSeq });
  }

  _send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(obj));
      } catch (err) {
        this.log(`send failed: ${err.message}`);
      }
    }
  }

  _clearReconnectTimer() {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
  }

  _cleanupSocket(code = 1000, reason = "") {
    this._stopHeartbeat();
    const socket = this.ws;
    if (!socket) return;
    this.ws = null;

    // ws.abortHandshake emits 'error' on nextTick. removeAllListeners() first
    // turns that into an uncaught exception ("WebSocket was closed before the
    // connection was established") and crashes the main process.
    socket.removeAllListeners("open");
    socket.removeAllListeners("message");
    socket.removeAllListeners("close");
    socket.on("error", () => {});

    try {
      if (socket.readyState === WebSocket.OPEN) {
        socket.close(code, reason);
      } else {
        socket.terminate();
      }
    } catch {
      /* ignore */
    }
  }

  _scheduleReconnect(immediate = false) {
    if (this.stopped) return;
    this._cleanupSocket(4000, "reconnecting");
    this._clearReconnectTimer();

    this.reconnectAttempts += 1;
    const base = immediate ? 500 : Math.min(15000, 500 * 2 ** this.reconnectAttempts);
    const delay = Math.round(base + Math.random() * 500);
    this.log(`reconnecting in ${(delay / 1000).toFixed(1)}s`);
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      this._connect();
    }, delay);
  }
}

module.exports = { PresenceClient, VALID_STATUSES };
