"use strict";

// Diagnostic: dump the shape of guild/channel data a USER account receives, so
// we know where to capture the anchor channel + member count for op-14.
//
//   npx electron scripts/test-guilds.js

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
    console.log("LOAD_ERROR:", cfg.error);
    app.exit(1);
    return;
  }

  const token = cfg.accounts[0].token;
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
      const guilds = d.guilds || [];
      console.log(`READY: guilds=${guilds.length}`);
      const g = guilds[0] || {};
      console.log("guild[0] keys:", Object.keys(g).join(", "));
      console.log("guild[0].id:", g.id);
      console.log("guild[0].member_count:", g.member_count);
      console.log("guild[0].channels:", Array.isArray(g.channels) ? `${g.channels.length} channels` : typeof g.channels);
      if (Array.isArray(g.channels) && g.channels[0]) {
        console.log("  channel[0]:", JSON.stringify({ id: g.channels[0].id, type: g.channels[0].type, name: g.channels[0].name }));
        const text = g.channels.filter((c) => c.type === 0).length;
        console.log(`  text channels (type 0): ${text}`);
      }
    }
    if (t === "GUILD_CREATE") {
      console.log(
        `GUILD_CREATE: id=${d.id} member_count=${d.member_count} channels=${Array.isArray(d.channels) ? d.channels.length : "none"}`
      );
      setTimeout(() => {
        ws.close();
        app.exit(0);
      }, 1000);
    }
  });

  ws.on("error", (e) => {
    console.log("WS_ERROR:", e.message);
    app.exit(1);
  });

  setTimeout(() => app.exit(0), 15000);
});
