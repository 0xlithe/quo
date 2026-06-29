"use strict";

const fs = require("fs");
const path = require("path");
const { PresenceClient } = require("./src/gateway");

const CONFIG_PATH = path.join(__dirname, "config.json");
const EXAMPLE_PATH = path.join(__dirname, "config.example.json");

const COLORS = {
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  bold: "\x1b[1m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  cyan: "\x1b[36m",
  gray: "\x1b[90m",
};

function c(color, text) {
  return `${COLORS[color] || ""}${text}${COLORS.reset}`;
}

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    console.error(c("red", "\n  config.json not found."));
    console.error(
      `  Copy ${c("cyan", "config.example.json")} to ${c("cyan", "config.json")} and add your accounts.\n`
    );
    if (fs.existsSync(EXAMPLE_PATH)) {
      console.error(c("dim", "  Tip (PowerShell):  Copy-Item config.example.json config.json\n"));
    }
    process.exit(1);
  }

  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  } catch (err) {
    console.error(c("red", `\n  config.json is not valid JSON: ${err.message}\n`));
    process.exit(1);
  }

  const accounts = Array.isArray(raw.accounts) ? raw.accounts : [];
  const valid = accounts.filter(
    (a) => a && typeof a.token === "string" && a.token.trim() && !a.token.includes("PUT_YOUR_TOKEN_HERE")
  );

  if (valid.length === 0) {
    console.error(c("red", "\n  No valid accounts in config.json."));
    console.error(c("dim", "  Add at least one account with a real token.\n"));
    process.exit(1);
  }

  return { defaults: raw.defaults || {}, accounts: valid };
}

const STATE_ICON = {
  online: c("green", "●"),
  connecting: c("yellow", "◐"),
  offline: c("red", "○"),
};

const clients = [];
const slots = []; // { state, label }

function timestamp() {
  return c("gray", new Date().toLocaleTimeString());
}

function printBanner(count) {
  console.log("");
  console.log(c("bold", "  Discord Multi-Status"));
  console.log(c("dim", `  Keeping ${count} account(s) online. Press Ctrl+C to stop.`));
  console.log(c("dim", "  ----------------------------------------------------"));
  console.log("");
}

function line(slot, msg) {
  const state = (slot && slot.state) || "connecting";
  const icon = STATE_ICON[state] || STATE_ICON.connecting;
  const label = ((slot && slot.label) || "").padEnd(16).slice(0, 16);
  console.log(`  ${icon} ${timestamp()} ${c("cyan", label)} ${msg}`);
}

function main() {
  const { defaults, accounts } = loadConfig();
  printBanner(accounts.length);

  accounts.forEach((acct, i) => {
    const slot = { state: "connecting", label: `Account ${i + 1}` };
    slots.push(slot);

    const client = new PresenceClient(acct, defaults);

    client.on("ready", (_user, displayName) => {
      if (displayName) slot.label = displayName;
    });
    client.on("log", (msg) => line(slot, msg));
    client.on("status", (st) => {
      slot.state = st === "online" ? "online" : "offline";
    });
    client.on("fatal", (reason) => {
      slot.state = "offline";
      line(slot, c("red", `stopped: ${reason}`));
    });

    clients.push(client);

    // Stagger connections slightly so we don't open 10 sockets in the same tick.
    setTimeout(() => client.start(), i * 1200);
  });

  // Periodic summary so you can see at a glance everything is alive.
  setInterval(() => {
    const online = slots.filter((s) => s.state === "online").length;
    line({ state: "online", label: "[summary]" }, `${online}/${accounts.length} online`);
  }, 5 * 60 * 1000);

  const shutdown = () => {
    console.log("\n" + c("dim", "  Shutting down, going offline..."));
    clients.forEach((cl) => cl.stop());
    setTimeout(() => process.exit(0), 500);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main();
