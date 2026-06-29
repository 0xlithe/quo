"use strict";

// Diagnostic: try op-8 (REQUEST_GUILD_MEMBERS) and op-14 with a modern
// capabilities value; log everything that comes back.
//
//   npx electron scripts/dev/test-op8.js

const path = require("path");
const { app } = require("electron");
const WebSocket = require("ws");
const { TokenVault } = require("../../src/main/token-vault");
const { ConfigStore } = require("../../src/main/config-store");

const GATEWAY = "wss://gateway.discord.gg/?v=10&encoding=json";
const GUILD_ID = "1425554025071509656";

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
  let firstText = null;

  ws.on("message", (raw) => {
    const msg = JSON.parse(raw.toString());
    const { op, t, d } = msg;
    if (op === 0 && t && !["READY", "READY_SUPPLEMENTAL"].includes(t)) {
      let extra = "";
      if (t === "GUILD_MEMBERS_CHUNK") extra = ` members=${(d.members || []).length} chunk=${d.chunk_index}/${d.chunk_count}`;
      if (t === "GUILD_MEMBER_LIST_UPDATE") extra = ` ops=${(d.ops || []).length}`;
      console.log(`dispatch: ${t}${extra}`);
    }
    if (op === 10) {
      ws.send(
        JSON.stringify({
          op: 2,
          d: {
            token,
            capabilities: 30717,
            properties: {
              os: "Windows",
              browser: "Chrome",
              device: "",
              system_locale: "en-US",
              browser_version: "125.0.0.0",
              os_version: "10",
              release_channel: "stable",
              client_build_number: 380000,
            },
            presence: { status: "dnd", since: 0, activities: [], afk: false },
            compress: false,
          },
        })
      );
    }
    if (t === "READY") {
      const g = (d.guilds || []).find((x) => x.id === GUILD_ID);
      firstText = (g?.channels || []).filter((c) => c.type === 0)[0]?.id;
      console.log(`member_count=${g?.member_count} firstText=${firstText}`);

      console.log("-> sending op8 (query='' limit=0)");
      ws.send(JSON.stringify({ op: 8, d: { guild_id: [GUILD_ID], query: "", limit: 0, presences: false } }));

      setTimeout(() => {
        console.log("-> sending op14");
        ws.send(
          JSON.stringify({
            op: 14,
            d: { guild_id: GUILD_ID, typing: true, activities: true, threads: false, channels: { [firstText]: [[0, 99]] } },
          })
        );
      }, 3000);
    }
  });

  ws.on("error", (e) => console.log("WS_ERROR:", e.message));
  setTimeout(() => {
    console.log("done");
    app.exit(0);
  }, 12000);
});
