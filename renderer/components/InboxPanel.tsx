import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Inbox, CheckCheck, RotateCw } from "lucide-react";
import type { Account, InboxDm } from "../global";
import { cn } from "../lib/utils";
import { Dot } from "./status";

const STATE_COLOR: Record<Account["state"], string> = {
  online: "var(--color-online)",
  connecting: "var(--color-idle)",
  offline: "var(--color-offline)",
};

function timeAgo(ts: number) {
  if (!ts) return "";
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function dmHeading(d: InboxDm) {
  if (d.isGroup) {
    return (
      <>
        from {d.peerName}
        <span className="ml-1 text-[10px] font-normal text-faint">group</span>
      </>
    );
  }
  if (d.lastMessageInbound) {
    return <>from {d.peerName}</>;
  }
  return (
    <>
      to {d.peerName}
      {d.peerUsername && <span className="ml-1 font-normal text-faint">@{d.peerUsername}</span>}
    </>
  );
}

export function InboxPanel({
  dms,
  accounts,
}: {
  dms: InboxDm[];
  accounts: Account[];
}) {
  const [selectedAccountId, setSelectedAccountId] = useState<number | null>(null);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    if (accounts.length === 0) {
      setSelectedAccountId(null);
      return;
    }
    if (selectedAccountId == null || !accounts.some((a) => a.id === selectedAccountId)) {
      setSelectedAccountId(accounts[0].id);
    }
  }, [accounts, selectedAccountId]);

  const unreadByAccount = useMemo(() => {
    const map = new Map<number, number>();
    for (const d of dms) {
      if (!d.read) map.set(d.accountId, (map.get(d.accountId) || 0) + 1);
    }
    return map;
  }, [dms]);

  const selectedAccount = accounts.find((a) => a.id === selectedAccountId) ?? null;
  const accountDms = useMemo(() => {
    if (selectedAccountId == null) return [];
    return dms.filter((d) => d.accountId === selectedAccountId);
  }, [dms, selectedAccountId]);

  const accountUnread = selectedAccountId != null ? unreadByAccount.get(selectedAccountId) || 0 : 0;

  const sync = async () => {
    setSyncing(true);
    await window.statusAPI.syncInbox();
    setSyncing(false);
  };

  const markAllRead = async () => {
    if (selectedAccountId == null) return;
    await window.statusAPI.markAllInboxRead(selectedAccountId);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2.5">
        <Inbox className="size-4 text-accent" />
        <span className="font-display text-[13px] font-bold text-fg">
          {selectedAccount ? `${selectedAccount.label} inbox` : "Inbox"}
        </span>
        <span className="text-[11px] text-muted">
          {accountDms.length} conversation{accountDms.length === 1 ? "" : "s"}
        </span>
        {accountUnread > 0 && (
          <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-white">{accountUnread}</span>
        )}
        <div className="flex-1" />
        <button
          disabled={syncing || selectedAccountId == null}
          onClick={sync}
          className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] text-muted hover:bg-elevated hover:text-fg disabled:opacity-50"
        >
          <RotateCw className={cn("size-3", syncing && "animate-spin")} /> Sync
        </button>
        <button
          disabled={selectedAccountId == null || accountUnread === 0}
          onClick={markAllRead}
          className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] text-muted hover:bg-elevated hover:text-fg disabled:opacity-50"
        >
          <CheckCheck className="size-3" /> Mark all read
        </button>
      </div>

      <div className="shrink-0 border-b border-border px-4 py-2.5">
        <div className="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-faint">Accounts</div>
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          {accounts.length === 0 ? (
            <p className="text-[11px] text-faint">No accounts connected.</p>
          ) : (
            accounts.map((a) => {
              const selected = a.id === selectedAccountId;
              const unread = unreadByAccount.get(a.id) || 0;
              const hasUnread = unread > 0;
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setSelectedAccountId(a.id)}
                  className={cn(
                    "flex shrink-0 items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-all",
                    selected
                      ? "border-accent bg-accent text-white"
                      : "border-border bg-elevated text-muted hover:bg-surface hover:text-fg",
                    hasUnread && "shadow-[0_0_14px_rgba(245,166,35,0.4)] ring-1 ring-idle/45"
                  )}
                >
                  <div className="relative shrink-0">
                    {a.avatarUrl ? (
                      <img
                        src={a.avatarUrl}
                        alt=""
                        className="size-7 rounded-full bg-elevated object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div
                        className={cn(
                          "flex size-7 items-center justify-center rounded-full text-[10px] font-semibold",
                          selected ? "bg-white/20 text-white" : "bg-surface text-muted"
                        )}
                      >
                        {(a.label || "?").slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <span className="absolute -bottom-0.5 -right-0.5">
                      <Dot color={STATE_COLOR[a.state] ?? "var(--color-offline)"} pulse={a.state === "connecting"} />
                    </span>
                  </div>
                  <div className="min-w-0 text-left">
                    <div
                      className={cn(
                        "max-w-[9rem] truncate text-[11.5px] font-semibold leading-tight",
                        selected ? "text-white" : "text-fg"
                      )}
                    >
                      {a.label}
                    </div>
                    {a.username && (
                      <div
                        className={cn(
                          "max-w-[9rem] truncate text-[10px] leading-tight",
                          selected ? "text-white/70" : "text-faint"
                        )}
                      >
                        @{a.username}
                      </div>
                    )}
                  </div>
                  {hasUnread && (
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.5 text-[9px] font-bold tabular-nums",
                        selected ? "bg-white/20 text-white" : "bg-idle/20 text-idle"
                      )}
                    >
                      {unread > 99 ? "99+" : unread}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
        <AnimatePresence initial={false}>
          {selectedAccountId == null ? (
            <div className="flex h-32 items-center justify-center text-[12px] text-faint">Select an account above.</div>
          ) : accountDms.length === 0 ? (
            <div className="flex h-32 flex-col items-center justify-center gap-1 text-center text-[12px] text-faint">
              <p>No DMs for {selectedAccount?.label || "this account"} yet.</p>
              <p className="text-[11px]">Personal messages appear here as they arrive, or after Sync.</p>
            </div>
          ) : (
            accountDms.map((d) => (
              <motion.button
                key={d.id}
                layout
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                onClick={() => window.statusAPI.markInboxRead(d.id)}
                className={cn(
                  "mb-2 flex w-full flex-col gap-1 rounded-lg border px-3 py-2.5 text-left transition-colors",
                  d.read ? "border-border bg-surface opacity-75" : "border-accent/30 bg-elevated"
                )}
              >
                <div className="flex items-center gap-2">
                  {!d.read && <span className="size-1.5 shrink-0 rounded-full bg-accent" />}
                  <span className="truncate font-display text-[12.5px] font-semibold text-fg">{dmHeading(d)}</span>
                  <span className="flex-1" />
                  <span className="shrink-0 text-[10px] tabular-nums text-faint">{timeAgo(d.lastMessageAt)}</span>
                </div>
                <p className="line-clamp-2 text-[11.5px] text-muted">{d.lastMessage || "—"}</p>
              </motion.button>
            ))
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
