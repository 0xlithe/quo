"use strict";

/**
 * Rejects TypeScript-only syntax in plain .js preload files (preload parse failures).
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const FILES = ["preload.js", "captcha-preload.js"].map((f) => path.join(ROOT, f));

const FORBIDDEN = [
  { re: /\?\s*:\s*\w/, label: "optional parameter type (?:" },
  { re: /\)\s*:\s*[A-Za-z\[\]|]/, label: "return type annotation" },
  { re: /\bas\s+[A-Za-z\[\]|]/, label: "type assertion (as Type)" },
  { re: /^\s*interface\s+\w/m, label: "interface declaration" },
  { re: /^\s*type\s+\w+\s*=/m, label: "type alias" },
  { re: /:\s*(string|number|boolean|void|null|undefined)\s*[,)=]/, label: "parameter type annotation" },
];

let failed = false;

for (const file of FILES) {
  const src = fs.readFileSync(file, "utf8");
  const lines = src.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*\/\//.test(line) || /^\s*\*/.test(line)) continue;
    for (const { re, label } of FORBIDDEN) {
      if (re.test(line)) {
        console.error(`${path.basename(file)}:${i + 1}: forbidden ${label}`);
        console.error(`  ${line.trim()}`);
        failed = true;
      }
    }
  }
}

if (failed) process.exit(1);
console.log(`Preload syntax check passed (${FILES.length} files).`);
