import { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Send, ChevronDown, Download, Square, Check, UserPlus } from "lucide-react";
import type { Account, Campaign, CaptchaCheckpoint, Lane, SendDistribution } from "../global";
import { cn } from "../lib/utils";
import { Dot } from "./status";
import { LaneBadge } from "./lanes";

const STATE_COLOR: Record<Account["state"], string> = {
  online: "var(--color-online)",
  connecting: "var(--color-idle)",
  offline: "var(--color-offline)",
};

function parseIdCount(text: string) {
  return [...new Set(text.split(/[\r\n,;\s]+/).map((s) => s.trim()).filter(Boolean))].length;
}

function statusLabel(status: Campaign["status"]) {
  if (status === "opening") return "Opening DMs…";
  if (status === "running") return "Sending…";
  if (status === "done") return "Done";
  if (status === "failed") return "Finished with errors";
  if (status === "cancelled") return "Stopped";
  if (status === "paused_captcha") return "Paused — CAPTCHA required";
  if (status === "paused_quarantine") return "Paused — rate limited";
  return status;
}

function statusBadgeClass(status: Campaign["status"]) {
  if (status === "running" || status === "opening") return "bg-online/15 text-online";
  if (status === "done") return "bg-accent/15 text-accent";
  return "bg-elevated text-muted";
}

function isAccountSelectable(a: Account) {
  return a.tokenStatus !== "invalid" && a.health !== "invalid";
}

function SendHistoryCard({
  c,
  title,
  busy,
  onVerify,
  onStop,
}: {
  c: Campaign;
  title: string;
  busy: boolean;
  onVerify?: (c: Campaign) => void;
  onStop?: (c: Campaign) => void;
}) {
  const canStop =
    onStop &&
    (c.status === "running" || c.status === "opening" || c.status === "queued" || c.status === "paused");

  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2.5">
      <div className="flex items-center gap-2">
        <span className="font-display text-[12.5px] font-semibold text-fg">{title}</span>
        <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase", statusBadgeClass(c.status))}>
          {statusLabel(c.status)}
        </span>
        <span className="flex-1" />
        {onVerify && c.status === "paused_captcha" && (
          <button
            title="Solve CAPTCHA checkpoint"
            disabled={busy}
            onClick={() => onVerify(c)}
            className="flex items-center gap-1 rounded-md border border-idle/40 bg-idle/10 px-2 py-1 text-[10px] text-idle hover:bg-idle/20 disabled:opacity-50"
          >
            Verify
          </button>
        )}
        {canStop && (
          <button
            title="Stop this send"
            disabled={busy}
            onClick={() => onStop(c)}
            className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[10px] text-muted hover:border-dnd hover:text-dnd disabled:opacity-50"
          >
            <Square className="size-3" /> Stop
          </button>
        )}
      </div>
      <p className="mt-1 text-[11px] text-muted">via {c.accountLabel}</p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-elevated">
        <div
          className="h-full bg-accent transition-all"
          style={{
            width: `${c.progress.total ? ((c.progress.sent + c.progress.failed) / c.progress.total) * 100 : 0}%`,
          }}
        />
      </div>
      <p className="mt-1 text-[10px] tabular-nums text-faint">
        {c.progress.sent} sent · {c.progress.failed} failed · {c.progress.total} total
      </p>
      {c.errors.length > 0 && (
        <p className="mt-1 line-clamp-2 text-[10px] text-dnd">{c.errors.join(" · ")}</p>
      )}
    </div>
  );
}

export function SendPanel({
  campaigns,
  accounts,
  lanes,
  checkpoints,
  onOpenCheckpoints,
}: {
  campaigns: Campaign[];
  accounts: Account[];
  lanes: Lane[];
  checkpoints?: CaptchaCheckpoint[];
  onOpenCheckpoints?: (checkpointId?: string) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const [message, setMessage] = useState("");
  const [recipients, setRecipients] = useState("");
  const [inviteLink, setInviteLink] = useState("");
  const [showImport, setShowImport] = useState(false);
  const [guildId, setGuildId] = useState("");
  const [roleId, setRoleId] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [distribution, setDistribution] = useState<SendDistribution>("split");

  const selectableAccounts = useMemo(() => accounts.filter(isAccountSelectable), [accounts]);

  const activeList = useMemo(
    () =>
      campaigns.filter(
        (c) => c.status === "running" || c.status === "opening" || c.status === "queued" || c.status === "paused"
      ),
    [campaigns]
  );

  const idCount = parseIdCount(recipients);
  const selectedCount = selectedIds.size;
  const sending = activeList.length > 0;

  const toggleAccount = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllSelectable = () => {
    setSelectedIds(new Set(selectableAccounts.map((a) => a.id)));
  };

  const clearSelection = () => setSelectedIds(new Set());

  const openVerify = (c: Campaign) => {
    const cp = checkpoints?.find((cp) => cp.meta && cp.meta.campaignId === c.id);
    onOpenCheckpoints?.(cp?.id);
  };

  const send = async () => {
    if (selectedCount === 0) {
      setNote("Pick at least one account to send from.");
      return;
    }
    if (!message.trim()) {
      setNote("Write a message first.");
      return;
    }
    if (idCount === 0) {
      setNote("Paste at least one user ID.");
      return;
    }
    if (
      distribution === "each" &&
      selectedCount > 1 &&
      !window.confirm(
        `Each of ${selectedCount} accounts will message all ${idCount} IDs (${selectedCount * idCount} total sends). Users may receive duplicate messages. Continue?`
      )
    ) {
      return;
    }
    setBusy(true);
    setNote(null);
    const res = await window.statusAPI.sendMessages({
      accountIds: [...selectedIds],
      message: message.trim(),
      recipients,
      distribution,
    });
    setBusy(false);
    if (res.ok) {
      const n = res.campaignCount ?? 1;
      const r = res.recipientCount ?? 0;
      const total = res.totalSends ?? r;
      let text =
        distribution === "each" && n > 1
          ? `${n} accounts each sending to ${r} IDs (${total} total sends)…`
          : `Sending to ${r} recipient${r === 1 ? "" : "s"} across ${n} account${n === 1 ? "" : "s"}…`;
      if (res.perAccount && res.perAccount.length > 1 && distribution === "split") {
        const split = res.perAccount.map((p) => `${p.accountLabel}: ${p.recipientCount}`).join(" · ");
        text += ` (${split})`;
      }
      if (res.warnings?.length) text += ` Warning: ${res.warnings[0]}`;
      setNote(text);
    } else {
      setNote(res.error || "Could not start send.");
    }
  };

  const resolveMembers = async () => {
    const pickId = selectedIds.size > 0 ? [...selectedIds][0] : selectableAccounts[0]?.id;
    if (!pickId) {
      setNote("Pick an account that's in that server first.");
      return;
    }
    if (!guildId.trim()) {
      setNote("Enter a server (guild) ID.");
      return;
    }
    setBusy(true);
    setNote(null);
    const res = await window.statusAPI.resolveGuildMembers({
      accountId: pickId,
      guildId: guildId.trim(),
      roleId: roleId.trim() || undefined,
    });
    setBusy(false);
    if (res.ok && res.userIds) {
      setRecipients(res.userIds.join("\n"));
      setNote(`Loaded ${res.count} member ID${res.count === 1 ? "" : "s"}.`);
    } else {
      setNote(res.error || "Could not load members — check server ID and account access.");
    }
  };

  const joinServers = async () => {
    if (selectedCount === 0) {
      setNote("Pick at least one account to join with.");
      return;
    }
    if (!inviteLink.trim()) {
      setNote("Paste a server invite link or code.");
      return;
    }
    setBusy(true);
    setNote(null);
    const res = await window.statusAPI.joinAccountsInvite({
      accountIds: [...selectedIds],
      invite: inviteLink.trim(),
    });
    setBusy(false);
    if (res.ok) {
      const j = res.joined ?? 0;
      const f = res.failed ?? 0;
      let text = `Joined ${j} account${j === 1 ? "" : "s"}`;
      if (f > 0) text += ` · ${f} failed`;
      if (res.captchaCount && res.captchaCount > 0) {
        text += ` · ${res.captchaCount} need CAPTCHA`;
        onOpenCheckpoints?.();
      }
      const firstOk = res.results?.find((r) => r.ok && r.guildName);
      if (firstOk?.guildName) text += ` (${firstOk.guildName})`;
      setNote(text);
    } else {
      setNote(res.error || "Could not join server.");
    }
  };

  const stopCampaign = async (c: Campaign) => {
    setBusy(true);
    await window.statusAPI.cancelCampaign(c.id);
    setBusy(false);
  };

  const stopAll = async () => {
    setBusy(true);
    for (const c of activeList) {
      await window.statusAPI.cancelCampaign(c.id);
    }
    setBusy(false);
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2.5">
        <Send className="size-4 text-accent" />
        <span className="font-display text-[13px] font-bold text-fg">Send messages</span>
        <span className="text-[11px] text-muted">Mass DM · multi join server</span>
      </div>

      <div className="border-b border-border p-4">
        <div className="flex flex-col gap-3">
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label className="text-[11px] font-medium text-muted">Send from accounts</label>
              <div className="flex items-center gap-2">
                <span className="text-[10px] tabular-nums text-faint">
                  {selectedCount} of {selectableAccounts.length} selected
                </span>
                <button
                  type="button"
                  disabled={sending || selectableAccounts.length === 0}
                  onClick={selectAllSelectable}
                  className="text-[10px] font-medium text-muted hover:text-fg disabled:opacity-50"
                >
                  All
                </button>
                <button
                  type="button"
                  disabled={sending || selectedCount === 0}
                  onClick={clearSelection}
                  className="text-[10px] font-medium text-muted hover:text-fg disabled:opacity-50"
                >
                  Clear
                </button>
              </div>
            </div>
            <div
              className={cn(
                "flex max-h-36 flex-col gap-1 overflow-y-auto rounded-md border border-border bg-elevated/40 p-1.5",
                sending && "opacity-60"
              )}
            >
              {selectableAccounts.length === 0 ? (
                <p className="px-2 py-3 text-center text-[11px] text-faint">No connected accounts available.</p>
              ) : (
                selectableAccounts.map((a) => {
                  const checked = selectedIds.has(a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      disabled={sending}
                      onClick={() => toggleAccount(a.id)}
                      className={cn(
                        "flex items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors",
                        checked ? "bg-accent/15 text-fg" : "hover:bg-surface"
                      )}
                    >
                      <span
                        className={cn(
                          "flex size-4 shrink-0 items-center justify-center rounded border",
                          checked ? "border-accent bg-accent text-white" : "border-border bg-surface"
                        )}
                      >
                        {checked && <Check className="size-2.5" strokeWidth={3} />}
                      </span>
                      <div className="relative shrink-0">
                        {a.avatarUrl ? (
                          <img
                            src={a.avatarUrl}
                            alt=""
                            className="size-7 rounded-full bg-elevated object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="flex size-7 items-center justify-center rounded-full bg-elevated text-[10px] font-semibold text-muted">
                            {(a.label || "?").slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <span className="absolute -bottom-0.5 -right-0.5">
                          <Dot
                            color={STATE_COLOR[a.state] ?? "var(--color-offline)"}
                            pulse={a.state === "connecting"}
                          />
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12px] font-medium leading-tight">{a.label}</div>
                        {a.username && (
                          <div className="truncate text-[10px] leading-tight text-faint">@{a.username}</div>
                        )}
                      </div>
                      <LaneBadge lane={a.lane || "general"} lanes={lanes} />
                    </button>
                  );
                })
              )}
            </div>
            <p className="mt-1 text-[10px] text-faint">
              Selected accounts are used for mass DMs and joining servers.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-medium text-muted">How to distribute IDs</label>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={sending}
                onClick={() => setDistribution("split")}
                className={cn(
                  "flex-1 rounded-md border px-3 py-2 text-left transition-colors",
                  distribution === "split"
                    ? "border-accent/50 bg-accent/10 text-fg"
                    : "border-border bg-elevated/40 text-muted hover:border-border-strong hover:text-fg"
                )}
              >
                <span className="text-[11px] font-semibold">Split evenly</span>
                <span className="mt-0.5 block text-[10px] text-faint">One message per user</span>
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => setDistribution("each")}
                className={cn(
                  "flex-1 rounded-md border px-3 py-2 text-left transition-colors",
                  distribution === "each"
                    ? "border-accent/50 bg-accent/10 text-fg"
                    : "border-border bg-elevated/40 text-muted hover:border-border-strong hover:text-fg"
                )}
              >
                <span className="text-[11px] font-semibold">Each account → all IDs</span>
                <span className="mt-0.5 block text-[10px] text-faint">Every account, full list</span>
              </button>
            </div>
            <p className="text-[10px] text-faint">
              {distribution === "split"
                ? "IDs split evenly — one message per user."
                : "Each account messages every ID — duplicates possible."}
            </p>
          </div>

          <textarea
            value={message}
            disabled={sending}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Your message — optional: {username} {userId} {displayName} {globalName} {lane}"
            className="h-24 resize-none rounded-md border border-border bg-elevated px-3 py-2 text-[12px] text-fg outline-none focus:border-accent disabled:opacity-60"
          />

          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-[11px] font-medium text-muted">Recipient user IDs</label>
                <span className="text-[10px] tabular-nums text-faint">{idCount} ID{idCount === 1 ? "" : "s"}</span>
              </div>
              <textarea
                value={recipients}
                disabled={sending}
                onChange={(e) => setRecipients(e.target.value)}
                spellCheck={false}
                placeholder="One per line, or comma-separated&#10;123456789012345678&#10;987654321098765432"
                className="h-28 resize-none rounded-md border border-border bg-elevated px-3 py-2 font-mono text-[11px] text-fg outline-none focus:border-accent disabled:opacity-60"
              />
            </div>

            <div className="flex flex-col">
              <label className="mb-1.5 text-[11px] font-medium text-muted">Server invite</label>
              <input
                value={inviteLink}
                disabled={busy || sending}
                onChange={(e) => setInviteLink(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && joinServers()}
                spellCheck={false}
                placeholder="discord.gg/invite or invite code"
                className="h-9 shrink-0 rounded-md border border-border bg-elevated px-3 font-mono text-[11px] text-fg outline-none focus:border-accent disabled:opacity-60"
              />
              <motion.button
                whileTap={{ scale: 0.96 }}
                disabled={busy || sending || selectedCount === 0 || !inviteLink.trim()}
                onClick={joinServers}
                className="mt-2 flex h-9 items-center justify-center gap-2 rounded-md border border-border bg-surface text-[12px] font-semibold text-fg hover:bg-elevated disabled:opacity-60"
              >
                <UserPlus className="size-3.5" />
                {busy ? "Joining…" : `Join server · ${selectedCount} account${selectedCount === 1 ? "" : "s"}`}
              </motion.button>
              <p className="mt-2 flex-1 text-[10px] leading-relaxed text-faint">
                Every selected account joins the same invite. Joins run one at a time (~1s apart).
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowImport((v) => !v)}
            className="flex items-center gap-1.5 text-[11px] text-muted hover:text-fg"
          >
            <ChevronDown className={cn("size-3.5 transition-transform", showImport && "rotate-180")} />
            Import from server
          </button>

          <AnimatePresence>
            {showImport && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden rounded-md border border-border bg-elevated/50 p-3"
              >
                <div className="flex flex-col gap-2">
                  <input
                    value={guildId}
                    onChange={(e) => setGuildId(e.target.value)}
                    placeholder="Server (guild) ID"
                    className="h-8 rounded-md border border-border bg-elevated px-2 font-mono text-[11px] text-fg outline-none"
                  />
                  <input
                    value={roleId}
                    onChange={(e) => setRoleId(e.target.value)}
                    placeholder="Role ID filter (optional)"
                    className="h-8 rounded-md border border-border bg-elevated px-2 font-mono text-[11px] text-fg outline-none"
                  />
                  <button
                    disabled={busy || sending}
                    onClick={resolveMembers}
                    className="flex h-8 items-center justify-center gap-1.5 rounded-md border border-border text-[11px] text-muted hover:bg-surface hover:text-fg disabled:opacity-50"
                  >
                    <Download className="size-3.5" /> Load member IDs
                  </button>
                  <p className="text-[10px] text-faint">
                    Uses the first selected account (or first available). That account must be in the server.
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="flex items-center gap-2">
            <motion.button
              whileTap={{ scale: 0.96 }}
              disabled={busy || sending || idCount === 0 || selectedCount === 0}
              onClick={send}
              className="flex h-9 flex-1 items-center justify-center gap-2 rounded-md bg-accent text-[12px] font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
            >
              <Send className="size-3.5" />
              {busy
                ? "Starting…"
                : sending
                  ? "Sending…"
                  : distribution === "each" && selectedCount > 1
                    ? `Send ${idCount || 0}×${selectedCount} (${(idCount || 0) * selectedCount})`
                    : `Send ${idCount || 0} ID${idCount === 1 ? "" : "s"} · ${selectedCount} account${selectedCount === 1 ? "" : "s"}`}
            </motion.button>
            {activeList.length > 0 && (
              <button
                onClick={stopAll}
                disabled={busy}
                className="flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-[11px] text-muted hover:border-dnd hover:text-dnd disabled:opacity-50"
              >
                <Square className="size-3" /> Stop all
              </button>
            )}
          </div>

          {note && <p className="text-[11px] text-muted">{note}</p>}
          <p className="text-[10px] text-faint">
            Sends slowly to stay safe — new DMs wait ~45s apart per account. Logs saved under data/campaigns/.
          </p>
        </div>
      </div>

      {activeList.length > 0 && (
        <div className="flex flex-col gap-2 p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-faint">
            In progress ({activeList.length})
          </span>
          {activeList.map((c) => (
            <SendHistoryCard
              key={c.id}
              c={c}
              title={c.name}
              busy={busy}
              onVerify={openVerify}
              onStop={stopCampaign}
            />
          ))}
        </div>
      )}
    </div>
  );
}
