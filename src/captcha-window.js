"use strict";

const path = require("path");
const { BrowserWindow, ipcMain, session } = require("electron");
const { safeOpenExternal } = require("./main/security");

const CAPTCHA_PRELOAD = path.join(__dirname, "..", "captcha-preload.js");

const DISCORD_CAPTCHA_URL = "https://discord.com/channels/@me";

let captchaSession = null;

function getCaptchaSession() {
  if (!captchaSession) {
    captchaSession = session.fromPartition("persist:quo-captcha");
  }
  return captchaSession;
}

/**
 * Build captcha page HTML using the same pattern as PyQtHCaptcha (dolfies/pyqt-hcaptcha):
 * inline document + discord.com base URL + hcaptcha.setData({ rqdata }) after render.
 */
function buildCaptchaHtml(challenge) {
  const sitekey = String(challenge.sitekey || "");
  const large = Boolean(challenge.largeLayout || challenge.inviteCode);
  const invisible = Boolean(challenge.invisible) && !challenge.forceVisible;
  const verifyParams = {};
  if (challenge.rqdata) verifyParams.rqdata = String(challenge.rqdata);

  const verifyParamsJson = JSON.stringify(verifyParams);
  const host = `${sitekey}.ios-sdk.hcaptcha.com`;
  const apiSrc =
    `https://hcaptcha.com/1/api.js?onload=onloadCallback&render=explicit&recaptchacompat=off` +
    `&host=${encodeURIComponent(host)}&sentry=false`;
  const size = invisible ? "invisible" : "normal";
  const inviteUrl = challenge.inviteCode
    ? `https://discord.com/invite/${encodeURIComponent(String(challenge.inviteCode))}`
    : null;
  const dragTip = large
    ? "Drag puzzles are wide — use the full window. If a piece won't align, click New challenge or join in Discord below."
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      min-height: 100%;
      background: #141414;
      color: #ededed;
      font-family: system-ui, -apple-system, Segoe UI, sans-serif;
    }
    #wrap {
      width: 100%;
      max-width: ${large ? "100%" : "420px"};
      margin: 0 auto;
      padding: 20px 20px 28px;
      box-sizing: border-box;
    }
    h1 {
      margin: 0 0 6px;
      font-size: 16px;
      font-weight: 700;
    }
    #hint, #drag-tip {
      margin: 0 0 14px;
      font-size: 12px;
      line-height: 1.45;
      color: #9a9a9a;
    }
    #drag-tip { color: #b8a030; }
    #hcaptcha-container {
      width: 100%;
      min-height: ${large ? "520px" : "120px"};
      overflow: visible;
    }
    #status {
      margin-top: 14px;
      font-size: 11px;
      color: #7a7a7a;
      text-align: center;
    }
    #actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      justify-content: center;
      margin-top: 16px;
    }
    button.action {
      border: 1px solid #3a3a3a;
      background: #1e1e1e;
      color: #ededed;
      border-radius: 6px;
      padding: 7px 12px;
      font-size: 11px;
      cursor: pointer;
    }
    button.action:hover { border-color: #5a5a5a; background: #262626; }
    button.action.primary {
      border-color: #5865f2;
      background: #5865f2;
      color: #fff;
    }
    button.action.primary:hover { background: #4752c4; }
  </style>
  <script>
    var operationLabel = ${JSON.stringify(
      challenge.operationLabel || "Complete verification to continue in QuO."
    )};
    var inviteUrl = ${JSON.stringify(inviteUrl)};

    function setStatus(text) {
      var el = document.getElementById("status");
      if (el) el.textContent = text;
    }

    function onPass(token) {
      setStatus("Verified — closing…");
      window.captchaAPI.submit(token);
    }

    function onError(err) {
      var code = err ? String(err) : "unknown";
      setStatus("Challenge error (" + code + "). Try New challenge or join in Discord.");
      window.captchaAPI.fail(code);
    }

    function resetChallenge() {
      if (!window.hcaptcha || !window.hCaptchaID) return;
      try {
        hcaptcha.reset(window.hCaptchaID);
        setStatus("New challenge loaded.");
      } catch (e) {
        setStatus("Could not reset — close and open Verify again.");
      }
    }

    function openInviteFallback() {
      if (!inviteUrl) return;
      window.captchaAPI.openUrl(inviteUrl);
      setStatus("Opened invite in your browser — join there, then dismiss Verify in QuO and refresh.");
    }

    function onloadCallback() {
      document.getElementById("hint").textContent = operationLabel;
      try {
        window._verifyParams = ${verifyParamsJson};
        var opt = {
          sitekey: ${JSON.stringify(sitekey)},
          theme: "dark",
          size: ${JSON.stringify(size)},
          orientation: ${JSON.stringify(large ? "landscape" : "portrait")},
          callback: onPass,
          "error-callback": onError,
          "expired-callback": function() {
            setStatus("Challenge expired — click New challenge.");
          },
          "chalexpired-callback": function() {
            setStatus("Challenge timed out — click New challenge.");
          },
          "open-callback": function() {
            setStatus("Complete the puzzle below.");
          }
        };
        window.hCaptchaID = hcaptcha.render("hcaptcha-container", opt);
        try {
          hcaptcha.setData(window._verifyParams);
        } catch (e) {
          onError("verify-params");
          return;
        }
        if (${JSON.stringify(size)} === "invisible") {
          setStatus("Running invisible check…");
          hcaptcha.execute();
        } else {
          setStatus("Complete the puzzle below.");
        }
        setTimeout(function() { window.captchaAPI.ready(); }, 0);
      } catch (e) {
        onError("setup");
      }
    }

    var script = document.createElement("script");
    script.src = ${JSON.stringify(apiSrc)};
    script.onerror = function() {
      setStatus("Could not load hCaptcha — check your network.");
      window.captchaAPI.fail("network");
    };
    document.head.appendChild(script);
  </script>
</head>
<body>
  <div id="wrap">
    <h1>Security checkpoint</h1>
    <p id="hint">Loading challenge…</p>
    ${dragTip ? `<p id="drag-tip">${dragTip}</p>` : ""}
    <div id="hcaptcha-container"></div>
    <p id="status">Loading hCaptcha…</p>
    <div id="actions">
      <button type="button" class="action" onclick="resetChallenge()">New challenge</button>
      ${inviteUrl ? `<button type="button" class="action primary" onclick="openInviteFallback()">Join in Discord instead</button>` : ""}
    </div>
  </div>
</body>
</html>`;
}

function captchaWindowSize(challenge) {
  const large = Boolean(challenge.largeLayout || challenge.inviteCode);
  if (large) {
    return { width: 960, height: 820, minWidth: 760, minHeight: 640 };
  }
  return { width: 520, height: 640, minWidth: 420, minHeight: 480 };
}

/**
 * Open a modal window with hCaptcha wired to Discord's challenge payload.
 * Returns the hCaptcha response token for X-Captcha-Key.
 */
function openCaptchaSolverWindow(challenge, parentWindow) {
  return new Promise((resolve, reject) => {
    if (!challenge || !challenge.sitekey) {
      reject(new Error("invalid captcha challenge"));
      return;
    }

    const parent = parentWindow && !parentWindow.isDestroyed() ? parentWindow : null;
    const dims = captchaWindowSize(challenge);
    const win = new BrowserWindow({
      width: dims.width,
      height: dims.height,
      minWidth: dims.minWidth,
      minHeight: dims.minHeight,
      resizable: true,
      parent,
      modal: parent != null,
      show: false,
      title: "Verification",
      backgroundColor: "#141414",
      autoHideMenuBar: true,
      webPreferences: {
        preload: CAPTCHA_PRELOAD,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        session: getCaptchaSession(),
      },
    });

    let settled = false;
    const cleanup = () => {
      ipcMain.removeListener("captcha-solved", onSolved);
      ipcMain.removeListener("captcha-failed", onFailed);
      ipcMain.removeListener("captcha-open-url", onOpenUrl);
      getCaptchaSession()
        .clearStorageData()
        .catch(() => {});
    };

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn(value);
    };

    const onSolved = (event, token) => {
      if (event.sender !== win.webContents) return;
      if (!token || typeof token !== "string") return;
      if (!win.isDestroyed()) win.close();
      finish(resolve, token.trim());
    };

    const onFailed = () => {
      // User can still retry inside the window; ignore early widget errors.
    };

    const onOpenUrl = (event, url) => {
      if (event.sender !== win.webContents) return;
      if (typeof url === "string") safeOpenExternal(url);
    };

    ipcMain.on("captcha-solved", onSolved);
    ipcMain.on("captcha-failed", onFailed);
    ipcMain.on("captcha-open-url", onOpenUrl);

    win.once("ready-to-show", () => win.show());
    win.on("closed", () => finish(reject, new Error("Verification cancelled")));

    const html = buildCaptchaHtml(challenge);
    const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;

    win.loadURL(dataUrl, { baseURLForDataURL: DISCORD_CAPTCHA_URL }).catch((err) => {
      if (!win.isDestroyed()) win.close();
      finish(reject, err);
    });
  });
}

module.exports = { openCaptchaSolverWindow, DISCORD_CAPTCHA_URL };
