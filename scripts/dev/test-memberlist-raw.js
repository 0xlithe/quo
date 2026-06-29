"use strict";

// Diagnostic: send op-14 and dump the raw GUILD_MEMBER_LIST_UPDATE response so
// we can see the exact structure (op types, item shape) and whether the chosen
// channel yields members.
//
//   npx electron scripts/test-memberlist-raw.js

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
  let textChannels = [];

  let logAll = false;
  ws.on("message", (raw) => {
    const msg = JSON.parse(raw.toString());
    const { op, t, d } = msg;
    if (logAll && op === 0 && t !== "GUILD_MEMBER_LIST_UPDATE") {
      console.log(`  dispatch: ${t}`);
    }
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
      const g = (d.guilds || []).find((x) => x.id === GUILD_ID);
      textChannels = (g?.channels || []).filter((c) => c.type === 0).map((c) => c.id);
      console.log(`member_count=${g?.member_count} textChannels=${textChannels.length}`);
      logAll = true;
      const channelsReq = {};
      for (const c of textChannels) channelsReq[c] = [[0, 99]];
      console.log(`requesting op14 on ${Object.keys(channelsReq).length} channels`);
      ws.send(
        JSON.stringify({
          op: 14,
          d: {
            guild_id: GUILD_ID,
            typing: true,
            threads: false,
            activities: true,
            members: [],
            channels: channelsReq,
          },
        })
      );
    }
    if (t === "GUILD_MEMBER_LIST_UPDATE") {
      console.log("\n=== GUILD_MEMBER_LIST_UPDATE ===");
      console.log("guild_id:", d.guild_id, "id:", d.id, "member_count:", d.member_count, "online:", d.online_count);
      console.log("groups:", JSON.stringify(d.groups));
      const ops = d.ops || [];
      console.log(`ops: ${ops.length}`);
      ops.forEach((o, i) => {
        const items = o.items || (o.item ? [o.item] : []);
        const kinds = items.map((it) => (it.member ? "member" : it.group ? "group" : Object.keys(it)[0]));
        console.log(`  op[${i}] type=${o.op} range=${JSON.stringify(o.range)} items=${items.length} kinds=${kinds.slice(0, 6).join(",")}`);
        const firstMember = items.find((it) => it.member);
        if (firstMember) {
          const u = firstMember.member.user;
          console.log(`    sample member: ${u.username} (${u.id}) roles=${(firstMember.member.roles || []).length}`);
        }
      });
    }
  });

  ws.on("error", (e) => {
    console.log("WS_ERROR:", e.message);
    app.exit(1);
  });
  setTimeout(() => {
    console.log("no GUILD_MEMBER_LIST_UPDATE received");
    app.exit(0);
  }, 12000);
});
