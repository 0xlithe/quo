"use strict";

const { matchLane } = require("./lanes");

const SPLYC_GUILD_ID = "1425554025071509656";
const DEFAULT_SERVER_NAME = "Splyc Clipping";
const DEFAULT_CHANNEL_PREFIX = "ticket-";

const DEFAULT_TICKET_LANES = [
  {
    id: "billing",
    label: "Billing",
    keywords: ["payment", "refund", "invoice", "charge", "subscription", "billing", "stripe", "paid", "price", "purchase"],
    channelPatterns: ["billing", "payment", "invoice"],
  },
  {
    id: "account",
    label: "Account",
    keywords: ["account", "login", "password", "username", "email", "verify", "verification", "ban", "banned", "role", "access", "profile"],
    channelPatterns: ["account", "login", "access"],
  },
  {
    id: "general",
    label: "General",
    keywords: ["help", "question", "support", "issue", "problem", "clip", "clipping", "how"],
    channelPatterns: ["general", "support", "ticket"],
  },
];

function normalizeTicketLanes(raw) {
  const fromTickets = raw?.tickets?.lanes;
  const lanes = Array.isArray(fromTickets) && fromTickets.length > 0 ? fromTickets : DEFAULT_TICKET_LANES;
  return lanes.map((l) => ({
    id: String(l.id || l.label || "general")
      .toLowerCase()
      .replace(/\s+/g, "-"),
    label: String(l.label || l.id || "General"),
    keywords: Array.isArray(l.keywords) ? l.keywords.map(String) : [],
    channelPatterns: Array.isArray(l.channelPatterns) ? l.channelPatterns.map(String) : [],
  }));
}

function classifyTicketLane({ content = "", channelName = "", messages = [] }, lanes) {
  const history = (messages || [])
    .slice(-8)
    .map((m) => m.content)
    .filter(Boolean)
    .join(" ");
  const lane = matchLane({ content: `${content} ${history}`.trim(), channelName: channelName || "" }, lanes);
  return { lane: lane.id, laneLabel: lane.label };
}

function normalizeSplycTicketsConfig(raw) {
  const tickets = raw?.tickets && typeof raw.tickets === "object" ? raw.tickets : {};
  const tt = raw?.ticketTool && typeof raw.ticketTool === "object" ? raw.ticketTool : {};
  return {
    guildId: String(tickets.guildId || tt.guildId || SPLYC_GUILD_ID).trim(),
    serverName: String(tickets.serverName || DEFAULT_SERVER_NAME).trim() || DEFAULT_SERVER_NAME,
    channelPrefix: String(tickets.channelPrefix || DEFAULT_CHANNEL_PREFIX).trim().toLowerCase() || DEFAULT_CHANNEL_PREFIX,
    lanes: normalizeTicketLanes(raw),
  };
}

function isTicketChannelName(name, prefix = DEFAULT_CHANNEL_PREFIX) {
  if (!name || typeof name !== "string") return false;
  return name.toLowerCase().startsWith(String(prefix).toLowerCase());
}

function isSplycTicketChannel({ guildId, name }, config) {
  if (!config?.guildId) return false;
  if (String(guildId) !== String(config.guildId)) return false;
  return isTicketChannelName(name, config.channelPrefix);
}

function filterSplycTickets(list, config) {
  if (!Array.isArray(list)) return [];
  return list.filter((t) => isSplycTicketChannel({ guildId: t.guildId, name: t.name }, config));
}

module.exports = {
  SPLYC_GUILD_ID,
  DEFAULT_SERVER_NAME,
  DEFAULT_CHANNEL_PREFIX,
  DEFAULT_TICKET_LANES,
  normalizeTicketLanes,
  classifyTicketLane,
  normalizeSplycTicketsConfig,
  isTicketChannelName,
  isSplycTicketChannel,
  filterSplycTickets,
};
