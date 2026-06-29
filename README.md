# QuO (Discord Multi-Status)



Tray app + optional CLI that keeps multiple Discord **user** accounts online, with a React dashboard for presence, unified inbox, tickets, and mass DM tooling.

**Repository:** [github.com/0xlithe/statusquo](https://github.com/0xlithe/statusquo)



> **Risk disclosure.** This uses Discord **user account tokens** (self-botting), which violates [Discord's Terms of Service](https://discord.com/terms). Accounts can be **banned**. The app can **read DMs**, **send DMs** (Mass DM), and interact with support tickets. Use only accounts you can lose—not your main account.



---



## Install



Requires [Node.js](https://nodejs.org) 18+ (22 recommended).



```powershell

npm install

```



---



## Configure



```powershell

Copy-Item config.example.json config.json

```



Add accounts with a `token` field (first run only). When you launch the **tray app**, tokens are **migrated** into an encrypted vault (`data/token-vault.json`) and removed from `config.json`. After migration, add tokens via **Settings** in the dashboard.



| Field    | Values | Notes |

| -------- | ------ | ----- |

| `token`  | string | Required on first setup (or use Settings UI). |

| `status` | `online`, `idle`, `dnd`, `invisible`, `auto` | Optional per account. |

| `lane`   | `billing`, `technical`, `general` | Support routing lane. |



`config.json` and `data/token-vault.json` are gitignored.



### CLI vs tray



| Entry | Command | Notes |

| ----- | ------- | ----- |

| Tray dashboard | `npm run tray` | Full UI; encrypted token vault. |

| Tray (no UI rebuild) | `npm run tray:nobuild` | |

| CLI presence only | `npm start` | Reads **plaintext** tokens from `config.json` (no vault). |



---



## Run (tray — recommended)



```powershell

npm run tray

```



- Builds preload + UI (`npm run build`) and starts Electron (`tray.js`).

- **Tray icon**: left-click opens the dashboard; right-click for menu.

- Closing the window hides to tray; use **Quit** to stop.

- **Dev reload**: `Ctrl+R` reloads the UI only when not packaged. Restart from tray (or run `npm run tray` again with `--relaunch`) to pick up main-process changes.



---



## Features (tray app)



- **Presence** — per-account status, reconnect, lanes.

- **Unified Inbox** — merged DM list across accounts.

- **Tickets** — triage, Ticket Tool close/delete, closed-ticket archive.

- **Mass DM** — one-shot send with delays and history.

- **Settings** — add/remove accounts (tokens stored in vault).



---



## Build & package



```powershell

npm run build          # preload + renderer

npm run package        # electron-forge package (ASAR + fuses)

npm run make           # Windows installer

```



### Code signing (release)



Set environment variables before `npm run make`:



| Platform | Variables |

| -------- | --------- |

| Windows | `WINDOWS_CERT_FILE`, `WINDOWS_CERT_PASSWORD` (or `CSC_LINK`, `CSC_KEY_PASSWORD`) |

| macOS | `APPLE_IDENTITY`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` |



Unsigned builds work for personal use; public distribution requires signing.



### Auto-updates



Packaged builds check [GitHub Releases](https://github.com/0xlithe/statusquo/releases) for updates (via `electron-updater`). Updates are main-process only — never IPC-controlled.

To publish a release:

```powershell
# Requires GITHUB_TOKEN with repo scope
npm run publish:github
```

Creates a **draft** release on `0xlithe/statusquo` with installer artifacts. Override the feed with `QUO_UPDATE_REPO=owner/repo` if needed.



---



## Development & quality



```powershell

npm run verify         # IPC registry + handler + preload syntax checks

npm run verify:ipc     # preload ↔ registry ↔ register-ipc handlers

npm run verify:preload # no TypeScript syntax in generated .js preload

npm run test:e2e       # Playwright smoke + IPC/renderer checks

```



CI runs `npm audit`, full verify suite, insecure-pattern grep, build, and E2E on push/PR.



---



## Security notes



### Architecture



- **Main window**: `contextIsolation`, `sandbox`, `nodeIntegration: false`, `webviewTag: false`.

- **Renderer**: strict CSP via HTTP headers on `app://` (no `unsafe-eval`; `style-src 'unsafe-inline'` for Tailwind).

- **Protocol**: `app://local/` with path traversal checks; permissions denied by default.

- **Navigation**: non-`app://` blocked; external links HTTPS + hostname allowlist only.



### IPC



- Preload source: `src/preload/*.ts` → built to `preload.js` / `captcha-preload.js`.

- All invoke handlers use **trusted-sender guard** (main window only).

- Payload validation via `src/main/ipc-limits.js`; results use `{ ok, success, error }` envelope.

- CI verifies registry ↔ preload ↔ handler registration.



### Secrets



- Tokens: OS `safeStorage` when available; AES-GCM fallback keyed to user data dir otherwise.

- Dashboard shows a warning banner when fallback encryption is active.



### CAPTCHA window



- Isolated session partition; hCaptcha loaded intentionally (Discord requirement).

- External URLs validated in preload + main; session cleared on close.



### Packaging



- ASAR enabled; Electron fuses enable embedded ASAR integrity validation.

- DevTools disabled in packaged builds.



---



## Pre-release checklist



- [ ] `npm run verify` passes

- [ ] `npm run build && npm run test:e2e` passes

- [ ] `npm audit --audit-level=high` clean or documented waiver

- [ ] No secrets in repo or build artifacts

- [ ] Signed builds for public release

- [ ] GitHub release published on [0xlithe/statusquo](https://github.com/0xlithe/statusquo/releases) for auto-update



---



## Getting a token



> Tokens are account passwords. Never share them or commit them to git.



1. Discord in browser → DevTools → Network.

2. Filter `science` or `/api`, trigger a request.

3. Copy the `authorization` header value into config or Settings.



---



## Troubleshooting



- **Invalid token** — refresh token from Discord; re-add in Settings.

- **Clear / IPC errors after code changes** — fully quit from tray and run `npm run tray` again (main process must restart).

- **Black screen** — run `npm run build` (preload must compile); check DevTools console in dev mode.

- **No accounts** — ensure vault or config has valid tokens (not `PUT_YOUR_TOKEN_HERE`).



---



## Behavior



- Auto-reconnect with backoff; bad tokens stop retrying (4004).

- Tray stays running when the dashboard window is closed.

