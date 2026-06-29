"use strict";

// Build crisp Windows icons from assets/icon-source.png (zero npm deps).
// Outputs: icon.ico (multi-size PNG-in-ICO), tray.png (256), tray@2x.png (512)

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ASSETS = __dirname;
const SOURCE = path.join(ASSETS, "icon-source.png");
const OUT_ICO = path.join(ASSETS, "icon.ico");
const OUT_TRAY = path.join(ASSETS, "tray.png");
const OUT_TRAY_2X = path.join(ASSETS, "tray@2x.png");
const SIZES = [16, 24, 32, 48, 64, 128, 256];
// Draw the mark slightly larger inside the fixed Windows icon slot (1.0 = edge-to-edge).
const LOGO_SCALE = 1.1;

function ensureSource() {
  if (fs.existsSync(SOURCE)) return;
  const desktop = path.join(process.env.USERPROFILE || "", "Desktop", "QuO Icon.png");
  if (fs.existsSync(desktop)) {
    fs.copyFileSync(desktop, SOURCE);
    console.log("copied desktop icon -> icon-source.png");
    return;
  }
  throw new Error("Missing assets/icon-source.png");
}

function resizeWithPowerShell() {
  const tmpDir = path.join(ASSETS, ".icon-build");
  fs.mkdirSync(tmpDir, { recursive: true });

  const ps = `
Add-Type -AssemblyName System.Drawing
$srcPath = '${SOURCE.replace(/'/g, "''")}'
$tmpDir = '${tmpDir.replace(/'/g, "''")}'
$src = [System.Drawing.Image]::FromFile($srcPath)
function Save-Size($size, $out) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $g.Clear([System.Drawing.Color]::FromArgb(0,0,0,0))
  $draw = $size * ${LOGO_SCALE}
  $offset = ($size - $draw) / 2
  $g.DrawImage($src, $offset, $offset, $draw, $draw)
  $g.Dispose()
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}
${SIZES.concat([512]).map((s) => `Save-Size ${s} (Join-Path $tmpDir '${s}.png')`).join("\n")}
$src.Dispose()
`;

  execFileSync("powershell", ["-NoProfile", "-Command", ps], { stdio: "inherit" });
  return tmpDir;
}

/** Pack PNG buffers into a Vista+ ICO (PNG-compressed entries). */
function packIco(entries) {
  // entries: { size: number, png: Buffer }[]
  const count = entries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);

  let offset = 6 + count * 16;
  const dirEntries = [];
  const images = [];

  for (const { size, png } of entries) {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size;
    e[1] = size >= 256 ? 0 : size;
    e[4] = 1;
    e[6] = 32;
    e.writeUInt32LE(png.length, 8);
    e.writeUInt32LE(offset, 12);
    dirEntries.push(e);
    images.push(png);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...images]);
}

function buildIco(tmpDir) {
  const entries = SIZES.map((size) => ({
    size,
    png: fs.readFileSync(path.join(tmpDir, `${size}.png`)),
  }));
  fs.writeFileSync(OUT_ICO, packIco(entries));
}

function finalizeTray(tmpDir) {
  fs.copyFileSync(path.join(tmpDir, "256.png"), OUT_TRAY);
  fs.copyFileSync(path.join(tmpDir, "512.png"), OUT_TRAY_2X);
}

function main() {
  ensureSource();
  const tmpDir = resizeWithPowerShell();
  buildIco(tmpDir);
  finalizeTray(tmpDir);
  console.log("wrote", OUT_ICO, OUT_TRAY, OUT_TRAY_2X);
}

main();
