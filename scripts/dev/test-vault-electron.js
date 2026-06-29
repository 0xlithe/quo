"use strict";

const path = require("path");
const { app } = require("electron");
const { TokenVault } = require("../../src/main/token-vault");
const { ConfigStore } = require("../../src/main/config-store");

const dataDir = path.join(__dirname, "..", "..", "data");

app.whenReady().then(() => {
  const vault = new TokenVault(dataDir);
  const store = new ConfigStore(vault);
  const cfg = store.loadForRuntime();
  if (cfg.error) {
    console.error("LOAD_ERROR:", cfg.error);
    app.exit(1);
    return;
  }
  console.log(
    "OK:",
    cfg.accounts.map((a) => ({
      id: a.id,
      status: a.status,
      tokenLen: (a.token || "").length,
    }))
  );
  app.exit(0);
});
