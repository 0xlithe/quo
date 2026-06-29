"use strict";

const MAX_ALERTS = 2000;

class AlertStore {
  constructor() {
    /** @type {Map<string, object>} */
    this.alerts = new Map();
    this.dedupeSeconds = 60;
  }

  setDedupe(seconds) {
    this.dedupeSeconds = Math.max(5, Number(seconds) || 60);
  }

  _key(a) {
    return `${a.accountId}:${a.type}:${a.channelId || ""}:${a.ticketId || ""}:${(a.body || "").slice(0, 80)}`;
  }

  add(payload) {
    const now = Date.now();
    const id = payload.id || `a_${now}_${Math.random().toString(36).slice(2, 8)}`;
    const alert = {
      id,
      type: payload.type || "message",
      accountId: payload.accountId,
      accountLabel: payload.accountLabel || "Account",
      lane: payload.lane || "general",
      laneLabel: payload.laneLabel || "General",
      priority: payload.priority || "normal",
      title: payload.title || "Alert",
      body: payload.body || "",
      channelId: payload.channelId || null,
      guildId: payload.guildId || null,
      ticketId: payload.ticketId || null,
      authorId: payload.authorId || null,
      authorName: payload.authorName || null,
      read: false,
      timestamp: payload.timestamp || now,
    };

    // Dedupe recent similar alerts
    for (const existing of this.alerts.values()) {
      if (this._key(existing) === this._key(alert)) {
        if (now - existing.timestamp < this.dedupeSeconds * 1000) {
          existing.timestamp = now;
          existing.body = alert.body;
          existing.priority = alert.priority;
          return { alert: existing, duplicate: true };
        }
      }
    }

    this.alerts.set(id, alert);
    while (this.alerts.size > MAX_ALERTS) {
      const first = this.alerts.keys().next().value;
      this.alerts.delete(first);
    }
    return { alert, duplicate: false };
  }

  markRead(id) {
    const a = this.alerts.get(id);
    if (a) a.read = true;
    return !!a;
  }

  markAllRead() {
    this.alerts.forEach((a) => {
      a.read = true;
    });
  }

  clearRead() {
    for (const [id, a] of this.alerts) {
      if (a.read) this.alerts.delete(id);
    }
  }

  clearAll() {
    this.alerts.clear();
  }

  snapshot() {
    return [...this.alerts.values()].sort((a, b) => b.timestamp - a.timestamp);
  }

  unreadCount() {
    let n = 0;
    this.alerts.forEach((a) => {
      if (!a.read) n += 1;
    });
    return n;
  }
}

class TicketStore {
  constructor() {
    /** @type {Map<string, object>} */
    this.tickets = new Map();
  }

  upsert(payload) {
    const id = payload.id || payload.channelId;
    if (!id) return null;
    const existing = this.tickets.get(id);
    const now = Date.now();
    const ticket = {
      id,
      channelId: payload.channelId || id,
      guildId: payload.guildId || null,
      name: payload.name || existing?.name || "Ticket",
      lane: payload.lane || existing?.lane || "general",
      laneLabel: payload.laneLabel || existing?.laneLabel || "General",
      priority: payload.priority || existing?.priority || "normal",
      assignedAccountId: payload.assignedAccountId ?? existing?.assignedAccountId ?? null,
      assignedLabel: payload.assignedLabel ?? existing?.assignedLabel ?? null,
      status: payload.status || existing?.status || "open",
      lastMessage: payload.lastMessage ?? existing?.lastMessage ?? "",
      authorName: payload.authorName ?? existing?.authorName ?? null,
      tags: payload.tags || existing?.tags || [],
      sourceAccountId: payload.sourceAccountId ?? existing?.sourceAccountId ?? null,
      messages: payload.messages ?? existing?.messages ?? [],
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    this.tickets.set(id, ticket);
    return ticket;
  }

  appendMessage(id, message) {
    const t = this.tickets.get(String(id));
    if (!t || !message?.content) return null;
    if (!Array.isArray(t.messages)) t.messages = [];
    const entry = {
      messageId: message.messageId || null,
      content: String(message.content).slice(0, 2000),
      authorName: message.authorName || null,
      timestamp: message.timestamp || Date.now(),
    };
    if (entry.messageId && t.messages.some((m) => m.messageId === entry.messageId)) return t;
    t.messages.push(entry);
    t.updatedAt = Date.now();
    return t;
  }

  assign(id, accountId, accountLabel) {
    const t = this.tickets.get(id);
    if (!t) return null;
    t.assignedAccountId = accountId;
    t.assignedLabel = accountLabel;
    t.status = "assigned";
    t.updatedAt = Date.now();
    return t;
  }

  setStatus(id, status) {
    const t = this.tickets.get(id);
    if (!t) return null;
    t.status = status;
    t.updatedAt = Date.now();
    return t;
  }

  remove(id) {
    return this.tickets.delete(String(id));
  }

  snapshot() {
    return [...this.tickets.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  openCount() {
    let n = 0;
    this.tickets.forEach((t) => {
      if (t.status === "open" || t.status === "assigned") n += 1;
    });
    return n;
  }
}

module.exports = { AlertStore, TicketStore, MAX_ALERTS };
