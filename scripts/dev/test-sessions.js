"use strict";

// Diagnostic: connect to the gateway exactly like the app does, then dump the
// account's *active sessions* from the READY payload. This shows whether another
// client (the real user) is online and overriding our requested status.
//
//   npx electron scripts/test-sessions.js

const path = require("path");
const { app } = require("electron");
const WebSocket = require("ws");
const { TokenVault } = require("../../src/main/token-vault");
const { ConfigStore } = require("../../src/main/config-store");

const GATEWAY = "wss://gateway.discord.gg/?v=10&encoding=json";

app.whenReady().then(() => {
  const dataDir = path.join(__dirname, "..", "..", "data");
  const vault = new TokenVault(dataDir);
  const store = new ConfigStore(vault);
  const cfg = store.loadForRuntime();
  if (cfg.error) {
    console.error("LOAD_ERROR:", cfg.error);
    app.exit(1);
    return;
  }

  const acct = cfg.accounts[0];
  const token = acct.token;
  const ws = new WebSocket(GATEWAY);

  ws.on("message", (raw) => {
    const { op, t, d } = JSON.parse(raw.toString());
    if (op === 10) {
      ws.send(
        JSON.stringify({
          op: 2,
          d: {
            token,
            capabilities: 16381,
            properties: { os: "Windows", browser: "Chrome", device: "" },
            presence: { status: "dnd", since: 0, activities: [], afk: false },
            compress: false,
          },
        })
      );
    }
    if (t === "READY") {
      console.log(`\nREADY for ${d.user?.username}`);
      const sessions = Array.isArray(d.sessions) ? d.sessions : [];
      console.log(`active sessions: ${sessions.length}`);
      sessions.forEach((s, i) => {
        const client = s.client_info ? `${s.client_info.client}/${s.client_info.os}` : "?";
        console.log(`  [${i}] status=${s.status} active=${s.active === true} client=${client} id=${s.session_id?.slice(0, 8)}`);
      });
      setTimeout(() => {
        ws.close();
        app.exit(0);
      }, 1500);
    }
  });

  ws.on("error", (e) => {
    console.error("WS_ERROR:", e.message);
    app.exit(1);
  });
});
