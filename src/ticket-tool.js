"use strict";

const { sendMessage } = require("./rest");

const DEFAULT_CLOSE = "$close";
const DEFAULT_DELETE = "$delete";

function normalizeTicketToolConfig(raw) {
  const tt = raw && raw.ticketTool && typeof raw.ticketTool === "object" ? raw.ticketTool : {};
  return {
    enabled: tt.enabled === true,
    panelChannelId: tt.panelChannelId ? String(tt.panelChannelId) : null,
    closeCommand: String(tt.closeCommand || DEFAULT_CLOSE).trim() || DEFAULT_CLOSE,
    deleteCommand: String(tt.deleteCommand || DEFAULT_DELETE).trim() || DEFAULT_DELETE,
  };
}

function pickAccountForTicket(ticket, managed) {
  const tryIds = [ticket.assignedAccountId, ticket.sourceAccountId].filter(Boolean);
  for (const id of tryIds) {
    const slot = managed.find((m) => m.id === id);
    if (slot?.client?.token) return slot;
  }
  const online = managed.find((m) => m.state === "online" && m.client?.token);
  if (online) return online;
  return managed.find((m) => m.client?.token) || null;
}

async function runTicketToolCommand({ ticket, managed, config, action }) {
  if (!config.enabled) {
    return { ok: false, error: "Ticket Tool integration is disabled in config.json." };
  }
  if (!ticket) {
    return { ok: false, error: "Ticket not found." };
  }
  if (!ticket.guildId) {
    return { ok: false, error: "Ticket Tool commands only work in server ticket channels, not DMs." };
  }
  if (!ticket.channelId) {
    return { ok: false, error: "Missing ticket channel ID." };
  }

  const slot = pickAccountForTicket(ticket, managed);
  if (!slot) {
    return { ok: false, error: "No connected account available to run the command." };
  }

  const command = action === "delete" ? config.deleteCommand : config.closeCommand;
  try {
    await sendMessage(slot.client.token, ticket.channelId, command);
    return { ok: true, accountLabel: slot.label, command };
  } catch (err) {
    return { ok: false, error: err.message || "Command failed" };
  }
}

module.exports = {
  normalizeTicketToolConfig,
  pickAccountForTicket,
  runTicketToolCommand,
  DEFAULT_CLOSE,
  DEFAULT_DELETE,
};
