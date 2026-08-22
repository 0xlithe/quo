![quo](assets/quo%20banner.png)

a tray app for people who run more than one discord account and don't want five tabs open to keep up.

quo keeps your accounts online in the background, pulls every dm into one inbox, and gives you a single place to handle support tickets and outreach. open the dashboard when you need it; close it and quo keeps running from the tray.

built for solo operators and small teams who treat discord like a workspace—not a hobby login.

[github.com/0xlithe/statusquo](https://github.com/0xlithe/statusquo)

---

## what you get

**always-on presence** — set status per account or all at once. reconnect when something drops. route accounts into lanes (billing, technical, general) so you know which login handles what.

**one inbox** — every dm from every account in a single list. pick which account you're acting as, see who messaged you, mark read without hopping clients.

**tickets** — watch support channels, triage open tickets, filter by billing / account / general, close or delete via ticket tool, and keep a full history until you clear it.

**mass dm** — send from one or many accounts with delays, opt-in lists, campaign history, and pause/resume when discord throws a captcha.

**account studio** — probe a token, tweak profile, status, custom status, avatar, and join or leave servers from the ui instead of logging in manually.

**verification flow** — when discord demands a captcha, quo opens a verification window, solves it, and lets you resume what you were doing.

**tray-first** — left-click the icon for the dashboard. close the window and the app stays alive. right-click for quit.

**tokens stay local** — accounts live in an encrypted vault on your machine (os keychain when available).

---

## heads up

quo uses **user account tokens**, not bot tokens. that breaks [discord's terms of service](https://discord.com/terms). accounts can be banned. the app can read dms, send dms, and act in servers on your behalf.

only use accounts you can afford to lose—not your main.

---

## install (windows)

1. Download **QuO-x.x.x Setup.exe** from [GitHub Releases](https://github.com/0xlithe/statusquo/releases).
2. Run the installer. Windows may show SmartScreen for unsigned builds — choose **More info → Run anyway** (or use a signed build when available).
3. Launch **QuO** from the Start menu. It lives in the system tray.
4. Left-click the tray icon to open the dashboard.
5. Open **Settings** (gear) and paste your Discord user tokens. QuO stores them in an encrypted vault under your user profile.

Settings and data live in `%AppData%\QuO\` (config, token vault, campaign history). You do not need to edit files by hand unless you want advanced ticket/campaign tuning — copy fields from `config.example.json` into `%AppData%\QuO\config.json`.

---

## develop from source

```bash
git clone https://github.com/0xlithe/statusquo.git
cd statusquo
npm ci
cp config.example.json config.json   # or Copy-Item on Windows
# add tokens to config.json or use Settings after launch
npm run tray                         # build UI + open tray app
```

Other scripts: `npm run build` (renderer only), `npm run test:e2e`, `npm run make` (Windows installer to `out/make/`).

---

## license

mit — see [LICENSE](LICENSE).
