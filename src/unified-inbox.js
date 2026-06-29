"use strict";

const fs = require("fs");
const path = require("path");
const { fetchDMChannels, fetchChannelMessages, sleep } = require("./rest");
const { triageEvent } = require("./triage");

const MAX_ENTRIES = 2000;
const HYDRATE_DELAY_MS = 400;

function entryKey(accountId, channelId) {
  return `${accountId}:${channelId}`;
}

function peerFromChannel(channel, selfUserId) {
  if (!channel) return { peerId: null, peerName: "Unknown", peerUsername: null, isGroup: false };
  if (channel.type === 3) {
    return {
      peerId: null,
      peerName: channel.name || "Group DM",
      peerUsername: null,
      isGroup: true,
    };
  }
  const recipients = Array.isArray(channel.recipients) ? channel.recipients : [];
  const peer = recipients.find((r) => r && String(r.id) !== String(selfUserId)) || recipients[0];
  if (!peer) return { peerId: null, peerName: "Direct message", peerUsername: null, isGroup: false };
  return {
    peerId: String(peer.id),
    peerName: peer.global_name || peer.username || "User",
    peerUsername: peer.username || null,
    isGroup: false,
  };
}

function classifyContent(content, channelName, lanes, triageRaw) {
  const result = triageEvent(
    {
      content: content || "",
      channelName: channelName || "",
      threadName: "",
      isDM: true,
      isThread: false,
      isMention: false,
      authorBot: false,
    },
    { lanes: lanes || [], triage: triageRaw }
  );
  return {
    lane: result.lane,
    laneLabel: result.laneLabel,
    priority: result.priority,
    tags: result.tags,
  };
}

class UnifiedInboxStore {
  constructor(dataDir) {
    this.filePath = path.join(dataDir, "unified-inbox.json");
    /** @type {Map<string, object>} */
    this.entries = new Map();
    this._load();
  }

  _load() {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
      if (!Array.isArray(raw)) return;
      raw.forEach((e) => {
        if (e && e.id) this.entries.set(String(e.id), e);
      });
    } catch {
      /* ignore */
    }
  }

  _save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.snapshot(), null, 2) + "\n", "utf8");
    } catch {
      /* ignore */
    }
  }

  _upsert(id, patch) {
    const existing = this.entries.get(id);
    const now = Date.now();
    const entry = {
      id,
      channelId: patch.channelId ?? existing?.channelId,
      accountId: patch.accountId ?? existing?.accountId,
      accountLabel: patch.accountLabel ?? existing?.accountLabel ?? "Account",
      peerId: patch.peerId ?? existing?.peerId ?? null,
      peerName: patch.peerName ?? existing?.peerName ?? "Unknown",
      peerUsername: patch.peerUsername ?? existing?.peerUsername ?? null,
      isGroup: patch.isGroup ?? existing?.isGroup ?? false,
      lastMessage: patch.lastMessage ?? existing?.lastMessage ?? "",
      lastMessageAt: patch.lastMessageAt ?? existing?.lastMessageAt ?? now,
      lane: patch.lane ?? existing?.lane ?? "general",
      laneLabel: patch.laneLabel ?? existing?.laneLabel ?? "General",
      priority: patch.priority ?? existing?.priority ?? "normal",
      tags: patch.tags ?? existing?.tags ?? [],
      read: patch.read ?? existing?.read ?? false,
      readAt: patch.readAt ?? existing?.readAt ?? 0,
      lastMessageInbound: patch.lastMessageInbound ?? existing?.lastMessageInbound ?? true,
    };
    this.entries.set(id, entry);
    while (this.entries.size > MAX_ENTRIES) {
      const oldest = this.snapshot().pop();
      if (oldest) this.entries.delete(oldest.id);
      else break;
    }
    return entry;
  }

  ingestMessage(slot, message, { lanes, triage, triageResult } = {}) {
    if (!message || !message.channel_id) return null;
    if (message.guild_id != null) return null;

    const channelId = String(message.channel_id);
    const id = entryKey(slot.id, channelId);
    const author = message.author || {};
    const content = String(message.content || "").trim();
    const inbound = author.id && String(author.id) !== String(slot.client.userId);
    const channelName = message.channel?.name || "";

    const classified =
      triageResult && triageResult.lane
        ? {
            lane: triageResult.lane,
            laneLabel: triageResult.laneLabel,
            priority: triageResult.priority,
            tags: triageResult.tags,
          }
        : classifyContent(content, channelName, lanes, triage);

    const ts = message.timestamp ? Date.parse(message.timestamp) : Date.now();
    const existing = this.entries.get(id);
    let peerName = existing?.peerName || "Direct message";
    let peerId = existing?.peerId ?? null;
    let peerUsername = existing?.peerUsername ?? null;
    let isGroup = existing?.isGroup ?? false;

    if (inbound && author.id) {
      peerId = String(author.id);
      peerName = author.global_name || author.username || peerName;
      peerUsername = author.username || peerUsername;
    }

    const entry = this._upsert(id, {
      channelId,
      accountId: slot.id,
      accountLabel: slot.label,
      peerId,
      peerName,
      peerUsername,
      isGroup,
      lastMessage: content || existing?.lastMessage || "(attachment or embed)",
      lastMessageAt: ts,
      lane: classified.lane,
      laneLabel: classified.laneLabel,
      priority: classified.priority,
      tags: classified.tags,
      read: inbound ? false : existing?.read ?? true,
      readAt: inbound ? 0 : existing?.readAt ?? ts,
      lastMessageInbound: inbound,
    });
    this._save();
    return entry;
  }

  ingestChannel(slot, channel, lastMessage, { lanes, triage } = {}) {
    if (!channel || !channel.id) return null;
    const channelId = String(channel.id);
    const id = entryKey(slot.id, channelId);
    const peer = peerFromChannel(channel, slot.client.userId);
    const content = lastMessage?.content || "";
    const classified = classifyContent(content, peer.peerName, lanes, triage);
    const ts = lastMessage?.timestamp
      ? Date.parse(lastMessage.timestamp)
      : channel.last_message_id
        ? Date.now()
        : 0;
    const existing = this.entries.get(id);

    return this._upsert(id, {
      channelId,
      accountId: slot.id,
      accountLabel: slot.label,
      peerId: peer.peerId,
      peerName: peer.peerName,
      peerUsername: peer.peerUsername,
      isGroup: peer.isGroup,
      lastMessage: content || existing?.lastMessage || "",
      lastMessageAt: ts || existing?.lastMessageAt || 0,
      lane: classified.lane,
      laneLabel: classified.laneLabel,
      priority: classified.priority,
      tags: classified.tags,
      read: existing?.read ?? true,
      readAt: existing?.readAt ?? 0,
    });
  }

  async syncAccount(slot, { lanes, triage } = {}) {
    if (!slot?.client?.token) return 0;
    const token = slot.client.token;
    let channels = [];
    try {
      channels = await fetchDMChannels(token);
    } catch {
      return 0;
    }

    let count = 0;
    for (const ch of channels) {
      this.ingestChannel(slot, ch, null, { lanes, triage });
      count += 1;
    }

    for (const ch of channels) {
      try {
        const msgs = await fetchChannelMessages(token, ch.id, 1);
        const last = msgs[msgs.length - 1];
        if (last) {
          const classified = classifyContent(
            last.content,
            peerFromChannel(ch, slot.client.userId).peerName,
            lanes,
            triage
          );
          const id = entryKey(slot.id, ch.id);
          const existing = this.entries.get(id);
          const inbound = last.authorId && String(last.authorId) !== String(slot.client.userId);
          this._upsert(id, {
            lastMessage: last.content || "(attachment or embed)",
            lastMessageAt: last.timestamp,
            lane: classified.lane,
            laneLabel: classified.laneLabel,
            priority: classified.priority,
            tags: classified.tags,
            read: inbound
              ? existing?.read === true && (existing.readAt || 0) >= last.timestamp
              : existing?.read ?? true,
            lastMessageInbound: inbound,
          });
        }
      } catch {
        /* skip channel */
      }
      await sleep(HYDRATE_DELAY_MS);
    }

    this._save();
    return count;
  }

  async syncAll(managed, config = {}) {
    const lanes = config.lanes || [];
    const triage = config.triage || {};
    for (const slot of managed) {
      if (slot.state !== "online") continue;
      await this.syncAccount(slot, { lanes, triage });
    }
    this._save();
    return this.snapshot();
  }

  markRead(id) {
    const e = this.entries.get(String(id));
    if (!e) return null;
    e.read = true;
    e.readAt = e.lastMessageAt || Date.now();
    this._save();
    return e;
  }

  markAllRead(accountId = null) {
    this.entries.forEach((e) => {
      if (accountId != null && e.accountId !== accountId) return;
      e.read = true;
      e.readAt = e.lastMessageAt || Date.now();
    });
    this._save();
  }

  propagateAccountLabel(accountId, label) {
    if (!label) return 0;
    let updated = 0;
    for (const e of this.entries.values()) {
      if (e && e.accountId === accountId && e.accountLabel !== label) {
        e.accountLabel = label;
        updated += 1;
      }
    }
    if (updated > 0) this._save();
    return updated;
  }

  removeForAccount(accountId) {
    let removed = 0;
    for (const [id, e] of this.entries) {
      if (e && e.accountId === accountId) {
        this.entries.delete(id);
        removed += 1;
      }
    }
    if (removed > 0) this._save();
    return removed;
  }

  unreadCount() {
    let n = 0;
    this.entries.forEach((e) => {
      if (!e.read) n += 1;
    });
    return n;
  }

  snapshot() {
    return [...this.entries.values()].sort((a, b) => (b.lastMessageAt || 0) - (a.lastMessageAt || 0));
  }
}

module.exports = { UnifiedInboxStore, classifyContent, entryKey };
