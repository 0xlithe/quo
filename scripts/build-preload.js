"use strict";

const path = require("path");
const esbuild = require("esbuild");

const ROOT = path.join(__dirname, "..");

const entries = [
  { in: "src/preload/status.ts", out: "preload.js" },
  { in: "src/preload/captcha.ts", out: "captcha-preload.js" },
];

for (const { in: entry, out } of entries) {
  esbuild.buildSync({
    entryPoints: [path.join(ROOT, entry)],
    outfile: path.join(ROOT, out),
    bundle: true,
    platform: "node",
    target: "node18",
    format: "cjs",
    external: ["electron"],
    logLevel: "info",
  });
  console.log(`Built ${out}`);
}
