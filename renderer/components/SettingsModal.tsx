import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Plus, Trash2, Eye, EyeOff, RefreshCw } from "lucide-react";
import { Dot, StatusSelect, STATUS_META } from "./status";
import { LaneSelect } from "./lanes";
import { cn } from "../lib/utils";
import type { Account, StatusValue, Lane } from "../global";

export function SettingsModal({
  open,
  onClose,
  accounts,
  lanes,
}: {
  open: boolean;
  onClose: () => void;
  accounts: Account[];
  lanes: Lane[];
}) {
  const [tokenText, setTokenText] = useState("");
  const [status, setStatus] = useState<StatusValue>("online");
  const [lane, setLane] = useState("general");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [showTokens, setShowTokens] = useState(false);

  useEffect(() => {
    if (!open) setShowTokens(false);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const add = async () => {
    const tokens = tokenText
      .split(/[\r\n]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (tokens.length === 0) {
      setNote("Paste at least one token.");
      return;
    }
    setBusy(true);
    setNote(null);
    const res = await window.statusAPI.addAccounts(tokens, status, lane);
    setBusy(false);
    if (res.added > 0) {
      setTokenText("");
      const skipped = tokens.length - res.added;
      setNote(`Added ${res.added}${skipped > 0 ? ` · skipped ${skipped} (duplicate/empty)` : ""}.`);
    } else {
      setNote("Nothing added — tokens may already exist.");
    }
  };

  const validateAll = async (deep = false) => {
    setBusy(true);
    setNote(null);
    const res = await window.statusAPI.validateAllAccounts(deep);
    setBusy(false);
    if (res.ok) {
      const count = res.results?.length ?? 0;
      const issues = res.invalid ?? 0;
      setNote(`Validated ${count} account(s) · ${issues} issue(s).`);
    } else {
      setNote(res.error || "Validation failed.");
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="absolute inset-0 z-50 flex items-start justify-center p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
        >
          <div
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            className="relative mt-6 w-full max-w-[460px] overflow-hidden rounded-xl border border-border bg-surface shadow-2xl"
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -6 }}
            transition={{ type: "spring", stiffness: 460, damping: 34 }}
          >
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <h2 className="font-display text-[14px] font-bold tracking-tight text-fg">Settings</h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setShowTokens((v) => !v)}
                  title={showTokens ? "Hide tokens" : "Show tokens"}
                  className="flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-elevated hover:text-fg"
                >
                  {showTokens ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
                <button
                  onClick={onClose}
                  className="flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-elevated hover:text-fg"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-4 p-4">
              {/* Add account */}
              <div className="flex flex-col gap-2">
                <label className="text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
                  Add account
                </label>
                <textarea
                  value={tokenText}
                  onChange={(e) => setTokenText(e.target.value)}
                  spellCheck={false}
                  placeholder="Paste a token (or several, one per line)…"
                  className={cn(
                    "h-[78px] w-full resize-none rounded-md border border-border bg-elevated px-3 py-2 font-mono text-[12px] text-fg outline-none transition-[filter,colors] placeholder:text-faint focus:border-accent",
                    !showTokens && "blur-[5px] select-none"
                  )}
                />
                <div className="flex items-center gap-2">
                  <StatusSelect value={status} onChange={setStatus} className="h-8 w-[148px]" />
                  <LaneSelect value={lane} lanes={lanes} onChange={setLane} className="w-[130px]" />
                  <div className="flex-1" />
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    disabled={busy}
                    onClick={add}
                    className="flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-[12.5px] font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-60"
                  >
                    <Plus className="size-3.5" />
                    {busy ? "Adding…" : "Add"}
                  </motion.button>
                </div>
                <AnimatePresence>
                  {note && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      className="text-[11.5px] text-muted"
                    >
                      {note}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Existing accounts */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
                    Accounts ({accounts.length})
                  </label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={busy || accounts.length === 0}
                      onClick={() => validateAll(false)}
                      title="Quick validate all tokens"
                      className="flex h-7 items-center gap-1 rounded-md border border-border px-2 text-[10.5px] font-medium text-muted transition-colors hover:border-border-strong hover:text-fg disabled:opacity-50"
                    >
                      <RefreshCw className="size-3" />
                      Validate
                    </button>
                    <button
                      type="button"
                      disabled={busy || accounts.length === 0}
                      onClick={() => validateAll(true)}
                      title="Full profile refresh for all accounts"
                      className="flex h-7 items-center gap-1 rounded-md border border-border px-2 text-[10.5px] font-medium text-muted transition-colors hover:border-border-strong hover:text-fg disabled:opacity-50"
                    >
                      Deep sync
                    </button>
                  </div>
                </div>
                <div className="flex max-h-[180px] flex-col gap-1 overflow-y-auto">
                  <AnimatePresence initial={false}>
                    {accounts.map((a) => (
                      <motion.div
                        key={a.id}
                        layout
                        initial={{ opacity: 0, x: -8 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: 8 }}
                        transition={{ type: "spring", stiffness: 460, damping: 34 }}
                        className="flex items-center gap-2.5 rounded-md border border-border bg-elevated px-2.5 py-1.5"
                      >
                        <Dot color={STATUS_META[a.status].color} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[12.5px] font-medium text-fg">{a.label}</div>
                          <div
                            className={cn(
                              "truncate text-[10.5px] text-faint transition-[filter]",
                              !showTokens && "blur-[4px] select-none"
                            )}
                          >
                            {a.tokenPreview}
                          </div>
                          {a.tokenStatus === "invalid" && (
                            <div className="text-[10px] font-medium text-dnd">Invalid token</div>
                          )}
                        </div>
                        <button
                          onClick={() => window.statusAPI.removeAccount(a.id)}
                          title="Remove account"
                          className="flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-dnd/15 hover:text-dnd"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                  {accounts.length === 0 && (
                    <div className="py-3 text-center text-[12px] text-faint">No accounts yet.</div>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
