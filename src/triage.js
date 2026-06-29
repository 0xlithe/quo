"use strict";

const { matchLane } = require("./lanes");

const DEFAULT_TRIAGE = {
  ticketPatterns: ["ticket", "support", "help", "case", "request"],
  threadPatterns: ["thread"],
  urgentKeywords: ["urgent", "asap", "emergency", "critical", "immediately"],
  highKeywords: ["important", "blocked", "cannot", "can't", "broken", "down"],
  ignoreBots: true,
};

function normalizeTriage(raw) {
  const t = { ...DEFAULT_TRIAGE, ...(raw && typeof raw === "object" ? raw : {}) };
  return {
    ticketPatterns: Array.isArray(t.ticketPatterns) ? t.ticketPatterns : DEFAULT_TRIAGE.ticketPatterns,
    threadPatterns: Array.isArray(t.threadPatterns) ? t.threadPatterns : DEFAULT_TRIAGE.threadPatterns,
    urgentKeywords: Array.isArray(t.urgentKeywords) ? t.urgentKeywords : DEFAULT_TRIAGE.urgentKeywords,
    highKeywords: Array.isArray(t.highKeywords) ? t.highKeywords : DEFAULT_TRIAGE.highKeywords,
    ignoreBots: t.ignoreBots !== false,
  };
}

function matchesAny(text, patterns) {
  const lower = text.toLowerCase();
  return patterns.some((p) => lower.includes(String(p).toLowerCase()));
}

function scorePriority(content, triage) {
  if (matchesAny(content, triage.urgentKeywords)) return "urgent";
  if (matchesAny(content, triage.highKeywords)) return "high";
  return "normal";
}

function isTicketLike({ channelName = "", threadName = "", isThread = false, isDM = false }, triage) {
  if (isDM) return true;
  const name = `${channelName} ${threadName}`.trim();
  if (!name) return isThread;
  if (matchesAny(name, triage.ticketPatterns)) return true;
  if (isThread && matchesAny(name, triage.threadPatterns)) return true;
  return isThread;
}

function extractTags(content, triage) {
  const tags = [];
  const lower = content.toLowerCase();
  if (matchesAny(lower, triage.urgentKeywords)) tags.push("urgent");
  if (matchesAny(lower, triage.highKeywords)) tags.push("high-priority");
  if (/\?/.test(content)) tags.push("question");
  if (/(refund|payment|invoice)/i.test(content)) tags.push("billing");
  if (/(bug|error|crash)/i.test(content)) tags.push("technical");
  return [...new Set(tags)];
}

/**
 * Smart triage for a message or thread event.
 */
function triageEvent(ctx, config) {
  const triage = normalizeTriage(config.triage);
  const lanes = config.lanes || [];
  const content = ctx.content || "";
  const channelName = ctx.channelName || "";
  const threadName = ctx.threadName || "";

  if (triage.ignoreBots && ctx.authorBot) {
    return { skip: true, reason: "bot" };
  }

  const lane = matchLane({ content, channelName, threadName }, lanes);
  const priority = scorePriority(content, triage);
  const isTicket = isTicketLike(
    { channelName, threadName, isThread: ctx.isThread, isDM: ctx.isDM },
    triage
  );
  const tags = extractTags(content, triage);
  const type = ctx.isDM ? "dm" : ctx.isThread ? "thread" : ctx.isMention ? "mention" : isTicket ? "ticket" : "message";

  return {
    skip: false,
    lane: lane.id,
    laneLabel: lane.label,
    priority,
    isTicket,
    tags,
    type,
    summary: content.slice(0, 160) || threadName || channelName || "New activity",
  };
}

module.exports = { DEFAULT_TRIAGE, normalizeTriage, triageEvent };
