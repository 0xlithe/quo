"use strict";

// Diagnostic: exercise the new gateway-based member import end-to-end using the
// real PresenceClient, against the account's actual guild.
//
//   npx electron scripts/dev/test-import.js [roleId]

const path = require("path");
const { app } = require("electron");
const { PresenceClient } = require("../../src/gateway");
const { TokenVault } = require("../../src/main/token-vault");
const { ConfigStore } = require("../../src/main/config-store");

const GUILD_ID = "1425554025071509656";
const roleId = process.argv.find((a) => /^\d{5,}$/.test(a) && a !== GUILD_ID) || null;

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

  const client = new PresenceClient(cfg.accounts[0], cfg.defaults);
  client.on("log", (m) => console.log("[gw]", m));

  client.on("ready", async () => {
    // Give GUILD_CREATE a moment to populate guildInfo.
    setTimeout(async () => {
      console.log(`\nguildInfo:`, client.guildInfo.get(GUILD_ID) || "(not captured)");
      try {
        console.log(`fetching members${roleId ? ` for role ${roleId}` : ""}...`);
        const members = await client.fetchGuildMembers(GUILD_ID, { roleId });
        console.log(`\nRESULT: ${members.length} members`);
        console.log("sample:", members.slice(0, 5).map((m) => `${m.globalName} (${m.userId})`));
        if (!roleId) {
          const roleCounts = new Map();
          for (const m of members) for (const r of m.roles) roleCounts.set(r, (roleCounts.get(r) || 0) + 1);
          const top = [...roleCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
          console.log("top roles (id: member count):", top.map(([id, n]) => `${id}:${n}`).join("  "));
        }
      } catch (err) {
        console.error("FETCH_ERROR:", err.message);
      }
      client.stop();
      app.exit(0);
    }, 2500);
  });

  client.start();

  setTimeout(() => {
    console.error("timed out waiting for READY");
    app.exit(1);
  }, 30000);
});
