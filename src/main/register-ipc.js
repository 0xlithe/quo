"use strict";

const { ipcMain, app } = require("electron");
const { createGuardedIpc } = require("./ipc-guard");
const { PresenceClient } = require("../gateway");
const { sanitizeAccountLane } = require("../lanes");
const { normalizeTicketToolConfig, runTicketToolCommand } = require("../ticket-tool");
const { normalizeSplycTicketsConfig, filterSplycTickets } = require("../splyc-tickets");
const { ok, fail } = require("./ipc-result");
const {
  parseRecipientIds,
  validateStatus,
  validateAccountId,
  validateAccountIds,
  validateTokensArray,
  validateCampaignMessage,
  validateCampaignName,
  validateGuildId,
  validateRoleId,
  validateEntityId,
  validateStudioToken,
  validateDisplayName,
  validateUsername,
  validateCustomStatusText,
  validateBio,
  validatePronouns,
  validateAvatarDataUri,
  validateInviteInput,
  validateSendDistribution,
  validateMessageLinkInput,
  validateReactionEmojiInput,
} = require("./ipc-limits");
const {
  parseMessageLink,
  parseCustomEmojiInput,
  resolveReactionEmoji,
  customEmojiResolutionError,
  addReaction,
  fetchChannelMessage,
  formatMessagePreview,
  formatReactionError,
  resolveMessageTarget,
  messageTargetNotFoundError,
} = require("../message-react");
const { MAX_OPT_IN_USERS_RETURN } = require("./constants");
const { generateAccountId } = require("./token-vault");
const {
  probeAccount,
  patchProfile,
  setCustomStatus,
  setAvatar,
  joinInvite,
  leaveGuild,
  fetchGuilds,
  avatarUrl,
  formatJoinError,
  buildCustomStatusBody,
  applyCustomStatusToClient,
  setHypesquadHouse,
  normalizeHypesquadHouse,
  patchUserProfile,
  setClanIdentity,
} = require("../account-studio");
const { acceptGuildInvite, parseInviteCode } = require("../join-invite");
const { openCaptchaSolverWindow } = require("../captcha-window");
const { setStatusSetting, sleep, fetchDMChannels, fetchChannel, fetchGuildChannels } = require("../rest");

function registerIpcHandlers(ctx) {
  const {
    isTrustedSender,
    getLogWindow,
    hideLogWindow,
    logBuffer,
    summaryText,
    accountsSnapshot,
    lanesSnapshot,
    opsHub,
    unifiedInbox,
    closedTicketStore,
    campaignRunner,
    optInStore,
    managed,
    getManaged,
    setManaged,
    getNextId,
    setNextId,
    applyStatus,
    reconnectSlot,
    attachHandlers,
    configStore,
    tokenVault,
    pushLog,
    refreshTray,
    scheduleRefresh,
    broadcastInboxDms,
    broadcastAlerts,
    broadcastTickets,
    broadcastClosedTickets,
    broadcastCampaigns,
    broadcastCheckpoints,
    checkpointStore,
    syncUnifiedInbox,
    archiveActiveTicket,
    managedRef,
    VALID_STATUSES,
    accountSync,
  } = ctx;

  const guardedHandle = createGuardedIpc(isTrustedSender);

  function readRawConfig() {
    return configStore.readRaw();
  }

  function writeRawConfig(raw) {
    return configStore.writeRaw(raw);
  }

  function reactionChannelCandidates(extraChannelId) {
    const ids = new Set();
    if (extraChannelId) ids.add(String(extraChannelId));
    for (const ticket of opsHub.ticketsSnapshot()) {
      if (ticket && ticket.channelId) ids.add(String(ticket.channelId));
    }
    for (const channelId of opsHub.channels.keys()) {
      ids.add(String(channelId));
    }
    try {
      const cfg = normalizeTicketToolConfig(readRawConfig());
      if (cfg.panelChannelId) ids.add(String(cfg.panelChannelId));
      if (cfg.guildId) {
        /* guild id alone is not a channel — skip */
      }
    } catch {
      /* ignore */
    }
    return [...ids];
  }

  async function reactionChannelCandidatesForToken(token, extraChannelId) {
    const ids = reactionChannelCandidates(extraChannelId);
    try {
      const dms = await fetchDMChannels(token);
      for (const ch of dms) {
        if (ch && ch.id) ids.push(String(ch.id));
      }
    } catch {
      /* ignore */
    }
    return [...new Set(ids)];
  }

  function channelGroupForType(type) {
    if (type === 1 || type === 3) return "dm";
    if (type === 10 || type === 11 || type === 12) return "thread";
    return "channel";
  }

  async function buildReactionChannelList(accountId) {
    const seen = new Map();
    const add = (entry) => {
      if (!entry?.id) return;
      const id = String(entry.id);
      if (seen.has(id)) return;
      seen.set(id, {
        id,
        name: String(entry.name || id).trim() || id,
        guildId: entry.guildId || null,
        group: entry.group || "channel",
      });
    };

    for (const ticket of opsHub.ticketsSnapshot()) {
      if (!ticket?.channelId) continue;
      add({
        id: ticket.channelId,
        name: ticket.name || opsHub.channelName(ticket.channelId) || ticket.channelId,
        guildId: ticket.guildId || null,
        group: "ticket",
      });
    }

    for (const [id, ch] of opsHub.channels) {
      add({
        id,
        name: ch.name || `#${String(id).slice(-4)}`,
        guildId: ch.guildId || null,
        group: channelGroupForType(ch.type),
      });
    }

    const slot =
      (validateAccountId(accountId) ? getManaged().find((m) => m.id === accountId) : null) ||
      getManaged().find((m) => m.client?.token);
    const token = slot?.client?.token;

    if (token) {
      try {
        const cfg = readRawConfig();
        const guildId = cfg.tickets?.guildId;
        if (guildId) {
          const guildChannels = await fetchGuildChannels(token, guildId);
          for (const ch of guildChannels) {
            if (!ch?.id) continue;
            const type = ch.type ?? 0;
            if (type !== 0 && type !== 5 && type !== 15) continue;
            add({
              id: ch.id,
              name: ch.name || `#${String(ch.id).slice(-4)}`,
              guildId: ch.guild_id || guildId,
              group: "channel",
            });
          }
        }
      } catch {
        /* ignore guild channel fetch */
      }

      try {
        const dms = await fetchDMChannels(token);
        for (const ch of dms) {
          if (!ch?.id) continue;
          const peer = Array.isArray(ch.recipients) ? ch.recipients[0] : null;
          const peerName =
            (peer && (peer.global_name || peer.username)) || (ch.type === 3 ? "Group DM" : "DM");
          add({
            id: ch.id,
            name: peerName,
            guildId: null,
            group: ch.type === 3 ? "dm" : "dm",
          });
        }
      } catch {
        /* ignore */
      }
    }

    const order = { ticket: 0, channel: 1, thread: 2, dm: 3 };
    return [...seen.values()].sort((a, b) => {
      const g = (order[a.group] ?? 9) - (order[b.group] ?? 9);
      if (g !== 0) return g;
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });
  }

  function buildCampaignPayload(payload, slot) {
    const raw = readRawConfig();
    const campCfg = raw.campaigns || {};
    const message = validateCampaignMessage(payload.message);
    const recipients = parseRecipientIds(payload.recipients);
    return {
      name: validateCampaignName(payload.name),
      accountId: slot.id,
      accountLabel: slot.label,
      lane: slot.client.lane || "general",
      token: slot.client.token,
      message,
      recipients,
      newDmDelayMs: payload.newDmDelayMs || campCfg.newDmDelayMs,
      existingChannelDelayMs: payload.existingChannelDelayMs || campCfg.existingChannelDelayMs,
      twoPhase: payload.twoPhase !== false && campCfg.twoPhase !== false,
      optInOnly: payload.optInOnly === true,
      retryFromCampaignId: payload.retryFromCampaignId,
    };
  }

  function findConfigAccount(raw, slot) {
    if (slot.configId) {
      return raw.accounts.find((a) => a && a.id === slot.configId);
    }
    const tok = slot.client.token;
    return raw.accounts.find((a) => tokenVault.resolveTokenForAccount(a) === tok);
  }

  function captchaKeyMessage(data) {
    const keys = data && data.captcha_key;
    if (!Array.isArray(keys) || !keys.length) return null;
    const text = keys.filter((k) => typeof k === "string" && k.trim()).join(" ");
    return text || null;
  }

  function studioError(err) {
    if (err && err.kind === "captcha") {
      if (err.captchaChallenge?.sitekey) {
        return "CAPTCHA required — use Verify on this page to continue in QuO.";
      }
      const keyMsg = captchaKeyMessage(err.data);
      if (keyMsg) return keyMsg;
      return "CAPTCHA required — use Verify on this page to continue in QuO.";
    }
    if (err && err.kind === "quarantine") return "Account is rate-limited or quarantined.";
    return (err && err.message) || "request failed";
  }

  function studioAccountLabel(resolved, payload) {
    return resolved.slot?.label || (payload && payload.accountLabel) || "Account";
  }

  function enqueueStudioCaptcha(resolved, err, entry) {
    if (!checkpointStore || !err.captchaChallenge?.sitekey) return null;
    const label = entry.accountLabel || studioAccountLabel(resolved, entry);
    const checkpointId = checkpointStore.enqueue({
      accountLabel: label,
      accountId: resolved.slot?.id ?? null,
      operation: entry.operation,
      operationLabel: entry.operationLabel,
      token: resolved.token,
      method: entry.method,
      path: entry.path,
      body: entry.body,
      challenge: {
        ...err.captchaChallenge,
        operationLabel: `${label}: ${entry.operationLabel}`,
      },
      meta: entry.meta || {},
      onSolved: entry.onSolved || null,
      customRetry: entry.customRetry || null,
    });
    return checkpointId;
  }

  function captchaStudioFail(resolved, err, entry) {
    const checkpointId = enqueueStudioCaptcha(resolved, err, entry);
    if (checkpointId) {
      return fail("CAPTCHA required — verify below to continue", {
        checkpointId,
        checkpoints: checkpointStore.snapshot(),
      });
    }
    return fail(studioError(err));
  }

  async function studioProfileAfterSolved(resolved, result) {
    if (!resolved.slot || !result) return;
    const displayName = result.global_name || result.username || resolved.slot.label;
    if (accountSync) {
      accountSync.applyProfileToSlot(
        resolved.slot,
        {
          userId: result.id,
          displayName,
          username: result.username,
          avatarUrl: avatarUrl(result) || resolved.slot.avatarUrl,
        },
        { tokenStatus: "valid" }
      );
    } else {
      resolved.slot.label = displayName;
    }
    scheduleRefresh();
  }

  function resolveStudioToken(payload) {
    const accountId = payload && payload.accountId;
    if (validateAccountId(accountId)) {
      const slot = getManaged().find((m) => m.id === accountId);
      if (slot && slot.client && slot.client.token) return { token: slot.client.token, slot };
    }
    const token = validateStudioToken(payload && payload.token);
    if (!token) return null;
    const slot = getManaged().find((m) => m.client && m.client.token === token);
    return { token, slot: slot || null };
  }

  function fleetMetaForToken(token) {
    const slot = getManaged().find((m) => m.client && m.client.token === token);
    return slot
      ? { inFleet: true, fleetAccountId: slot.id, fleetLabel: slot.label }
      : { inFleet: false, fleetAccountId: null, fleetLabel: null };
  }

  async function probeStudioPayload(token) {
    const profile = await probeAccount(token);
    return { ...profile, ...fleetMetaForToken(token) };
  }

  async function syncManagedStatus(slot, status) {
    if (!slot || !slot.client || !VALID_STATUSES.includes(status)) return;
    slot.client.statusAuto = false;
    slot.client.updatePresence({ status });
    applyStatus(slot, status, { skipBroadcast: false });
  }

  ipcMain.on("logs-ready", (e) => {
    if (!isTrustedSender(e.sender)) {
      pushLog("[system]", "ignored logs-ready from untrusted sender", "offline");
      return;
    }
    e.sender.send("init", logBuffer);
    e.sender.send("summary", summaryText());
    e.sender.send("accounts", accountsSnapshot());
    e.sender.send("lanes", lanesSnapshot());
    e.sender.send("alerts", {
      alerts: opsHub.alertStore.snapshot(),
      unread: opsHub.alertStore.unreadCount(),
    });
    e.sender.send("inbox-dms", {
      dms: unifiedInbox.snapshot(),
      unread: unifiedInbox.unreadCount(),
    });
    e.sender.send("tickets", opsHub.ticketsSnapshot());
    e.sender.send("closed-tickets", filterSplycTickets(closedTicketStore.closedSnapshot(), opsHub.ticketsConfig));
    e.sender.send("campaigns", campaignRunner.snapshot());
    e.sender.send("checkpoints", checkpointStore.snapshot());
    e.sender.send("opt-in", { count: optInStore.count() });
    if (accountSync) accountSync.onWindowFocus();
  });

  guardedHandle("validate-all-accounts", async (_e, payload) => {
    if (!accountSync) return fail("account sync unavailable");
    const deep = Boolean(payload && payload.deep);
    try {
      const results = await accountSync.validateAll({ deep });
      const invalid = results.filter((r) => !r.ok).length;
      if (invalid > 0) {
        pushLog("[system]", `${invalid} account(s) have invalid tokens`, "offline");
      }
      return ok({ results, invalid });
    } catch (err) {
      return fail(err.message || "validation failed");
    }
  });

  ipcMain.on("win-minimize", (e) => {
    if (!isTrustedSender(e.sender)) return;
    const win = getLogWindow();
    if (win && !win.isDestroyed()) win.minimize();
  });

  ipcMain.on("win-maximize", (e) => {
    if (!isTrustedSender(e.sender)) return;
    const win = getLogWindow();
    if (!win || win.isDestroyed()) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });

  ipcMain.on("win-close", (e) => {
    if (!isTrustedSender(e.sender)) return;
    hideLogWindow();
  });

  guardedHandle("set-status", (_e, payload) => {
    const id = payload && payload.id;
    const status = payload && payload.status;
    if (!validateAccountId(id) || !validateStatus(status)) return fail("invalid status payload");
    const slot = getManaged().find((m) => m.id === id);
    if (!slot) return fail("account not found");
    return ok({ ok: applyStatus(slot, status) });
  });

  guardedHandle("set-all-status", async (_e, payload) => {
    const status = payload && payload.status;
    if (!validateStatus(status)) return fail("invalid status");
    const slots = getManaged().filter((m) => m.client && m.client.token);
    let success = 0;
    let captchaCount = 0;
    const failures = [];

    for (const slot of slots) {
      const resolved = { token: slot.client.token, slot };
      try {
        await setStatusSetting(resolved.token, status);
        await syncManagedStatus(slot, status);
        success += 1;
      } catch (err) {
        if (err.kind === "captcha") {
          const checkpointId = enqueueStudioCaptcha(resolved, err, {
            accountLabel: slot.label,
            operation: "update_status",
            operationLabel: `Set all accounts to ${status}`,
            method: "PATCH",
            path: "/users/@me/settings",
            body: { status: String(status) },
            onSolved: async () => {
              if (resolved.slot) await syncManagedStatus(resolved.slot, status);
            },
          });
          if (checkpointId) captchaCount += 1;
          else failures.push(slot.label);
        } else {
          failures.push(`${slot.label}: ${studioError(err)}`);
        }
      }
    }

    if (success > 0) {
      const raw = readRawConfig();
      raw.defaults = raw.defaults || {};
      raw.defaults.status = status;
      writeRawConfig(raw);
      scheduleRefresh();
      broadcastAccounts();
    }

    return ok({
      ok: success > 0 || captchaCount > 0,
      count: success,
      captchaCount,
      checkpoints: checkpointStore.snapshot(),
      error: failures.length ? failures.slice(0, 2).join("; ") : undefined,
    });
  });

  guardedHandle("reconnect-account", (_e, payload) => {
    const id = payload && payload.id;
    if (!validateAccountId(id)) return fail("invalid account id");
    const slot = getManaged().find((m) => m.id === id);
    if (!slot) return fail("account not found");
    reconnectSlot(slot);
    return ok();
  });

  guardedHandle("add-accounts", (_e, payload) => {
    const tokens = validateTokensArray(payload && payload.tokens);
    const status = validateStatus(payload && payload.status) ? payload.status : "online";
    const lane = sanitizeAccountLane(typeof payload.lane === "string" ? payload.lane : "general", opsHub.lanes);
    const raw = readRawConfig();
    const existing = new Set(getManaged().map((m) => m.client.token));
    let added = 0;
    let nextId = getNextId();
    const list = getManaged();

    tokens.forEach((token) => {
      if (!token || existing.has(token)) return;
      existing.add(token);
      const accountId = generateAccountId();
      tokenVault.setToken(accountId, token);
      raw.accounts.push({ id: accountId, status, lane });

      const client = new PresenceClient({ token, status, lane }, raw.defaults);
      const slot = {
        id: nextId++,
        client,
        label: "Account",
        state: "connecting",
        configId: accountId,
        username: "",
        avatarUrl: null,
        tokenStatus: "unknown",
        health: "unknown",
        lastValidatedAt: 0,
        lastRestValidated: 0,
        invalidReason: null,
      };
      attachHandlers(slot);
      list.push(slot);
      setTimeout(() => client.start(), 200 * added);
      if (accountSync) {
        setTimeout(() => accountSync.queueLightValidation(slot, "added"), 200 * added + 3000);
      }
      added += 1;
    });

    setNextId(nextId);
    setManaged(list);

    if (added > 0) {
      opsHub.configure(raw);
      const saved = writeRawConfig(raw);
      pushLog("[system]", `added ${added} account(s)`, "connecting");
      refreshTray();
      if (!saved.ok) return ok({ added, persisted: false, error: saved.error });
    }
    return ok({ ok: added > 0, added, persisted: true });
  });

  guardedHandle("remove-account", (_e, payload) => {
    const id = payload && payload.id;
    if (!validateAccountId(id)) return fail("invalid account id");
    const list = getManaged();
    const slot = list.find((m) => m.id === id);
    if (!slot) return fail("account not found");

    try {
      slot.client.stop();
    } catch {
      /* ignore */
    }

    const accountId = slot.id;
    campaignRunner.cancelForAccount(accountId);
    unifiedInbox.removeForAccount(accountId);
    checkpointStore.removeForAccount(accountId);

    setManaged(list.filter((m) => m !== slot));

    const raw = readRawConfig();
    const acct = findConfigAccount(raw, slot);
    let persisted = true;
    if (acct) {
      const idx = raw.accounts.indexOf(acct);
      if (idx >= 0) {
        if (acct.id) tokenVault.removeToken(acct.id);
        raw.accounts.splice(idx, 1);
        const saved = writeRawConfig(raw);
        persisted = saved.ok;
        if (saved.ok) opsHub.configure(raw);
      }
    }

    pushLog(slot.label, "removed", "offline");
    refreshTray();
    scheduleRefresh();
    broadcastInboxDms(unifiedInbox.snapshot());
    broadcastCampaigns(campaignRunner.snapshot());
    broadcastCheckpoints(checkpointStore.snapshot());
    return ok({ persisted });
  });

  guardedHandle("sync-inbox", async () => {
    try {
      const dms = await syncUnifiedInbox();
      return ok({ count: dms.length, unread: unifiedInbox.unreadCount() });
    } catch (err) {
      return fail(err.message || "sync failed");
    }
  });

  guardedHandle("mark-inbox-read", (_e, payload) => {
    const id = validateEntityId(payload && payload.id);
    if (!id) return fail("invalid id");
    const entry = unifiedInbox.markRead(id);
    broadcastInboxDms(unifiedInbox.snapshot());
    return ok({ ok: !!entry });
  });

  guardedHandle("mark-all-inbox-read", (_e, payload) => {
    const accountId = payload && payload.accountId != null ? validateAccountId(payload.accountId) : null;
    unifiedInbox.markAllRead(accountId);
    broadcastInboxDms(unifiedInbox.snapshot());
    return ok();
  });

  guardedHandle("mark-alert-read", (_e, payload) => {
    const id = validateEntityId(payload && payload.id);
    if (!id) return fail("invalid id");
    const marked = opsHub.alertStore.markRead(id);
    broadcastAlerts(opsHub.alertStore.snapshot(), opsHub.alertStore.unreadCount());
    return ok({ ok: marked });
  });

  guardedHandle("mark-all-alerts-read", () => {
    opsHub.alertStore.markAllRead();
    broadcastAlerts(opsHub.alertStore.snapshot(), 0);
    return ok();
  });

  guardedHandle("clear-alerts", () => {
    opsHub.alertStore.clearAll();
    broadcastAlerts([], 0);
    return ok();
  });

  guardedHandle("assign-ticket", (_e, payload) => {
    const id = validateEntityId(payload && payload.id);
    if (!id) return fail("invalid id");
    const ticket = opsHub.assignTicket(id, managedRef());
    if (ticket) broadcastTickets(opsHub.ticketsSnapshot());
    return ok({ ok: !!ticket, ticket });
  });

  guardedHandle("resolve-ticket", async (_e, payload) => {
    const id = validateEntityId(payload && payload.id);
    if (!id) return fail("invalid id");
    const archived = await archiveActiveTicket(id, "resolved");
    return ok({ ok: !!archived });
  });

  guardedHandle("get-ticket-tool-config", () => {
    const raw = readRawConfig();
    const cfg = normalizeTicketToolConfig(raw);
    const splyc = normalizeSplycTicketsConfig(raw);
    return ok({ ...cfg, ...splyc });
  });

  guardedHandle("close-ticket-tool", async (_e, payload) => {
    const id = validateEntityId(payload && payload.id);
    if (!id) return fail("Invalid ticket ID");
    const ticket = opsHub.ticketStore.tickets.get(id);
    const cfg = normalizeTicketToolConfig(readRawConfig());
    const result = await runTicketToolCommand({
      ticket,
      managed: getManaged(),
      config: cfg,
      action: "close",
    });
    if (!result.ok) return fail(result.error || "close failed", result);
    await archiveActiveTicket(id, "ticket-tool");
    pushLog("[ticket]", `Closed via Ticket Tool · ${ticket.name}`, "online");
    return ok({ command: result.command, accountLabel: result.accountLabel });
  });

  guardedHandle("delete-ticket-tool", async (_e, payload) => {
    const id = validateEntityId(payload && payload.id);
    if (!id) return fail("Invalid ticket ID");
    const ticket = opsHub.ticketStore.tickets.get(id);
    const cfg = normalizeTicketToolConfig(readRawConfig());
    await archiveActiveTicket(id, "deleted");
    const result = await runTicketToolCommand({
      ticket,
      managed: getManaged(),
      config: cfg,
      action: "delete",
    });
    if (!result.ok) return fail(result.error || "delete failed", result);
    pushLog("[ticket]", `Deleted via Ticket Tool · ${ticket.name}`, "online");
    return ok({ command: result.command, accountLabel: result.accountLabel });
  });

  guardedHandle("clear-closed-tickets", () => {
    closedTicketStore.clear();
    broadcastClosedTickets(filterSplycTickets(closedTicketStore.snapshot(), opsHub.ticketsConfig));
    return ok();
  });

  guardedHandle("set-account-lane", (_e, payload) => {
    const id = payload && payload.id;
    const lane = sanitizeAccountLane(payload && payload.lane, opsHub.lanes);
    if (!validateAccountId(id) || !lane) return fail("invalid lane payload");
    const slot = getManaged().find((m) => m.id === id);
    if (!slot) return fail("account not found");
    slot.client.lane = lane;
    const raw = readRawConfig();
    const acct = findConfigAccount(raw, slot);
    if (acct) {
      acct.lane = lane;
      writeRawConfig(raw);
    }
    refreshTray();
    return ok();
  });

  function splitRecipientsAcrossSlots(recipients, slots) {
    const buckets = slots.map(() => []);
    recipients.forEach((userId, i) => {
      buckets[i % slots.length].push(userId);
    });
    return buckets;
  }

  function bucketRecipientsForSend(recipients, slots, distribution) {
    if (distribution === "each") {
      return slots.map(() => [...recipients]);
    }
    return splitRecipientsAcrossSlots(recipients, slots);
  }

  guardedHandle("send-messages", async (_e, payload) => {
    const idList = validateAccountIds(payload && payload.accountIds);
    const legacyId = payload && payload.accountId;
    if (idList.length === 0 && validateAccountId(legacyId)) idList.push(legacyId);
    if (idList.length === 0) return fail("Pick at least one account to send from.");

    const slots = idList
      .map((id) => getManaged().find((m) => m.id === id))
      .filter((slot) => slot && slot.client?.token);
    if (slots.length === 0) return fail("Selected accounts are not connected.");

    const message = validateCampaignMessage(payload && payload.message);
    if (!message) return fail("Write a message to send.");

    const recipients = parseRecipientIds(payload && payload.recipients);
    if (recipients.length === 0) return fail("Paste at least one user ID.");

    const distribution = validateSendDistribution(payload && payload.distribution);
    const buckets = bucketRecipientsForSend(recipients, slots, distribution);
    const created = [];
    const errors = [];

    for (let i = 0; i < slots.length; i += 1) {
      const bucket = buckets[i];
      if (!bucket.length) continue;
      const slot = slots[i];
      const result = campaignRunner.create(
        buildCampaignPayload({ ...payload, message, recipients: bucket, optInOnly: false }, slot)
      );
      if (result.error) {
        errors.push(`${slot.label}: ${result.error}`);
        continue;
      }
      created.push(result.campaign);
    }

    if (created.length === 0) {
      return fail(errors[0] || "Could not start send.");
    }

    broadcastCampaigns(campaignRunner.snapshot());
    for (const campaign of created) {
      campaignRunner.start(campaign.id).finally(() => {
        broadcastCampaigns(campaignRunner.snapshot());
      });
    }

    return ok({
      ids: created.map((c) => c.id),
      recipientCount: recipients.length,
      campaignCount: created.length,
      distribution,
      totalSends: created.reduce((n, c) => n + c.recipients.length, 0),
      perAccount: created.map((c) => ({
        id: c.id,
        accountLabel: c.accountLabel,
        recipientCount: c.recipients.length,
      })),
      warnings: errors.length ? errors : undefined,
    });
  });

  guardedHandle("join-accounts-invite", async (_e, payload) => {
    const idList = validateAccountIds(payload && payload.accountIds);
    if (idList.length === 0) return fail("Pick at least one account.");

    const invite = validateInviteInput(payload && payload.invite);
    if (!invite) return fail("Paste an invite link or code.");
    const code = parseInviteCode(invite);
    if (!code) return fail("invalid invite link or code");

    const slots = idList
      .map((id) => getManaged().find((m) => m.id === id))
      .filter((slot) => slot && slot.client?.token);

    if (slots.length === 0) return fail("Selected accounts are not connected.");

    let joined = 0;
    let captchaCount = 0;
    const results = [];
    let invitePreview = null;

    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i];
      const resolved = { token: slot.client.token, slot };
      const joinOpts = {
        discordSessionId: slot.client.sessionId || undefined,
        invitePreview,
      };
      try {
        const joinedInfo = await acceptGuildInvite(resolved.token, invite, joinOpts);
        if (joinedInfo.invitePreview) invitePreview = joinedInfo.invitePreview;
        joined += 1;
        pushLog(slot.label, `joined ${joinedInfo.guildName}`, slot.state);
        results.push({
          accountId: slot.id,
          accountLabel: slot.label,
          ok: true,
          guildName: joinedInfo.guildName,
        });
      } catch (err) {
        if (err.kind === "captcha") {
          const checkpointId = enqueueStudioCaptcha(resolved, err, {
            accountLabel: slot.label,
            operation: "join_server",
            operationLabel: `Join server (${code})`,
            customRetry: async (token, captchaOpts) =>
              acceptGuildInvite(token, invite, {
                ...captchaOpts,
                discordSessionId: slot.client?.sessionId || undefined,
                invitePreview,
              }),
            meta: { invite, code },
          });
          if (checkpointId) {
            captchaCount += 1;
            pushLog(slot.label, `join needs CAPTCHA (${code})`, slot.state);
            results.push({
              accountId: slot.id,
              accountLabel: slot.label,
              ok: false,
              error: "CAPTCHA required — use Verify",
              checkpointId,
            });
          } else {
            const error = formatJoinError(err) || studioError(err);
            pushLog(slot.label, `join failed: ${error}`, slot.state);
            results.push({
              accountId: slot.id,
              accountLabel: slot.label,
              ok: false,
              error,
            });
          }
        } else {
          const error = formatJoinError(err);
          pushLog(slot.label, `join failed: ${error}`, slot.state);
          results.push({
            accountId: slot.id,
            accountLabel: slot.label,
            ok: false,
            error,
          });
        }
      }
      if (i < slots.length - 1) await sleep(2000);
    }

    if (captchaCount > 0) broadcastCheckpoints(checkpointStore.snapshot());

    const firstCheckpointId = results.find((r) => r.checkpointId)?.checkpointId || null;
    return ok({
      joined,
      failed: results.filter((r) => !r.ok && !r.checkpointId).length,
      captchaCount,
      checkpointId: firstCheckpointId,
      results,
    });
  });

  guardedHandle("list-reaction-channels", async (_e, payload) => {
    const accountId = payload && payload.accountId;
    try {
      const channels = await buildReactionChannelList(accountId);
      return ok({ channels });
    } catch (err) {
      return fail(err.message || "Could not load channels.");
    }
  });

  guardedHandle("preview-message-link", async (_e, payload) => {
    const link = validateMessageLinkInput(payload && payload.messageLink);
    if (!link) return fail("Paste a message ID or link.");
    const parsed = parseMessageLink(link);
    if (!parsed) return fail(messageTargetNotFoundError(false));

    const accountId = payload && payload.accountId;
    const slot =
      (validateAccountId(accountId) ? getManaged().find((m) => m.id === accountId) : null) ||
      getManaged().find((m) => m.client?.token);
    if (!slot || !slot.client?.token) return fail("No connected account available to preview.");

    const extraChannel = validateGuildId(payload && payload.channelId);
    let parsedTarget = parsed;
    if (!parsedTarget.channelId && extraChannel && parsedTarget.messageId) {
      parsedTarget = { ...parsedTarget, channelId: extraChannel, needsChannelResolve: false };
    }

    try {
      const candidates = await reactionChannelCandidatesForToken(slot.client.token, extraChannel);
      const target = await resolveMessageTarget(slot.client.token, parsedTarget, candidates);
      if (!target || !target.channelId) {
        return fail(messageTargetNotFoundError(parsedTarget.needsChannelResolve));
      }
      const message = await fetchChannelMessage(slot.client.token, target.channelId, target.messageId);
      const preview = formatMessagePreview(message, target);
      if (!preview) return fail("Could not read message.");
      return ok({ preview });
    } catch (err) {
      return fail(formatReactionError(err));
    }
  });

  guardedHandle("react-to-message", async (_e, payload) => {
    const idList = validateAccountIds(payload && payload.accountIds);
    if (idList.length === 0) return fail("Pick at least one account.");

    const link = validateMessageLinkInput(payload && payload.messageLink);
    if (!link) return fail("Paste a message ID or link.");
    const parsed = parseMessageLink(link);
    if (!parsed) return fail(messageTargetNotFoundError(false));

    const pickerEmoji = validateReactionEmojiInput(payload && payload.emoji);
    const customField = validateReactionEmojiInput(payload && payload.customEmoji);
    const customEmojiRaw =
      customField && parseCustomEmojiInput(customField) ? customField : null;
    if (!pickerEmoji && !customEmojiRaw) return fail("Pick an emoji to react with.");

    const slots = idList
      .map((id) => getManaged().find((m) => m.id === id))
      .filter((slot) => slot && slot.client?.token);

    if (slots.length === 0) return fail("Selected accounts are not connected.");

    const extraChannel = validateGuildId(payload && payload.channelId);
    let parsedTarget = parsed;
    if (!parsedTarget.channelId && extraChannel && parsedTarget.messageId) {
      parsedTarget = { ...parsedTarget, channelId: extraChannel, needsChannelResolve: false };
    }

    let target = parsedTarget.channelId ? parsedTarget : null;

    if (!target || !target.channelId) {
      for (const slot of slots) {
        try {
          const candidates = await reactionChannelCandidatesForToken(slot.client.token, extraChannel);
          target = await resolveMessageTarget(slot.client.token, parsedTarget, candidates);
          if (target && target.channelId) break;
        } catch (err) {
          if (err.status !== 404 && err.status !== 403) {
            return fail(formatReactionError(err));
          }
        }
      }
    }

    if (!target || !target.channelId) {
      return fail(messageTargetNotFoundError(parsedTarget.needsChannelResolve));
    }

    const probeToken = slots[0].client.token;
    if (!target.guildId && target.channelId) {
      try {
        const ch = await fetchChannel(probeToken, target.channelId);
        if (ch && ch.guild_id) target = { ...target, guildId: ch.guild_id };
      } catch {
        /* ignore */
      }
    }
    const findGuildEmoji = (guildId, emojiId) => {
      for (const s of slots) {
        const name = s.client?.findGuildEmoji?.(guildId, emojiId);
        if (name) return name;
      }
      return null;
    };
    const emojiCtx = {
      guildId: target.guildId,
      channelId: target.channelId,
      messageId: target.messageId,
      findGuildEmoji,
      extraTokens: slots.map((s) => s.client.token),
    };
    let emojiEncoded = null;
    let emojiUsed = pickerEmoji;
    if (customEmojiRaw) {
      emojiEncoded = await resolveReactionEmoji(probeToken, customEmojiRaw, emojiCtx);
      if (emojiEncoded) emojiUsed = customEmojiRaw;
    }
    if (!emojiEncoded && pickerEmoji) {
      emojiEncoded = await resolveReactionEmoji(probeToken, pickerEmoji, emojiCtx);
      emojiUsed = pickerEmoji;
    }
    if (!emojiEncoded) {
      return fail(
        customEmojiRaw
          ? customEmojiResolutionError(customEmojiRaw)
          : "Pick an emoji to react with."
      );
    }

    let reacted = 0;
    let captchaCount = 0;
    const results = [];

    const reactOpts = { guildId: target.guildId || "@me" };

    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i];
      const resolved = { token: slot.client.token, slot };
      try {
        await addReaction(
          resolved.token,
          target.channelId,
          target.messageId,
          emojiEncoded,
          reactOpts
        );
        reacted += 1;
        pushLog(slot.label, `reacted in #${target.channelId.slice(-4)}`, slot.state);
        results.push({
          accountId: slot.id,
          accountLabel: slot.label,
          ok: true,
        });
      } catch (err) {
        if (err.kind === "captcha") {
          const checkpointId = enqueueStudioCaptcha(resolved, err, {
            accountLabel: slot.label,
            operation: "add_reaction",
            operationLabel: "Add reaction to message",
            customRetry: async (token, captchaOpts) =>
              addReaction(token, target.channelId, target.messageId, emojiEncoded, {
                ...reactOpts,
                ...captchaOpts,
              }),
            meta: { messageLink: link, channelId: target.channelId, messageId: target.messageId, emoji: emojiUsed },
          });
          if (checkpointId) {
            captchaCount += 1;
            results.push({
              accountId: slot.id,
              accountLabel: slot.label,
              ok: false,
              error: "CAPTCHA required",
              checkpointId,
            });
          } else {
            results.push({
              accountId: slot.id,
              accountLabel: slot.label,
              ok: false,
              error: studioError(err),
            });
          }
        } else {
          const errMsg = formatReactionError(err, { stage: "react" });
          pushLog(slot.label, `react failed: ${errMsg}`, slot.state);
          results.push({
            accountId: slot.id,
            accountLabel: slot.label,
            ok: false,
            error: errMsg,
          });
        }
      }
      if (i < slots.length - 1) await sleep(800);
    }

    if (captchaCount > 0) broadcastCheckpoints(checkpointStore.snapshot());

    return ok({
      ok: reacted > 0 || captchaCount > 0,
      reacted,
      failed: results.filter((r) => !r.ok).length,
      captchaCount,
      results,
    });
  });

  guardedHandle("create-campaign", (_e, payload) => {
    const accountId = payload && payload.accountId;
    if (!validateAccountId(accountId)) return fail("account not found");
    const slot = getManaged().find((m) => m.id === accountId);
    if (!slot) return fail("account not found");

    const built = buildCampaignPayload(payload, slot);
    if (!built.message) return fail("Write a message to send.");
    const result = campaignRunner.create(built);
    if (result.error) {
      return fail(result.error, { rawCount: result.rawCount, filteredCount: result.filteredCount });
    }
    broadcastCampaigns(campaignRunner.snapshot());
    const campaign = campaignRunner.snapshot().find((c) => c.id === result.campaign.id);
    return ok({
      campaign,
      recipientCount: result.campaign.recipients.length,
      skippedByOptIn: result.skippedByOptIn || 0,
    });
  });

  guardedHandle("retry-campaign-failed", (_e, payload) => {
    const id = validateEntityId(payload && payload.id);
    if (!id) return fail("invalid id");
    const slot = getManaged().find((m) => m.id === (payload.accountId || getManaged()[0]?.id));
    if (!slot) return fail("no account");
    const msg = payload.message ? validateCampaignMessage(payload.message) : undefined;
    const result = campaignRunner.retryFailed(id, {
      accountId: slot.id,
      accountLabel: slot.label,
      lane: slot.client.lane,
      token: slot.client.token,
      message: msg,
    });
    if (!result || result.error) return fail(result?.error || "source campaign not found");
    broadcastCampaigns(campaignRunner.snapshot());
    return ok({ campaign: campaignRunner.snapshot().find((c) => c.id === result.campaign.id) });
  });

  guardedHandle("resolve-guild-members", async (_e, payload) => {
    const guildId = validateGuildId(payload && payload.guildId);
    const roleId = validateRoleId(payload && payload.roleId);
    const accountId = payload && payload.accountId;
    const slot =
      (validateAccountId(accountId) ? getManaged().find((m) => m.id === accountId) : null) || getManaged()[0];
    if (!slot || !guildId) return fail("account and guild ID required");
    if (!slot.client?.connected) {
      return fail("selected account is not connected — wait for it to come online or pick another account");
    }
    try {
      const members = await slot.client.fetchGuildMembers(guildId, { roleId });
      if (!members.length) {
        return fail(
          roleId
            ? "No members found with that role (or the account can't see that server's members)."
            : "No members found — the account may not be able to view that server's member list."
        );
      }
      return ok({ count: members.length, userIds: members.map((m) => m.userId) });
    } catch (err) {
      return fail(err.message);
    }
  });

  guardedHandle("get-opt-in-stats", () =>
    ok({
      count: optInStore.count(),
      users: optInStore.snapshot().slice(0, MAX_OPT_IN_USERS_RETURN),
    })
  );

  guardedHandle("start-campaign", async (_e, payload) => {
    const id = validateEntityId(payload && payload.id);
    if (!id) return fail("invalid id");
    const c = campaignRunner.get(id);
    if (c) {
      const slot = getManaged().find((m) => m.id === c.accountId);
      if (slot) c.token = slot.client.token;
    }
    const after = await campaignRunner.start(id);
    if (after && after.status === "failed" && after.errors.length) {
      return fail(after.errors[after.errors.length - 1]);
    }
    broadcastCampaigns(campaignRunner.snapshot());
    return ok();
  });

  guardedHandle("pause-campaign", (_e, payload) => {
    const id = validateEntityId(payload && payload.id);
    if (!id) return fail("invalid id");
    campaignRunner.pause(id);
    broadcastCampaigns(campaignRunner.snapshot());
    return ok();
  });

  guardedHandle("cancel-campaign", (_e, payload) => {
    const id = validateEntityId(payload && payload.id);
    if (!id) return fail("invalid id");
    campaignRunner.cancel(id);
    broadcastCampaigns(campaignRunner.snapshot());
    return ok();
  });

  guardedHandle("clear-campaign-history", () => {
    const removed = campaignRunner.clearHistory();
    const campaigns = campaignRunner.snapshot();
    broadcastCampaigns(campaigns);
    return ok({ removed, campaigns });
  });

  guardedHandle("probe-account-studio", async (_e, payload) => {
    const resolved = resolveStudioToken(payload);
    if (!resolved) return fail("paste a token or pick a managed account");
    try {
      const profile = await probeStudioPayload(resolved.token);
      return ok({ profile });
    } catch (err) {
      return fail(studioError(err));
    }
  });

  guardedHandle("update-account-studio-profile", async (_e, payload) => {
    const resolved = resolveStudioToken(payload);
    if (!resolved) return fail("session expired — connect again");
    const globalName = validateDisplayName(payload && payload.globalName);
    const username = validateUsername(payload && payload.username);
    const password =
      payload && payload.password !== undefined && payload.password !== null
        ? String(payload.password).trim()
        : undefined;
    if (payload && payload.username !== undefined && username === null) {
      return fail("username must be at least 2 characters");
    }
    if (globalName === undefined && username === undefined) return fail("nothing to update");
    try {
      const user = await patchProfile(resolved.token, { globalName, username, password });
      const profile = await probeStudioPayload(resolved.token);
      profile.avatarUrl = avatarUrl(user) || profile.avatarUrl;
      profile.globalName = user.global_name || null;
      profile.username = user.username;
      if (resolved.slot) {
        if (accountSync) {
          accountSync.applyProfileToSlot(
            resolved.slot,
            {
              userId: profile.userId,
              displayName: profile.globalName || profile.username,
              username: profile.username,
              avatarUrl: profile.avatarUrl,
            },
            { tokenStatus: "valid" }
          );
        } else {
          resolved.slot.label = profile.globalName || profile.username || resolved.slot.label;
        }
      }
      scheduleRefresh();
      return ok({ profile });
    } catch (err) {
      if (err.kind === "captcha") {
        const label = studioAccountLabel(resolved, payload);
        const body = {};
        if (globalName !== undefined) body.global_name = globalName;
        if (username !== undefined) body.username = username;
        if (password) body.password = password;
        return captchaStudioFail(resolved, err, {
          accountLabel: label,
          operation: "update_profile",
          operationLabel: "Update display name or username",
          method: "PATCH",
          path: "/users/@me",
          body,
          onSolved: async (result) => studioProfileAfterSolved(resolved, result),
        });
      }
      const msg = studioError(err);
      if (/username|too many|rate/i.test(msg)) {
        return fail(`${msg} — Discord limits username changes to roughly once every two weeks.`);
      }
      return fail(msg);
    }
  });

  guardedHandle("update-account-studio-status", async (_e, payload) => {
    const resolved = resolveStudioToken(payload);
    if (!resolved) return fail("session expired — connect again");
    const status = validateStatus(payload && payload.status) ? payload.status : null;
    if (!status) return fail("invalid status");
    try {
      await setStatusSetting(resolved.token, status);
      if (resolved.slot) await syncManagedStatus(resolved.slot, status);
      const profile = await probeStudioPayload(resolved.token);
      profile.status = status;
      return ok({ profile });
    } catch (err) {
      if (err.kind === "captcha") {
        const label = studioAccountLabel(resolved, payload);
        return captchaStudioFail(resolved, err, {
          accountLabel: label,
          operation: "update_status",
          operationLabel: `Set status to ${status}`,
          method: "PATCH",
          path: "/users/@me/settings",
          body: { status: String(status) },
          onSolved: async () => {
            if (resolved.slot) await syncManagedStatus(resolved.slot, status);
          },
        });
      }
      return fail(studioError(err));
    }
  });

  guardedHandle("update-account-studio-custom-status", async (_e, payload) => {
    const resolved = resolveStudioToken(payload);
    if (!resolved) return fail("session expired — connect again");
    const text = validateCustomStatusText(payload && payload.text);
    const emojiName =
      payload && payload.emojiName !== undefined
        ? validateCustomStatusText(payload.emojiName).slice(0, 32)
        : "";
    try {
      await setCustomStatus(resolved.token, { text, emojiName });
      if (resolved.slot) {
        applyCustomStatusToClient(resolved.slot.client, text, emojiName);
        scheduleRefresh();
      }
      const profile = await probeStudioPayload(resolved.token);
      return ok({ profile });
    } catch (err) {
      if (err.kind === "captcha") {
        const label = studioAccountLabel(resolved, payload);
        const customBody = buildCustomStatusBody({ text, emojiName });
        return captchaStudioFail(resolved, err, {
          accountLabel: label,
          operation: "update_custom_status",
          operationLabel: "Update custom status",
          method: "PATCH",
          path: "/users/@me/settings",
          body: { custom_status: customBody },
          onSolved: async () => {
            if (resolved.slot) {
              applyCustomStatusToClient(resolved.slot.client, text, emojiName);
              scheduleRefresh();
            }
          },
        });
      }
      return fail(studioError(err));
    }
  });

  guardedHandle("update-account-studio-avatar", async (_e, payload) => {
    const resolved = resolveStudioToken(payload);
    if (!resolved) return fail("session expired — connect again");
    const avatarDataUri = validateAvatarDataUri(payload && payload.avatarDataUri);
    if (payload && payload.avatarDataUri && avatarDataUri === null && payload.avatarDataUri !== null) {
      return fail("invalid image — use PNG, JPG, or GIF under 4 MB");
    }
    try {
      const user = await setAvatar(resolved.token, avatarDataUri);
      const profile = await probeStudioPayload(resolved.token);
      profile.avatarUrl = avatarUrl(user) || profile.avatarUrl;
      return ok({ profile });
    } catch (err) {
      if (err.kind === "captcha") {
        const label = studioAccountLabel(resolved, payload);
        return captchaStudioFail(resolved, err, {
          accountLabel: label,
          operation: "update_avatar",
          operationLabel: avatarDataUri ? "Update profile icon" : "Remove profile icon",
          method: "PATCH",
          path: "/users/@me",
          body: { avatar: avatarDataUri || null },
          onSolved: async (result) => studioProfileAfterSolved(resolved, result),
        });
      }
      return fail(studioError(err));
    }
  });

  guardedHandle("update-account-studio-hypesquad", async (_e, payload) => {
    const resolved = resolveStudioToken(payload);
    if (!resolved) return fail("session expired — connect again");
    const houseId = normalizeHypesquadHouse(payload && payload.houseId);
    if (houseId === undefined) return fail("Pick Bravery, Brilliance, Balance, or none.");
    const houseLabel =
      houseId === 1 ? "Bravery" : houseId === 2 ? "Brilliance" : houseId === 3 ? "Balance" : "none";
    try {
      await setHypesquadHouse(resolved.token, houseId);
      const profile = await probeStudioPayload(resolved.token);
      profile.hypesquadHouse = houseId;
      return ok({ profile });
    } catch (err) {
      if (err.kind === "captcha") {
        const label = studioAccountLabel(resolved, payload);
        return captchaStudioFail(resolved, err, {
          accountLabel: label,
          operation: "update_hypesquad",
          operationLabel: houseId ? `Set HypeSquad to ${houseLabel}` : "Leave HypeSquad",
          method: houseId ? "POST" : "DELETE",
          path: "/hypesquad/online",
          body: houseId ? { house_id: houseId } : undefined,
        });
      }
      return fail(studioError(err) || "Could not update HypeSquad house.");
    }
  });

  guardedHandle("update-account-studio-about", async (_e, payload) => {
    const resolved = resolveStudioToken(payload);
    if (!resolved) return fail("session expired — connect again");
    const bio = validateBio(payload && payload.bio);
    const pronouns = validatePronouns(payload && payload.pronouns);
    try {
      await patchUserProfile(resolved.token, { bio, pronouns });
      const profile = await probeStudioPayload(resolved.token);
      profile.bio = bio;
      profile.pronouns = pronouns;
      return ok({ profile });
    } catch (err) {
      if (err.kind === "captcha") {
        const label = studioAccountLabel(resolved, payload);
        return captchaStudioFail(resolved, err, {
          accountLabel: label,
          operation: "update_about",
          operationLabel: "Update bio or pronouns",
          method: "PATCH",
          path: "/users/@me/profile",
          body: { bio, pronouns },
        });
      }
      return fail(studioError(err) || "Could not update bio or pronouns.");
    }
  });

  guardedHandle("update-account-studio-clan", async (_e, payload) => {
    const resolved = resolveStudioToken(payload);
    if (!resolved) return fail("session expired — connect again");
    const guildId = payload && (payload.guildId === null || payload.guildId === "")
      ? null
      : validateGuildId(payload && payload.guildId);
    if (payload && payload.guildId && guildId === null) return fail("Pick a server for the tag, or none.");
    try {
      await setClanIdentity(resolved.token, guildId);
      const profile = await probeStudioPayload(resolved.token);
      if (guildId == null) {
        profile.clanGuildId = null;
        profile.clanTag = null;
      }
      return ok({ profile });
    } catch (err) {
      if (err.kind === "captcha") {
        const label = studioAccountLabel(resolved, payload);
        return captchaStudioFail(resolved, err, {
          accountLabel: label,
          operation: "update_clan",
          operationLabel: guildId ? "Set server tag" : "Clear server tag",
          method: "PUT",
          path: "/users/@me/clan",
          body: guildId
            ? { identity_guild_id: guildId, identity_enabled: true }
            : { identity_guild_id: null, identity_enabled: false },
        });
      }
      const msg = studioError(err);
      if (/premium|nitro|feature|identity/i.test(msg)) {
        return fail("That server has no tag enabled — pick one that shows a tag in Discord.");
      }
      return fail(msg || "Could not update server tag.");
    }
  });

  guardedHandle("join-account-studio-invite", async (_e, payload) => {
    const resolved = resolveStudioToken(payload);
    if (!resolved) return fail("session expired — connect again");
    const invite = validateInviteInput(payload && payload.invite);
    if (!invite) return fail("paste an invite link or code");
    const code = parseInviteCode(invite);
    if (!code) return fail("invalid invite link or code");
    const label = studioAccountLabel(resolved, payload);

    try {
      const joined = await joinInvite(resolved.token, invite, {
        discordSessionId: resolved.slot?.client?.sessionId || undefined,
      });
      const guilds = await fetchGuilds(resolved.token);
      const profile = await probeStudioPayload(resolved.token);
      profile.guilds = guilds;
      const { invitePreview: _preview, ...joinedInfo } = joined;
      return ok({ profile, joined: joinedInfo });
    } catch (err) {
      if (err.kind === "captcha") {
        return captchaStudioFail(resolved, err, {
          accountLabel: label,
          operation: "join_server",
          operationLabel: `Join server (${code})`,
          customRetry: async (token, captchaOpts) =>
            acceptGuildInvite(token, invite, {
              ...captchaOpts,
              discordSessionId: resolved.slot?.client?.sessionId || undefined,
            }),
          meta: { invite, code },
        });
      }
      return fail(err.studioMessage || formatJoinError(err) || studioError(err));
    }
  });

  guardedHandle("leave-account-studio-guild", async (_e, payload) => {
    const resolved = resolveStudioToken(payload);
    if (!resolved) return fail("session expired — connect again");
    const guildId = validateGuildId(payload && payload.guildId);
    if (!guildId) return fail("invalid server ID");
    try {
      await leaveGuild(resolved.token, guildId);
      const profile = await probeStudioPayload(resolved.token);
      return ok({ profile });
    } catch (err) {
      if (err.kind === "captcha") {
        const label = studioAccountLabel(resolved, payload);
        return captchaStudioFail(resolved, err, {
          accountLabel: label,
          operation: "leave_guild",
          operationLabel: "Leave server",
          method: "DELETE",
          path: `/users/@me/guilds/${guildId}`,
          body: undefined,
          meta: { guildId },
        });
      }
      return fail(studioError(err));
    }
  });

  guardedHandle("get-app-info", () =>
    ok({
      tokenEncryption: tokenVault.isEncryptionAvailable() ? "safeStorage" : "fallback",
      packaged: app.isPackaged,
    })
  );

  guardedHandle("get-checkpoints", () => ok({ checkpoints: checkpointStore.snapshot() }));

  guardedHandle("solve-checkpoint", async (_e, payload) => {
    const id = validateEntityId(payload && payload.id);
    if (!id) return fail("invalid checkpoint");
    let cp = checkpointStore.getInternal(id);
    if (!cp) return fail("checkpoint not found");
    const accountLabel = cp.accountLabel;
    const operation = cp.operation;
    const meta = cp.meta;

    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        cp = checkpointStore.getInternal(id);
        if (!cp) return fail("checkpoint not found");

        const captchaKey = await openCaptchaSolverWindow(
          {
            sitekey: cp.challenge?.sitekey,
            rqdata: cp.challenge?.rqdata,
            invisible: cp.challenge?.invisible,
            operationLabel: cp.operationLabel,
            inviteCode: meta?.code || null,
            largeLayout: cp.operation === "join_server",
            forceVisible: cp.operation === "join_server",
          },
          getLogWindow()
        );

        try {
          const result = await checkpointStore.solve(id, captchaKey);
          pushLog("[captcha]", `checkpoint solved for ${accountLabel}`, "online");
          broadcastCampaigns(campaignRunner.snapshot());
          broadcastCheckpoints(checkpointStore.snapshot());
          return ok({
            checkpoints: checkpointStore.snapshot(),
            solved: { operation, meta, result, accountLabel, operationLabel: cp.operationLabel },
          });
        } catch (err) {
          if (err.kind === "captcha" && attempt < 4) {
            pushLog(
              "[captcha]",
              `${accountLabel}: Discord rejected token — opening fresh challenge (${attempt + 2}/5)`,
              "connecting"
            );
            broadcastCheckpoints(checkpointStore.snapshot());
            continue;
          }
          throw err;
        }
      }
      return fail("Discord kept rejecting captcha — try again later or complete verification in the Discord app");
    } catch (err) {
      if (err.message === "Verification cancelled") {
        return fail("Verification cancelled");
      }
      return fail(err.message || "could not solve checkpoint");
    }
  });

  guardedHandle("dismiss-checkpoint", (_e, payload) => {
    const id = validateEntityId(payload && payload.id);
    if (!id) return fail("invalid checkpoint");
    checkpointStore.remove(id);
    broadcastCheckpoints(checkpointStore.snapshot());
    return ok({ checkpoints: checkpointStore.snapshot() });
  });
}

module.exports = { registerIpcHandlers };
