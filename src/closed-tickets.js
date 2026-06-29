"use strict";

const fs = require("fs");
const path = require("path");

class ClosedTicketStore {
  constructor(dataDir) {
    this.filePath = path.join(dataDir, "closed-tickets.json");
    /** @type {Map<string, object>} */
    this.tickets = new Map();
    this._load();
  }

  _load() {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
      if (!Array.isArray(raw)) return;
      raw.forEach((t) => {
        if (t && t.id) this.tickets.set(String(t.id), t);
      });
    } catch {
      /* ignore corrupt file */
    }
  }

  _save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const list = this.snapshot();
      fs.writeFileSync(this.filePath, JSON.stringify(list, null, 2) + "\n", "utf8");
    } catch {
      /* ignore */
    }
  }

  track(ticket) {
    if (!ticket || !ticket.id) return null;
    const id = String(ticket.id);
    const existing = this.tickets.get(id);
    const entry = {
      ...existing,
      ...ticket,
      messages: Array.isArray(ticket.messages) ? ticket.messages : existing?.messages || [],
      updatedAt: ticket.updatedAt || Date.now(),
    };
    this.tickets.set(id, entry);
    this._save();
    return entry;
  }

  appendMessage(ticketId, message) {
    if (!message?.content) return null;
    const id = String(ticketId);
    const t = this.tickets.get(id);
    if (!t) return null;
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
    this.tickets.set(id, t);
    this._save();
    return t;
  }

  archive(ticket, { reason = "closed" } = {}) {
    if (!ticket || !ticket.id) return null;
    const existing = this.tickets.get(String(ticket.id));
    const messages = mergeMessages(existing?.messages, ticket.messages);
    return this.track({
      ...existing,
      ...ticket,
      messages,
      status: "closed",
      closeReason: reason,
      closedAt: Date.now(),
    });
  }

  snapshot({ status } = {}) {
    let list = [...this.tickets.values()];
    if (status === "closed") list = list.filter((t) => t.status === "closed");
    else if (status === "open") list = list.filter((t) => t.status !== "closed");

    if (status === "closed") {
      return list.sort((a, b) => (b.closedAt || 0) - (a.closedAt || 0));
    }
    return list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  closedSnapshot() {
    return this.snapshot({ status: "closed" });
  }

  openSnapshot() {
    return this.snapshot({ status: "open" });
  }

  clear() {
    this.tickets.clear();
    this._save();
  }
}

function mergeMessages(cached, fetched) {
  const byId = new Map();
  for (const m of cached || []) {
    const key = m.messageId || `${m.timestamp}:${m.content?.slice(0, 40)}`;
    byId.set(key, m);
  }
  for (const m of fetched || []) {
    const key = m.messageId || `${m.timestamp}:${m.content?.slice(0, 40)}`;
    byId.set(key, m);
  }
  return [...byId.values()].sort((a, b) => a.timestamp - b.timestamp);
}

module.exports = { ClosedTicketStore, mergeMessages };
