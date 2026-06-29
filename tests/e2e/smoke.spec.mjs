import { test, expect } from "@playwright/test";
import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..", "..");
const ELECTRON = path.join(ROOT, "node_modules", "electron", "dist", "electron.exe");

test.describe("QuO Electron smoke", () => {
  test("main process stays alive for 3 seconds", async () => {
    const child = spawn(ELECTRON, ["tray.js", "--quo-test"], {
      cwd: ROOT,
      env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: "true" },
      stdio: "pipe",
    });

    let exitedEarly = false;
    child.on("exit", (code) => {
      if (code !== 0 && code !== null) exitedEarly = true;
    });

    await new Promise((resolve) => setTimeout(resolve, 3000));

    if (exitedEarly) {
      const err = child.stderr?.read()?.toString() || "";
      child.kill();
      throw new Error(`Electron exited early. stderr: ${err.slice(0, 500)}`);
    }

    child.kill();
    expect(exitedEarly).toBe(false);
  });

  test("renderer exposes statusAPI and get-checkpoints invoke works", async () => {
    const { _electron: electron } = await import("playwright");

    const app = await electron.launch({
      args: ["tray.js", "--quo-e2e"],
      cwd: ROOT,
      env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: "true" },
    });

    try {
      const page = await app.firstWindow();
      await page.waitForFunction(() => typeof window.statusAPI !== "undefined", undefined, {
        timeout: 15000,
      });

      const apiCheck = await page.evaluate(async () => {
        const info = await window.statusAPI.getAppInfo();
        const checkpoints = await window.statusAPI.getCheckpoints();
        return {
          hasStatusAPI: typeof window.statusAPI !== "undefined",
          appInfoOk: info.ok === true,
          tokenEncryption: info.tokenEncryption,
          checkpointsOk: checkpoints.ok === true,
          checkpointCount: Array.isArray(checkpoints.checkpoints) ? checkpoints.checkpoints.length : -1,
        };
      });

      expect(apiCheck.hasStatusAPI).toBe(true);
      expect(apiCheck.appInfoOk).toBe(true);
      expect(["safeStorage", "fallback"]).toContain(apiCheck.tokenEncryption);
      expect(apiCheck.checkpointsOk).toBe(true);
      expect(apiCheck.checkpointCount).toBeGreaterThanOrEqual(0);
    } finally {
      await app.close();
    }
  });
});
