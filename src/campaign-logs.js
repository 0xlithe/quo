"use strict";

const fs = require("fs");
const path = require("path");

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function logPath(dir, campaignId, kind) {
  return path.join(dir, `${campaignId}_${kind}.json`);
}

function readLog(filePath) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function writeLog(filePath, entries) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, JSON.stringify(entries, null, 2) + "\n", "utf8");
}

function appendLog(dir, campaignId, kind, entry) {
  const p = logPath(dir, campaignId, kind);
  const list = readLog(p);
  list.push({ ...entry, timestamp: Date.now() });
  writeLog(p, list);
  return list;
}

function getFailedUserIds(dir, campaignId) {
  const failed = readLog(logPath(dir, campaignId, "failed"));
  return [...new Set(failed.map((e) => String(e.userId)).filter(Boolean))];
}

function getSuccessUserIds(dir, campaignId) {
  const ok = readLog(logPath(dir, campaignId, "success"));
  return [...new Set(ok.map((e) => String(e.userId)).filter(Boolean))];
}

module.exports = {
  appendLog,
  readLog,
  getFailedUserIds,
  getSuccessUserIds,
  logPath,
};
