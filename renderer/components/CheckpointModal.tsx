import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ShieldAlert, X, Loader2, Trash2, List, ChevronLeft } from "lucide-react";
import type { CaptchaCheckpoint, CaptchaSolvedPayload } from "../global";
import { cn } from "../lib/utils";
import {
  checkpointAbandonMessage,
  checkpointOpLabel,
  CHECKPOINT_ABANDON_OPS,
} from "../lib/checkpoint-labels";

export function CheckpointModal({
  open,
  checkpoints,
  highlightId,
  onClose,
  onSolved,
}: {
  open: boolean;
  checkpoints: CaptchaCheckpoint[];
  highlightId?: string | null;
  onClose: () => void;
  onSolved?: (payload: CaptchaSolvedPayload) => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setShowAll(false);
      setNote(null);
      setFocusId(null);
      return;
    }
    if (highlightId && checkpoints.some((cp) => cp.id === highlightId)) {
      setFocusId(highlightId);
      setShowAll(false);
      return;
    }
    if (checkpoints[0]) setFocusId(checkpoints[0].id);
  }, [open, highlightId, checkpoints]);

  const active = useMemo(() => {
    if (!checkpoints.length) return null;
    const id = focusId && checkpoints.some((cp) => cp.id === focusId) ? focusId : checkpoints[0].id;
    return checkpoints.find((cp) => cp.id === id) ?? checkpoints[0];
  }, [checkpoints, focusId]);

  const activeIndex = active ? checkpoints.findIndex((cp) => cp.id === active.id) : -1;
  const progress =
    checkpoints.length > 0 && activeIndex >= 0
      ? `${activeIndex + 1} of ${checkpoints.length}`
      : null;

  const solve = async (id: string) => {
    setBusyId(id);
    setNote(null);
    const res = await window.statusAPI.solveCheckpoint(id);
    setBusyId(null);
    if (res.ok) {
      if (res.solved) onSolved?.(res.solved);
      const remaining = res.checkpoints?.length ?? 0;
      if (remaining > 0) {
        setNote(`${remaining} more — verify the next item.`);
        setShowAll(false);
        const next = res.checkpoints?.[0];
        if (next) setFocusId(next.id);
      } else {
        setNote("All verified — QuO retried the blocked actions.");
      }
    } else {
      setNote(res.error || "Could not complete verification.");
    }
  };

  const dismiss = async (cp: CaptchaCheckpoint) => {
    if (CHECKPOINT_ABANDON_OPS.has(cp.operation)) {
      const ok = window.confirm(checkpointAbandonMessage(cp));
      if (!ok) return;
    }
    setBusyId(cp.id);
    const res = await window.statusAPI.dismissCheckpoint(cp.id);
    setBusyId(null);
    if (!res.ok) {
      setNote(res.error || "Could not dismiss.");
      return;
    }
    const remaining = res.checkpoints?.length ?? 0;
    if (remaining > 0) {
      setFocusId(res.checkpoints?.[0]?.id ?? null);
      setNote(`${remaining} still pending.`);
    }
  };

  const wizardMode = checkpoints.length > 1 && !showAll;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="absolute inset-0 z-[60] flex items-start justify-center p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            className="relative mt-8 w-full max-w-[420px] overflow-hidden rounded-xl border border-border bg-surface shadow-2xl"
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -6 }}
            transition={{ type: "spring", stiffness: 460, damping: 34 }}
          >
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="size-4 text-idle" />
                <div>
                  <h2 className="font-display text-[14px] font-bold text-fg">Verification</h2>
                  {progress && (
                    <p className="text-[10px] font-medium text-muted">{progress}</p>
                  )}
                </div>
                {checkpoints.length > 0 && (
                  <span className="rounded-full bg-idle/20 px-2 py-0.5 text-[10px] font-bold text-idle">
                    {checkpoints.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex size-7 items-center justify-center rounded-md text-muted hover:bg-elevated hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex flex-col gap-3 p-4">
              {checkpoints.length === 0 ? (
                <p className="py-6 text-center text-[12px] text-faint">No pending verifications.</p>
              ) : wizardMode && active ? (
                <WizardCard
                  cp={active}
                  busy={busyId === active.id}
                  onVerify={() => solve(active.id)}
                  onDismiss={() => dismiss(active)}
                />
              ) : (
                <div className="flex flex-col gap-2">
                  {checkpoints.map((cp) => {
                    const busy = busyId === cp.id;
                    const highlighted = cp.id === active?.id;
                    return (
                      <div
                        key={cp.id}
                        className={cn(
                          "rounded-lg border px-3 py-2.5",
                          highlighted ? "border-idle/50 bg-idle/5" : "border-border bg-elevated/40"
                        )}
                      >
                        <div className="flex items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="font-display text-[12.5px] font-semibold text-fg">
                              {checkpointOpLabel(cp.operation)}
                            </div>
                            <div className="text-[11px] text-muted">{cp.operationLabel}</div>
                            <div className="mt-0.5 text-[10px] text-faint">via {cp.accountLabel}</div>
                          </div>
                          <div className="flex shrink-0 gap-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => dismiss(cp)}
                              title="Dismiss"
                              className="flex size-7 items-center justify-center rounded-md border border-border text-muted hover:border-dnd hover:text-dnd disabled:opacity-50"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => solve(cp.id)}
                              className="flex h-7 items-center gap-1 rounded-md bg-accent px-2.5 text-[10px] font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
                            >
                              {busy ? <Loader2 className="size-3 animate-spin" /> : null}
                              Verify
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {note && <p className="text-[11px] text-muted">{note}</p>}
              <p className="text-[10px] text-faint">
                Opens Discord&apos;s hCaptcha challenge. After you solve it, QuO retries the blocked action
                automatically.
              </p>
            </div>

            {checkpoints.length > 0 && (
              <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-3">
                {checkpoints.length > 1 ? (
                  <button
                    type="button"
                    disabled={busyId != null}
                    onClick={() => setShowAll((v) => !v)}
                    className="flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-[11px] text-muted hover:bg-elevated hover:text-fg disabled:opacity-50"
                  >
                    {showAll ? (
                      <>
                        <ChevronLeft className="size-3.5" /> Wizard
                      </>
                    ) : (
                      <>
                        <List className="size-3.5" /> Show all
                      </>
                    )}
                  </button>
                ) : (
                  <span />
                )}
                {active && (
                  <button
                    type="button"
                    disabled={busyId != null}
                    onClick={() => solve(active.id)}
                    className="flex h-8 items-center gap-1.5 rounded-md bg-idle px-3 text-[11px] font-semibold text-bg hover:bg-idle/90 disabled:opacity-50"
                  >
                    {busyId ? <Loader2 className="size-3.5 animate-spin" /> : null}
                    {wizardMode ? "Verify" : "Verify next"}
                  </button>
                )}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function WizardCard({
  cp,
  busy,
  onVerify,
  onDismiss,
}: {
  cp: CaptchaCheckpoint;
  busy: boolean;
  onVerify: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="rounded-lg border border-idle/40 bg-idle/5 p-4">
      <div className="font-display text-[15px] font-bold text-fg">{checkpointOpLabel(cp.operation)}</div>
      <div className="mt-1 text-[12px] text-muted">{cp.operationLabel}</div>
      <div className="mt-0.5 text-[11px] text-faint">Account: {cp.accountLabel}</div>
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onDismiss}
          className="flex h-9 items-center justify-center gap-1.5 rounded-md border border-border px-3 text-[11px] text-muted hover:border-dnd/40 hover:text-dnd disabled:opacity-50"
        >
          <Trash2 className="size-3.5" /> Dismiss
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onVerify}
          className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md bg-accent text-[12px] font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Verify with CAPTCHA
        </button>
      </div>
    </div>
  );
}
