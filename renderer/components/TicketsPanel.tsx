import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Ticket, CheckCircle2, Lock, Trash2 } from "lucide-react";
import { LaneBadge, PriorityBadge } from "./lanes";
import type { ClosedTicket, Lane, Ticket as TicketType, TicketMessage } from "../global";
import { cn } from "../lib/utils";

type TicketView = "open" | "closed";

function formatTime(ts: number) {
  try {
    return new Date(ts).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
}

function MessageLog({ messages }: { messages: TicketMessage[] }) {
  if (!messages.length) {
    return <p className="mt-2 text-[10.5px] italic text-faint">No messages cached.</p>;
  }
  return (
    <div className="mt-2 max-h-36 space-y-1.5 overflow-y-auto rounded-md border border-border bg-elevated/40 p-2">
      {messages.map((m, i) => (
        <div key={m.messageId || i} className="text-[10.5px] leading-relaxed">
          <span className="font-medium text-muted">{m.authorName || "Unknown"}</span>
          <span className="text-faint"> · {formatTime(m.timestamp)}</span>
          <p className="whitespace-pre-wrap break-words text-fg/90">{m.content || "—"}</p>
        </div>
      ))}
    </div>
  );
}

export function TicketsPanel({
  tickets,
  closedTickets,
}: {
  tickets: TicketType[];
  closedTickets: ClosedTicket[];
}) {
  const [view, setView] = useState<TicketView>("open");
  const [laneFilter, setLaneFilter] = useState("all");
  const [ticketToolEnabled, setTicketToolEnabled] = useState(false);
  const [serverName, setServerName] = useState("Splyc Clipping");
  const [lanes, setLanes] = useState<Lane[]>([
    { id: "billing", label: "Billing" },
    { id: "account", label: "Account" },
    { id: "general", label: "General" },
  ]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    window.statusAPI.getTicketToolConfig().then((cfg) => {
      if (cfg.ok) {
        setTicketToolEnabled(cfg.enabled);
        if (cfg.serverName) setServerName(cfg.serverName);
        if (cfg.lanes?.length) setLanes(cfg.lanes);
      }
    });
  }, []);

  const closeInDiscord = async (t: TicketType) => {
    setBusyId(t.id);
    setNote(null);
    const res = await window.statusAPI.closeTicketTool(t.id);
    setBusyId(null);
    if (res.ok) {
      setNote(`Closed "${t.name}" — saved to Closed history.`);
    } else {
      setNote(res.error || "Could not close ticket.");
    }
  };

  const deleteInDiscord = async (t: TicketType) => {
    if (!window.confirm(`Delete "${t.name}" in Discord? History will be saved under Closed.`)) return;
    setBusyId(t.id);
    setNote(null);
    const res = await window.statusAPI.deleteTicketTool(t.id);
    setBusyId(null);
    if (res.ok) {
      setNote(`Deleted "${t.name}" — saved to Closed history.`);
    } else {
      setNote(res.error || "Could not delete ticket.");
    }
  };

  const resolveLocal = async (t: TicketType) => {
    setBusyId(t.id);
    setNote(null);
    const res = await window.statusAPI.resolveTicket(t.id);
    setBusyId(null);
    if (res.ok) {
      setNote(`Resolved "${t.name}" — saved to Closed history.`);
    } else {
      setNote("Could not resolve ticket.");
    }
  };

  const isClosedView = view === "closed";
  const showToolActions = ticketToolEnabled;
  const laneFilters = ["all", ...lanes.map((l) => l.id)];
  const openFiltered = laneFilter === "all" ? tickets : tickets.filter((t) => t.lane === laneFilter);
  const closedFiltered = laneFilter === "all" ? closedTickets : closedTickets.filter((t) => t.lane === laneFilter);

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2.5">
        <Ticket className="size-4 text-accent" />
        <span className="font-display text-[13px] font-bold text-fg">{serverName} tickets</span>
        <span className="text-[11px] text-muted">{tickets.length} open</span>
        {closedTickets.length > 0 && (
          <span className="text-[11px] text-faint">· {closedTickets.length} closed</span>
        )}
        {ticketToolEnabled && (
          <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-medium text-accent">Ticket Tool</span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1 border-b border-border px-4 py-2">
        {(["open", "closed"] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setView(tab)}
            className={cn(
              "shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium capitalize transition-colors",
              view === tab ? "bg-accent text-white" : "bg-elevated text-muted hover:text-fg"
            )}
          >
            {tab}
          </button>
        ))}
        {isClosedView && closedTickets.length > 0 && (
          <button
            onClick={() => window.statusAPI.clearClosedTickets()}
            className="ml-auto shrink-0 rounded-full px-2.5 py-1 text-[11px] text-muted hover:text-dnd"
          >
            Clear history
          </button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border px-4 py-2">
        {laneFilters.map((f) => (
          <button
            key={f}
            onClick={() => setLaneFilter(f)}
            className={cn(
              "shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
              laneFilter === f ? "bg-accent/20 text-accent" : "bg-elevated text-muted hover:text-fg"
            )}
          >
            {f === "all" ? "All" : lanes.find((l) => l.id === f)?.label || f}
          </button>
        ))}
      </div>

      {note && <div className="shrink-0 border-b border-border px-4 py-2 text-[11px] text-muted">{note}</div>}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
        <AnimatePresence initial={false}>
          {!isClosedView && openFiltered.length === 0 && (
            <div className="flex h-32 flex-col items-center justify-center gap-1 text-center text-[12px] text-faint">
              <p>No open tickets{laneFilter !== "all" ? ` in ${lanes.find((l) => l.id === laneFilter)?.label || laneFilter}` : ""}.</p>
              <p className="text-[11px]">QuO sorts tickets by message content into Billing, Account, or General.</p>
            </div>
          )}
          {isClosedView && closedFiltered.length === 0 && (
            <div className="flex h-32 items-center justify-center text-[12px] text-faint">
              No closed tickets{laneFilter !== "all" ? ` in ${lanes.find((l) => l.id === laneFilter)?.label || laneFilter}` : ""} yet.
            </div>
          )}

          {!isClosedView &&
            openFiltered.map((t) => {
              const busy = busyId === t.id;

              return (
                <motion.div
                  key={t.id}
                  layout
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mb-2 rounded-lg border border-border bg-surface px-3 py-2.5"
                >
                  <div className="flex items-center gap-2">
                    <span className="truncate font-display text-[12.5px] font-semibold text-fg">#{t.name}</span>
                    <LaneBadge lane={t.lane} lanes={lanes} />
                    <PriorityBadge priority={t.priority} />
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                        t.status === "assigned" ? "bg-online/15 text-online" : "bg-idle/15 text-idle"
                      )}
                    >
                      {t.status}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11.5px] text-muted">{t.lastMessage}</p>
                  <MessageLog messages={t.messages || []} />
                  <div className="mt-2 flex items-center justify-end gap-2">
                    {showToolActions ? (
                      <>
                        <button
                          disabled={busy}
                          onClick={() => closeInDiscord(t)}
                          title="Close in Discord ($close)"
                          className="flex size-7 items-center justify-center rounded-md border border-border text-muted hover:bg-online/10 hover:text-online disabled:opacity-50"
                        >
                          <Lock className="size-3.5" />
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => deleteInDiscord(t)}
                          title="Delete in Discord ($delete)"
                          className="flex size-7 items-center justify-center rounded-md border border-border text-muted hover:bg-dnd/10 hover:text-dnd disabled:opacity-50"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </>
                    ) : (
                      <button
                        disabled={busy}
                        onClick={() => resolveLocal(t)}
                        title="Resolve and save to Closed"
                        className="flex size-7 items-center justify-center rounded-md border border-border text-muted hover:bg-online/10 hover:text-online disabled:opacity-50"
                      >
                        <CheckCircle2 className="size-3.5" />
                      </button>
                    )}
                  </div>
                </motion.div>
              );
            })}

          {isClosedView &&
            closedFiltered.map((t) => (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                className="mb-2 rounded-lg border border-border bg-surface px-3 py-2.5"
              >
                <div className="flex items-center gap-2">
                  <span className="truncate font-display text-[12.5px] font-semibold text-fg">#{t.name}</span>
                  <LaneBadge lane={t.lane} lanes={lanes} />
                  <span className="rounded bg-faint/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-faint">
                    closed
                  </span>
                </div>
                <p className="mt-1 text-[10.5px] text-faint">
                  {t.closedAt ? formatTime(t.closedAt) : ""}
                  {t.closeReason ? ` · ${t.closeReason.replace(/-/g, " ")}` : ""}
                </p>
                <MessageLog messages={t.messages || []} />
              </motion.div>
            ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
