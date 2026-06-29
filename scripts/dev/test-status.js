"use strict";

// Diagnostic: load the first account token from the vault and exercise the
// status-control mechanisms directly so we can see exactly what Discord returns.
//
//   npx electron scripts/test-status.js [online|idle|dnd|invisible]
//
// It does NOT touch presence permanently beyond the PATCH it reports.

const path = require("path");
const { app } = require("electron");
const { TokenVault } = require("../../src/main/token-vault");
const { ConfigStore } = require("../../src/main/config-store");

const API = "https://discord.com/api/v10";
const target = (process.argv.find((a) => /^(online|idle|dnd|invisible)$/.test(a))) || "dnd";

async function req(token, method, p, body) {
  const res = await fetch(`${API}${p}`, {
    method,
    headers: { Authorization: token, "Content-Type": "application/json" },
    body: body != null ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 300) };
  }
  return { status: res.status, ok: res.ok, data };
}

app.whenReady().then(async () => {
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
  console.log(`account id=${acct.id} tokenLen=${token.length} target=${target}\n`);

  // 1. Who am I?
  const me = await req(token, "GET", "/users/@me");
  console.log("GET /users/@me ->", me.status, me.ok ? `(${me.data.username})` : me.data);

  // 2. Current saved settings status (legacy JSON settings endpoint).
  const getSettings = await req(token, "GET", "/users/@me/settings");
  console.log(
    "GET /users/@me/settings ->",
    getSettings.status,
    getSettings.ok ? `status="${getSettings.data.status}"` : getSettings.data
  );

  // 3. Try to PATCH the saved status (what the app now does).
  const patch = await req(token, "PATCH", "/users/@me/settings", { status: target });
  console.log(
    "PATCH /users/@me/settings ->",
    patch.status,
    patch.ok ? `status="${patch.data.status}"` : patch.data
  );

  // 4. Read back to confirm it stuck.
  const confirm = await req(token, "GET", "/users/@me/settings");
  console.log(
    "GET /users/@me/settings (confirm) ->",
    confirm.status,
    confirm.ok ? `status="${confirm.data.status}"` : confirm.data
  );

  app.exit(0);
});
