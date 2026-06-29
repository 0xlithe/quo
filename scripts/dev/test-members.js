"use strict";

// Diagnostic: does the REST "List Guild Members" endpoint work with a USER
// token? Connects the gateway to discover a guild the account is in, then tries
// GET /guilds/{id}/members (the endpoint the Import-from-Server feature uses).
//
//   npx electron scripts/test-members.js

const path = require("path");
const { app } = require("electron");
const WebSocket = require("ws");
const { TokenVault } = require("../../src/main/token-vault");
const { ConfigStore } = require("../../src/main/config-store");

const API = "https://discord.com/api/v10";
const GATEWAY = "wss://gateway.discord.gg/?v=10&encoding=json";

async function req(token, method, p) {
  const res = await fetch(`${API}${p}`, {
    method,
    headers: { Authorization: token, "Content-Type": "application/json" },
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 200) };
  }
  return { status: res.status, ok: res.ok, data };
}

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

  const token = cfg.accounts[0].token;
  const ws = new WebSocket(GATEWAY);

  ws.on("message", async (raw) => {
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
      const guilds = (d.guilds || []).map((g) => ({ id: g.id, name: g.name })).filter((g) => g.id);
      console.log(`\nuser=${d.user?.username} guilds=${guilds.length}`);
      const g = guilds[0];
      if (!g) {
        console.log("no guilds to test against");
        ws.close();
        app.exit(0);
        return;
      }
      console.log(`testing guild: ${g.name} (${g.id})`);

      const members = await req(token, "GET", `/guilds/${g.id}/members?limit=5`);
      console.log(
        "GET /guilds/{id}/members ->",
        members.status,
        Array.isArray(members.data) ? `OK, ${members.data.length} members` : JSON.stringify(members.data)
      );

      // Also test the preview/count endpoint as a possible alternative.
      const preview = await req(token, "GET", `/guilds/${g.id}/preview`);
      console.log(
        "GET /guilds/{id}/preview ->",
        preview.status,
        preview.ok ? `approx_members=${preview.data.approximate_member_count}` : JSON.stringify(preview.data).slice(0, 120)
      );

      ws.close();
      app.exit(0);
    }
  });

  ws.on("error", (e) => {
    console.error("WS_ERROR:", e.message);
    app.exit(1);
  });
});
