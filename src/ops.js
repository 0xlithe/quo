"use strict";

const { triageEvent } = require("./triage");
const { normalizeLanes, assignAccountForLane, laneById } = require("./lanes");
const { AlertStore, TicketStore } = require("./alerts");
const { normalizeSplycTicketsConfig, isSplycTicketChannel, filterSplycTickets, classifyTicketLane } = require("./splyc-tickets");

/**
 * Central ops hub: gateway events → triage → alerts + tickets.
 */
class OpsHub {
  constructor() {
    this.alertStore = new AlertStore();
    this.ticketStore = new TicketStore();
    this.lanes = normalizeLanes(null);
    this.triageConfig = {};
    this.ticketsConfig = normalizeSplycTicketsConfig(null);
    this.ticketLanes = this.ticketsConfig.lanes;
    /** @type {Map<string, { name: string, type: number, parentId?: string }>} */
    this.channels = new Map();
    this.onAlerts = null;
    this.onTickets = null;
    this.onOptIn = null;
    this.ticketHistory = null;
  }

  setTicketHistory(store) {
    this.ticketHistory = store;
  }

  _persistTicket(channelId) {
    if (!this.ticketHistory) return;
    const ticket = this.ticketStore.tickets.get(String(channelId));
    if (ticket) this.ticketHistory.track(ticket);
  }

  _classifyTicket({ content = "", channelName = "", messages = [] }) {
    return classifyTicketLane({ content, channelName, messages }, this.ticketLanes);
  }

  setOptInHandler(fn) {
    this.onOptIn = fn;
  }

  configure(config) {
    this.lanes = normalizeLanes(config.lanes);
    this.triageConfig = config.triage || {};
    this.ticketsConfig = normalizeSplycTicketsConfig(config);
    this.ticketLanes = this.ticketsConfig.lanes;
    if (config.triage && config.triage.dedupeSeconds) {
      this.alertStore.setDedupe(config.triage.dedupeSeconds);
    }
  }

  ticketsSnapshot() {
    return filterSplycTickets(this.ticketStore.snapshot(), this.ticketsConfig);
  }

  setBroadcasters({ onAlerts, onTickets }) {
    this.onAlerts = onAlerts;
    this.onTickets = onTickets;
  }

  cacheChannel(id, meta) {
    if (!id) return;
    const prev = this.channels.get(String(id));
    this.channels.set(String(id), {
      name: meta.name || prev?.name || "",
      type: meta.type ?? prev?.type ?? 0,
      parentId: meta.parentId || prev?.parentId,
      guildId: meta.guildId || prev?.guildId || null,
    });
  }

  channelName(id) {
    return this.channels.get(String(id))?.name || "";
  }

  isDM(channelId) {
    const ch = this.channels.get(String(channelId));
    return ch && ch.type === 1;
  }

  isThread(channelId) {
    const ch = this.channels.get(String(channelId));
    return ch && (ch.type === 10 || ch.type === 11 || ch.type === 12);
  }

  handleChannel(slot, ch) {
    if (!ch || !ch.id) return null;
    this.cacheChannel(ch.id, {
      name: ch.name,
      type: ch.type,
      parentId: ch.parentId,
      guildId: ch.guildId || null,
    });

    const channelMeta = { guildId: ch.guildId, name: ch.name || this.channelName(ch.id) };
    if (!isSplycTicketChannel(channelMeta, this.ticketsConfig)) return null;
    if (ch.type != null && ch.type !== 0) return null;

    const channelId = String(ch.id);
    const existing = this.ticketStore.tickets.get(channelId);
    if (existing) {
      if (ch.name && ch.name !== existing.name) {
        this.ticketStore.upsert({ ...existing, name: ch.name });
        if (this.onTickets) this.onTickets(this.ticketsSnapshot());
        this._persistTicket(channelId);
      }
      return existing;
    }

    if (ch.created !== true) return null;

    const classified = this._classifyTicket({ channelName: ch.name || channelId });
    const ticket = this.ticketStore.upsert({
      id: channelId,
      channelId,
      guildId: ch.guildId || null,
      name: ch.name || channelId,
      lane: classified.lane,
      laneLabel: classified.laneLabel,
      priority: "normal",
      lastMessage: "New ticket channel",
      sourceAccountId: slot.id,
      status: "open",
      tags: [],
    });

    const { alert, duplicate } = this.alertStore.add({
      type: "ticket",
      accountId: slot.id,
      accountLabel: slot.label,
      lane: classified.lane,
      laneLabel: classified.laneLabel,
      priority: "normal",
      title: `New ticket · ${ch.name || channelId}`,
      body: ch.name || "Ticket channel opened",
      channelId,
      guildId: ch.guildId || null,
      ticketId: ticket.id,
    });

    if (this.onTickets) this.onTickets(this.ticketsSnapshot());
    if (!duplicate && this.onAlerts) this.onAlerts(this.alertStore.snapshot(), this.alertStore.unreadCount());
    this._persistTicket(channelId);
    return { ticket, alert };
  }

  handleMessage(slot, d, userId) {
    if (!d || !d.channel_id) return null;
    const author = d.author || {};
    if (author.id === userId) return null;

    const channelId = String(d.channel_id);
    const isDM = d.guild_id == null;
    const isThread = !isDM && this.isThread(channelId);

    if (isDM && author.id) {
      this.onOptIn?.({
        userId: author.id,
        username: author.username,
        globalName: author.global_name,
        sourceAccountId: slot.id,
        reason: "dm",
      });
    }

    const channelName = this.channelName(channelId);
    const mentions = Array.isArray(d.mentions) ? d.mentions : [];
    const isMention = userId && mentions.some((m) => m.id === userId);

    const ctx = {
      content: d.content || "",
      channelName,
      threadName: isThread ? channelName : "",
      isDM,
      isThread,
      isMention,
      authorBot: !!author.bot,
    };

    const config = { lanes: this.lanes, triage: this.triageConfig };
    const result = triageEvent(ctx, config);
    if (result.skip) return null;

    const isSplycTicket =
      !isDM &&
      !isThread &&
      isSplycTicketChannel({ guildId: d.guild_id, name: channelName }, this.ticketsConfig);

    let ticket = null;

    if (isSplycTicket) {
      const hadExisting = this.ticketStore.tickets.has(channelId);
      const existing = this.ticketStore.tickets.get(channelId);
      const text = (d.content || "").trim();
      const pendingMessages = existing?.messages || [];
      const classified = this._classifyTicket({
        content: text,
        channelName: channelName || existing?.name || "",
        messages: pendingMessages,
      });
      ticket = this.ticketStore.upsert({
        id: channelId,
        channelId,
        guildId: d.guild_id || null,
        name: channelName || existing?.name || "Ticket",
        lane: classified.lane,
        laneLabel: classified.laneLabel,
        priority: result.priority,
        lastMessage: text.slice(0, 160) || existing?.lastMessage || "New activity",
        authorName: author.global_name || author.username || null,
        tags: result.tags,
        sourceAccountId: slot.id,
        status: existing?.status || "open",
        messages: existing?.messages,
      });
      if (text) {
        this.ticketStore.appendMessage(channelId, {
          messageId: d.id,
          content: text,
          authorName: author.global_name || author.username || null,
          timestamp: d.timestamp ? Date.parse(d.timestamp) : Date.now(),
        });
        const updated = this.ticketStore.tickets.get(channelId);
        if (updated) {
          const refined = this._classifyTicket({
            content: text,
            channelName: channelName || updated.name,
            messages: updated.messages,
          });
          if (refined.lane !== updated.lane) {
            this.ticketStore.upsert({ ...updated, lane: refined.lane, laneLabel: refined.laneLabel });
          }
        }
      }
      if (!hadExisting || text) {
        if (this.onTickets) this.onTickets(this.ticketsSnapshot());
      }
      this._persistTicket(channelId);
    }

    const titleParts = [];
    if (result.type === "dm") titleParts.push("Direct message");
    else if (result.type === "mention") titleParts.push("Mention");
    else if (isSplycTicket) titleParts.push("Ticket");
    else if (isThread) titleParts.push("Thread");
    else titleParts.push("Message");

    const { alert, duplicate } = this.alertStore.add({
      type: result.type,
      accountId: slot.id,
      accountLabel: slot.label,
      lane: result.lane,
      laneLabel: result.laneLabel,
      priority: result.priority,
      title: `${titleParts[0]} · ${result.laneLabel}`,
      body: result.summary,
      channelId,
      guildId: d.guild_id || null,
      ticketId: ticket ? ticket.id : null,
      authorId: author.id || null,
      authorName: author.global_name || author.username || null,
    });

    if (!duplicate && this.onAlerts) this.onAlerts(this.alertStore.snapshot(), this.alertStore.unreadCount());
    return { triage: result, alert, ticket };
  }

  handleThread(slot, d) {
    if (!d || !d.id) return null;
    const channelId = String(d.id);
    this.cacheChannel(channelId, {
      name: d.name || "",
      type: d.type || 11,
      parentId: d.parent_id,
      guildId: d.guild_id || null,
    });

    const config = { lanes: this.lanes, triage: this.triageConfig };
    const result = triageEvent(
      {
        content: d.name || "",
        channelName: this.channelName(d.parent_id) || "",
        threadName: d.name || "",
        isThread: true,
        isDM: false,
        authorBot: false,
      },
      config
    );

    const { alert, duplicate } = this.alertStore.add({
      type: "thread",
      accountId: slot.id,
      accountLabel: slot.label,
      lane: result.lane,
      laneLabel: result.laneLabel,
      priority: result.priority,
      title: `New thread · ${result.laneLabel}`,
      body: d.name || "Thread opened",
      channelId,
      guildId: d.guild_id || null,
      ticketId: null,
    });

    if (!duplicate && this.onAlerts) this.onAlerts(this.alertStore.snapshot(), this.alertStore.unreadCount());
    return { triage: result, alert };
  }

  assignTicket(ticketId, managed) {
    const t = this.ticketStore.tickets.get(ticketId);
    if (!t) return null;
    const lane = laneById(this.lanes, t.lane);
    const slot = assignAccountForLane(lane.id, managed);
    if (!slot) return t;
    return this.ticketStore.assign(ticketId, slot.id, slot.label);
  }
}

module.exports = { OpsHub };
