"use strict";

const DEPRECATED_LANE_IDS = new Set(["appeals", "partnerships"]);

const DEFAULT_LANES = [
  {
    id: "billing",
    label: "Billing",
    keywords: ["payment", "refund", "invoice", "charge", "subscription", "billing", "stripe"],
    channelPatterns: ["billing", "payment", "invoice"],
  },
  {
    id: "technical",
    label: "Technical",
    keywords: ["bug", "error", "crash", "broken", "api", "integration", "deploy", "server"],
    channelPatterns: ["tech", "bug", "dev", "support-tech"],
  },
  {
    id: "general",
    label: "General",
    keywords: ["help", "question", "how", "issue", "problem"],
    channelPatterns: ["support", "help", "general", "ticket"],
  },
];

function normalizeLanes(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_LANES.map((l) => ({ ...l }));
  const lanes = raw
    .map((l) => ({
      id: String(l.id || l.label || "general").toLowerCase().replace(/\s+/g, "-"),
      label: String(l.label || l.id || "General"),
      keywords: Array.isArray(l.keywords) ? l.keywords.map(String) : [],
      channelPatterns: Array.isArray(l.channelPatterns) ? l.channelPatterns.map(String) : [],
    }))
    .filter((l) => !DEPRECATED_LANE_IDS.has(l.id));
  if (lanes.length === 0) return DEFAULT_LANES.map((l) => ({ ...l }));
  return lanes;
}

/** Map removed or unknown lanes to general. */
function sanitizeAccountLane(lane, lanes) {
  const id = String(lane || "general").toLowerCase();
  if (DEPRECATED_LANE_IDS.has(id)) return "general";
  const list = lanes || DEFAULT_LANES;
  if (list.some((l) => l.id === id)) return id;
  return "general";
}

function laneById(lanes, id) {
  return lanes.find((l) => l.id === id) || lanes.find((l) => l.id === "general") || lanes[0];
}

function scoreLane(lane, haystack) {
  const text = haystack.toLowerCase();
  let score = 0;
  for (const kw of lane.keywords) {
    if (text.includes(kw.toLowerCase())) score += 2;
  }
  for (const pat of lane.channelPatterns) {
    if (text.includes(pat.toLowerCase())) score += 3;
  }
  return score;
}

/** Pick the best lane from message + channel context. */
function matchLane({ content = "", channelName = "", threadName = "" }, lanes) {
  const haystack = `${channelName} ${threadName} ${content}`;
  let best = lanes[0];
  let bestScore = -1;
  for (const lane of lanes) {
    const s = scoreLane(lane, haystack);
    if (s > bestScore) {
      bestScore = s;
      best = lane;
    }
  }
  return bestScore > 0 ? best : laneById(lanes, "general");
}

/** Find managed account assigned to this lane (online first). */
function assignAccountForLane(laneId, managed) {
  const matches = managed.filter((m) => (m.lane || "general") === laneId);
  if (matches.length === 0) {
    const general = managed.filter((m) => (m.lane || "general") === "general");
    if (general.length) return pickBestOnline(general);
    return managed.length ? pickBestOnline(managed) : null;
  }
  return pickBestOnline(matches);
}

function pickBestOnline(slots) {
  return slots.find((s) => s.state === "online") || slots[0];
}

module.exports = {
  DEFAULT_LANES,
  normalizeLanes,
  sanitizeAccountLane,
  laneById,
  matchLane,
  assignAccountForLane,
};
