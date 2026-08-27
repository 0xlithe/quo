import { useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo } from "react";

import { motion, AnimatePresence } from "framer-motion";

import {

  Settings,

  ChevronDown,

  Minus,

  Square,

  X,

  Users,

  Inbox,

  Ticket,

  Send,

  UserCircle,

  ShieldAlert,

} from "lucide-react";

import { Dot, StatusSelect } from "./components/status";

import { SettingsModal } from "./components/SettingsModal";

import { InboxPanel } from "./components/InboxPanel";

import { TicketsPanel } from "./components/TicketsPanel";

import { SendPanel } from "./components/SendPanel";

import { AccountStudioPanel } from "./components/AccountStudioPanel";

import { AccountRow } from "./components/AccountRow";

import { CheckpointModal } from "./components/CheckpointModal";
import { CheckpointBanner } from "./components/CheckpointBanner";
import { CheckpointToast } from "./components/CheckpointToast";
import { useCheckpointAutoOpen } from "./hooks/useCheckpointAutoOpen";
import { checkpointSolvedMessage } from "./lib/checkpoint-labels";

import { LaneSelect } from "./components/lanes";

import { cn } from "./lib/utils";

import type {

  Account,

  AccountState,
  InboxDm,

  Campaign,

  Lane,

  LogEntry,

  Ticket as TicketType,
  ClosedTicket,

  CaptchaCheckpoint,

  CaptchaSolvedPayload,

} from "./global";



const STATE_COLOR: Record<AccountState, string> = {

  online: "var(--color-online)",

  connecting: "var(--color-idle)",

  offline: "var(--color-offline)",

};



const MAX_LOG_ROWS = 500;

const LOG_HEIGHT = 200;



type TabId = "presence" | "inbox" | "tickets" | "send" | "studio";



const TABS: { id: TabId; label: string; icon: typeof Users }[] = [

  { id: "presence", label: "Presence", icon: Users },

  { id: "inbox", label: "Inbox", icon: Inbox },

  { id: "tickets", label: "Tickets", icon: Ticket },

  { id: "send", label: "Mass DM", icon: Send },

  { id: "studio", label: "Account", icon: UserCircle },

];



function WindowControls() {

  const base =

    "flex h-full w-[44px] items-center justify-center text-muted transition-colors";

  return (

    <div className="flex items-stretch [-webkit-app-region:no-drag]">

      <button

        onClick={() => window.statusAPI.winMinimize()}

        title="Minimize"

        className={cn(base, "hover:bg-elevated hover:text-fg")}

      >

        <Minus className="size-4" />

      </button>

      <button

        onClick={() => window.statusAPI.winMaximizeToggle()}

        title="Maximize"

        className={cn(base, "hover:bg-elevated hover:text-fg")}

      >

        <Square className="size-3" />

      </button>

      <button

        onClick={() => window.statusAPI.winClose()}

        title="Hide to tray (QuO keeps running)"

        className={cn(base, "hover:bg-[#e81123] hover:text-white")}

      >

        <X className="size-4" />

      </button>

    </div>

  );

}



function SetAll({ onCaptchaRequired }: { onCaptchaRequired?: (id?: string) => void }) {
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState(false);

  return (
    <StatusSelect
      key={resetKey}
      actionOnly
      disabled={busy}
      placeholder="Set all…"
      className="h-8 w-[140px]"
      onChange={async (v) => {
        setBusy(true);
        const res = await window.statusAPI.setAllStatus(v);
        setBusy(false);
        if (res.captchaCount && res.captchaCount > 0) {
          onCaptchaRequired?.();
        }
        setResetKey((k) => k + 1);
      }}
    />
  );
}



function LogPanel({ logs, open = true }: { logs: LogEntry[]; open?: boolean }) {

  const ref = useRef<HTMLDivElement>(null);

  const stick = useRef(true);



  useLayoutEffect(() => {

    const el = ref.current;

    if (el && stick.current) el.scrollTop = el.scrollHeight;

  }, [logs]);



  useEffect(() => {

    const el = ref.current;

    if (open && el && stick.current) {

      const t = setTimeout(() => {

        el.scrollTop = el.scrollHeight;

      }, 320);

      return () => clearTimeout(t);

    }

  }, [open]);



  const onScroll = () => {

    const el = ref.current;

    if (!el) return;

    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;

  };



  return (

    <div

      ref={ref}

      onScroll={onScroll}

      className="h-full overflow-y-auto px-4 py-2 font-mono text-[12px] leading-[1.55]"

    >

      {logs.map((l, i) => (

        <div key={i} className="flex gap-2 whitespace-pre-wrap break-words py-px">

          <span style={{ color: STATE_COLOR[l.state] ?? "var(--color-offline)" }}>●</span>

          <span className="text-faint">{l.time}</span>

          <span className="shrink-0 font-semibold text-accent">

            {l.name.padEnd(16).slice(0, 16)}

          </span>

          <span className="font-sans text-muted">{l.msg}</span>

        </div>

      ))}

    </div>

  );

}



export default function App() {

  const [tab, setTab] = useState<TabId>("presence");

  const [accounts, setAccounts] = useState<Account[]>([]);

  const [lanes, setLanes] = useState<Lane[]>([]);

  const [inboxDms, setInboxDms] = useState<InboxDm[]>([]);

  const [inboxUnread, setInboxUnread] = useState(0);

  const [tickets, setTickets] = useState<TicketType[]>([]);
  const [closedTickets, setClosedTickets] = useState<ClosedTicket[]>([]);

  const [campaigns, setCampaigns] = useState<Campaign[]>([]);

  const [logs, setLogs] = useState<LogEntry[]>([]);

  const [summary, setSummary] = useState("starting…");

  const [settingsOpen, setSettingsOpen] = useState(false);

  const [logOpen, setLogOpen] = useState(false);

  const [alertsUnread, setAlertsUnread] = useState(0);

  const [optInCount, setOptInCount] = useState(0);

  const [checkpoints, setCheckpoints] = useState<CaptchaCheckpoint[]>([]);

  const [checkpointsOpen, setCheckpointsOpen] = useState(false);

  const [highlightCheckpoint, setHighlightCheckpoint] = useState<string | null>(null);

  const [studioRefreshKey, setStudioRefreshKey] = useState(0);

  const [invalidFlash, setInvalidFlash] = useState<string | null>(null);

  const [checkpointToast, setCheckpointToast] = useState<string | null>(null);

  const [showSessionPending, setShowSessionPending] = useState(false);
  const [vaultEncryption, setVaultEncryption] = useState<"safeStorage" | "fallback" | null>(null);

  const openCheckpoints = useCallback((id?: string) => {

    setShowSessionPending(false);

    setHighlightCheckpoint(id || null);

    setCheckpointsOpen(true);

  }, []);

  const pendingOnBoot = useCheckpointAutoOpen(checkpoints, (id) => openCheckpoints(id));

  useEffect(() => {

    if (pendingOnBoot > 0) setShowSessionPending(true);

  }, [pendingOnBoot]);

  const sendPausedForCaptcha = useMemo(

    () => campaigns.some((c) => c.status === "paused_captcha"),

    [campaigns]

  );

  const handleCheckpointSolved = (solved: CaptchaSolvedPayload) => {

    setCheckpointToast(checkpointSolvedMessage(solved));

    window.setTimeout(() => setCheckpointToast(null), 4500);

    if (
      solved.operation === "join_server" ||
      solved.operation === "update_profile" ||
      solved.operation === "update_avatar" ||
      solved.operation === "update_status" ||
      solved.operation === "update_custom_status" ||
      solved.operation === "update_hypesquad" ||
      solved.operation === "update_about" ||
      solved.operation === "update_clan"
    ) {
      setStudioRefreshKey((k) => k + 1);
    }

  };



  useEffect(() => {

    const offs = [

      window.statusAPI.onAccounts(setAccounts),

      window.statusAPI.onSummary(setSummary),

      window.statusAPI.onLanes(setLanes),

      window.statusAPI.onAlerts(({ unread }) => setAlertsUnread(unread)),

      window.statusAPI.onOptIn(({ count }) => setOptInCount(count)),

      window.statusAPI.onInboxDms(({ dms, unread: u }) => {

        setInboxDms(dms);

        setInboxUnread(u);

      }),

      window.statusAPI.onTickets(setTickets),
      window.statusAPI.onClosedTickets(setClosedTickets),

      window.statusAPI.onCampaigns(setCampaigns),

      window.statusAPI.onCheckpoints(setCheckpoints),

      window.statusAPI.onInit((entries) => setLogs(entries.slice(-MAX_LOG_ROWS))),

      window.statusAPI.onLog((entry) =>

        setLogs((prev) => {

          const next = prev.length >= MAX_LOG_ROWS ? prev.slice(prev.length - MAX_LOG_ROWS + 1) : prev;

          return [...next, entry];

        })

      ),

      window.statusAPI.onAccountInvalid((payload) => {

        setInvalidFlash(payload.label);

        setTab("presence");

        window.setTimeout(() => setInvalidFlash(null), 8000);

      }),

    ];

    window.statusAPI.ready();

    window.statusAPI.getAppInfo().then((res) => {
      if (res.ok) setVaultEncryption(res.tokenEncryption);
    });

    window.statusAPI.getCheckpoints().then((res) => {

      if (res.ok) setCheckpoints(res.checkpoints);

    });

    return () => offs.forEach((o) => o());

  }, []);



  const onlineCount = accounts.filter((a) => a.state === "online").length;

  const openTickets = tickets.length;



  return (

    <div className="relative flex h-full flex-col bg-bg">

      <header className="flex h-12 shrink-0 items-stretch border-b border-border bg-bg/80 [-webkit-app-region:drag]">

        <div className="flex flex-1 items-center gap-3 px-4">

          <div className="flex items-center gap-2.5">

            <img

              src="/logo.png"

              alt="QuO"

              draggable={false}

              decoding="async"

              className="h-6 w-auto select-none"

            />

          </div>



          <div className="flex items-center gap-2 rounded-full border border-border bg-surface px-2.5 py-1">

            <Dot color={onlineCount > 0 ? "var(--color-online)" : "var(--color-offline)"} />

            <span className="text-[11.5px] font-medium tabular-nums text-muted">{summary}</span>

            {alertsUnread > 0 && (
              <span className="rounded-full bg-dnd/20 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-dnd">
                {alertsUnread} alert{alertsUnread === 1 ? "" : "s"}
              </span>
            )}

            {optInCount > 0 && (
              <span className="text-[10px] tabular-nums text-faint">{optInCount} opted-in</span>
            )}

            {checkpoints.length > 0 && (
              <button
                type="button"
                onClick={() => openCheckpoints()}
                className="flex items-center gap-1 rounded-full border border-idle/40 bg-idle/10 px-2 py-0.5 text-[10px] font-semibold text-idle transition-colors hover:bg-idle/20"
              >
                <ShieldAlert className="size-3" />
                {checkpoints.length} checkpoint{checkpoints.length === 1 ? "" : "s"}
              </button>
            )}

          </div>



          <div className="flex-1" />



          <div className="flex items-center gap-2 [-webkit-app-region:no-drag]">

            <SetAll onCaptchaRequired={openCheckpoints} />

            <motion.button

              whileTap={{ scale: 0.92 }}

              onClick={() => setSettingsOpen(true)}

              title="Settings"

              className="flex size-8 items-center justify-center rounded-md border border-border bg-elevated text-muted transition-colors hover:border-border-strong hover:text-fg"

            >

              <Settings className="size-4" />

            </motion.button>

          </div>

        </div>

        <WindowControls />

      </header>



      {vaultEncryption === "fallback" && (
        <div className="flex shrink-0 items-center gap-2 border-b border-idle/30 bg-idle/5 px-4 py-1.5 text-[11px] text-idle/90">
          <ShieldAlert className="size-3 shrink-0 opacity-80" />
          <span>
            OS encryption unavailable — tokens use a local fallback key. Use a machine with Windows/macOS credential
            storage for stronger protection.
          </span>
        </div>
      )}

      {invalidFlash && (

        <div className="flex shrink-0 items-center gap-2 border-b border-dnd/20 bg-dnd/5 px-4 py-1.5 text-[11px] text-dnd/90">

          <ShieldAlert className="size-3 shrink-0 opacity-80" />

          <span className="truncate">

            {invalidFlash} — invalid token. Update in Settings or remove the account.

          </span>

        </div>

      )}



      {checkpoints.length > 0 && !checkpointsOpen && (
        <CheckpointBanner
          count={checkpoints.length}
          sendPaused={sendPausedForCaptcha}
          pendingFromSession={showSessionPending}
          onOpen={() => openCheckpoints()}
        />
      )}



      <nav className="flex shrink-0 gap-1 border-b border-border bg-surface px-4 py-1.5">

        {TABS.map(({ id, label, icon: Icon }) => (

          <button

            key={id}

            onClick={() => setTab(id)}

            className={cn(

              "relative flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors",

              tab === id ? "bg-elevated text-fg" : "text-muted hover:text-fg"

            )}

          >

            <Icon className="size-3.5" />

            {label}

            {id === "inbox" && inboxUnread > 0 && (

              <span className="ml-0.5 rounded-full bg-accent px-1.5 text-[9px] font-bold text-white">

                {inboxUnread > 99 ? "99+" : inboxUnread}

              </span>

            )}

            {id === "tickets" && openTickets > 0 && (

              <span className="ml-0.5 rounded-full bg-idle/80 px-1.5 text-[9px] font-bold text-bg">

                {openTickets}

              </span>

            )}

          </button>

        ))}

      </nav>



      <section className="min-h-0 flex-1 overflow-hidden">

        {tab === "presence" && (

          <div className="h-full overflow-y-auto px-4 py-3">

            {accounts.length === 0 ? (

              <div className="flex h-24 items-center justify-center text-[12.5px] text-faint">

                Waiting for accounts to connect…

              </div>

            ) : (

              <motion.div layout className="flex flex-col gap-2">

                <AnimatePresence initial={false}>

                  {accounts.map((a) => (

                    <AccountRow
                      key={a.id}
                      account={a}
                      lanes={lanes}
                      refreshKey={studioRefreshKey}
                      onCaptchaRequired={openCheckpoints}
                    />

                  ))}

                </AnimatePresence>

              </motion.div>

            )}

          </div>

        )}

        {tab === "inbox" && (

          <InboxPanel dms={inboxDms} accounts={accounts} />

        )}

        {tab === "tickets" && (

          <TicketsPanel tickets={tickets} closedTickets={closedTickets} />

        )}

        {tab === "send" && (
          <SendPanel
            campaigns={campaigns}
            accounts={accounts}
            lanes={lanes}
            checkpoints={checkpoints}
            onOpenCheckpoints={openCheckpoints}
          />
        )}

        {tab === "studio" && (
          <AccountStudioPanel
            accounts={accounts}
            lanes={lanes}
            refreshKey={studioRefreshKey}
            onCaptchaRequired={openCheckpoints}
          />
        )}

      </section>



      <button

        onClick={() => setLogOpen((o) => !o)}

        className="flex shrink-0 items-center gap-2 border-y border-border bg-surface px-4 py-1.5 text-left transition-colors hover:bg-elevated"

      >

        <motion.span

          animate={{ rotate: logOpen ? 0 : -90 }}

          transition={{ duration: 0.25, ease: "easeInOut" }}

          className="flex text-faint"

        >

          <ChevronDown className="size-3.5" />

        </motion.span>

        <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-faint">

          Activity log

        </span>

        <span className="flex-1" />

        <span className="text-[10.5px] tabular-nums text-faint">{logs.length}</span>

      </button>



      <motion.div

        initial={false}

        animate={{ height: logOpen ? LOG_HEIGHT : 0 }}

        transition={{ duration: 0.3, ease: [0.4, 0, 0.2, 1] }}

        style={{ overflow: "hidden" }}

        className="shrink-0 bg-bg"

      >

        <div style={{ height: LOG_HEIGHT }}>

          <LogPanel logs={logs} open={logOpen} />

        </div>

      </motion.div>



      <SettingsModal

        open={settingsOpen}

        onClose={() => setSettingsOpen(false)}

        accounts={accounts}

        lanes={lanes}

      />

      <CheckpointModal
        open={checkpointsOpen}
        checkpoints={checkpoints}
        highlightId={highlightCheckpoint}
        onClose={() => {
          setCheckpointsOpen(false);
          setHighlightCheckpoint(null);
        }}
        onSolved={handleCheckpointSolved}
      />

      <CheckpointToast message={checkpointToast} />

    </div>

  );

}


