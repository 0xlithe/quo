import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Loader2, Save } from "lucide-react";
import { StatusSelect } from "./status";
import { CustomStatusField } from "./EmojiPicker";
import { cn } from "../lib/utils";
import type { Account, AccountStudioProfile, StatusValue } from "../global";

type InitialSnapshot = {
  globalName: string;
  username: string;
  status: StatusValue;
  customStatus: string;
  customEmoji: string;
};

export function AccountEditModal({
  open,
  account,
  refreshKey = 0,
  onClose,
  onCaptchaRequired,
}: {
  open: boolean;
  account: Account | null;
  refreshKey?: number;
  onClose: () => void;
  onCaptchaRequired?: (checkpointId?: string) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [profile, setProfile] = useState<AccountStudioProfile | null>(null);
  const [initial, setInitial] = useState<InitialSnapshot | null>(null);

  const [globalName, setGlobalName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<StatusValue>("online");
  const [customStatus, setCustomStatus] = useState("");
  const [customEmoji, setCustomEmoji] = useState("");

  const accountId = account?.id;

  const applyProfile = (p: AccountStudioProfile) => {
    setProfile(p);
    const snap: InitialSnapshot = {
      globalName: p.globalName || "",
      username: p.username,
      status: p.status,
      customStatus: p.customStatus || "",
      customEmoji: p.customEmoji || "",
    };
    setInitial(snap);
    setGlobalName(snap.globalName);
    setUsername(snap.username);
    setPassword("");
    setStatus(snap.status);
    setCustomStatus(snap.customStatus);
    setCustomEmoji(snap.customEmoji);
  };

  useEffect(() => {
    if (!open || !accountId) return;
    let cancelled = false;
    setLoading(true);
    setNote(null);
    setProfile(null);
    setInitial(null);
    window.statusAPI.probeAccountStudio({ accountId }).then((res) => {
      if (cancelled) return;
      setLoading(false);
      if (res.ok && res.profile) {
        applyProfile(res.profile);
      } else {
        setNote(res.error || "Could not load account profile.");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, accountId]);

  useEffect(() => {
    if (!open || !accountId || refreshKey === 0) return;
    refreshProfile();
  }, [refreshKey, open, accountId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  const handleFail = (res: { error?: string; checkpointId?: string }, fallback: string) => {
    if (res.checkpointId) {
      setNote("Verification required — complete CAPTCHA in the verification panel, then save again.");
      onCaptchaRequired?.(res.checkpointId);
      return true;
    }
    setNote(res.error || fallback);
    return false;
  };

  const refreshProfile = async () => {
    if (!accountId) return;
    const res = await window.statusAPI.probeAccountStudio({ accountId });
    if (res.ok && res.profile) {
      applyProfile(res.profile);
      setNote("Profile synced from Discord.");
    }
  };

  const apply = async () => {
    if (!accountId || !initial) return;
    setBusy(true);
    setNote(null);

    const profileChanged =
      globalName.trim() !== initial.globalName || username.trim() !== initial.username;
    const statusChanged = status !== initial.status;
    const customChanged =
      customStatus.trim() !== initial.customStatus || customEmoji.trim() !== initial.customEmoji;

    if (!profileChanged && !statusChanged && !customChanged) {
      setBusy(false);
      onClose();
      return;
    }

    if (profileChanged) {
      const usernameChanged = username.trim() !== initial.username;
      const res = await window.statusAPI.updateAccountStudioProfile({
        accountId,
        accountLabel: account?.label,
        globalName: globalName.trim(),
        username: username.trim(),
        password: usernameChanged && password ? password : undefined,
      });
      if (!res.ok) {
        setBusy(false);
        handleFail(res, "Could not update profile.");
        return;
      }
      if (res.profile) applyProfile(res.profile);
    }

    if (statusChanged) {
      const res = await window.statusAPI.updateAccountStudioStatus({ accountId, status });
      if (!res.ok) {
        setBusy(false);
        handleFail(res, "Could not update status.");
        return;
      }
      if (res.profile) applyProfile(res.profile);
    }

    if (customChanged) {
      const res = await window.statusAPI.updateAccountStudioCustomStatus({
        accountId,
        text: customStatus.trim(),
        emojiName: customEmoji.trim(),
      });
      if (!res.ok) {
        setBusy(false);
        handleFail(res, "Could not update custom status.");
        return;
      }
      if (res.profile) applyProfile(res.profile);
      setNote(
        customStatus.trim() || customEmoji.trim()
          ? "Custom status saved (won't auto-clear)."
          : "Custom status cleared."
      );
    }

    setBusy(false);
    onClose();
  };

  return (
    <AnimatePresence>
      {open && account && (
        <motion.div
          className="absolute inset-0 z-50 flex items-start justify-center p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
        >
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => !busy && onClose()} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="account-edit-title"
            className="relative mt-4 w-full max-w-[420px] overflow-hidden rounded-xl border border-border bg-surface shadow-2xl"
            initial={{ opacity: 0, scale: 0.96, y: -10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -8 }}
            transition={{ type: "spring", stiffness: 460, damping: 34 }}
          >
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div className="min-w-0">
                <h2 id="account-edit-title" className="font-display text-[14px] font-bold tracking-tight text-fg">
                  Edit account
                </h2>
                <p className="truncate text-[11px] text-muted">{account.label}</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                className="flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-elevated hover:text-fg disabled:opacity-50"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex max-h-[min(70vh,520px)] flex-col gap-4 overflow-y-auto p-4">
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-[12px] text-muted">
                  <Loader2 className="size-4 animate-spin" />
                  Loading profile…
                </div>
              ) : (
                <>
                  <section className="flex flex-col gap-2">
                    <label className="text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
                      Display name
                    </label>
                    <input
                      value={globalName}
                      disabled={busy}
                      onChange={(e) => setGlobalName(e.target.value)}
                      placeholder="Display name"
                      maxLength={32}
                      className="h-9 rounded-md border border-border bg-elevated px-3 text-[12px] text-fg outline-none focus:border-accent disabled:opacity-60"
                    />
                  </section>

                  <section className="flex flex-col gap-2">
                    <label className="text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
                      Username
                    </label>
                    <input
                      value={username}
                      disabled={busy}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="username"
                      maxLength={32}
                      className="h-9 rounded-md border border-border bg-elevated px-3 font-mono text-[12px] text-fg outline-none focus:border-accent disabled:opacity-60"
                    />
                    {initial && username.trim() !== initial.username && (
                      <input
                        type="password"
                        value={password}
                        disabled={busy}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Account password (required for username changes)"
                        className="h-9 rounded-md border border-border bg-elevated px-3 text-[12px] text-fg outline-none focus:border-accent disabled:opacity-60"
                      />
                    )}
                    <p className="text-[10px] text-faint">
                      Username changes are limited by Discord (~2 weeks). Display name changes usually need only CAPTCHA.
                    </p>
                  </section>

                  <section className="flex flex-col gap-2">
                    <label className="text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
                      Status
                    </label>
                    <StatusSelect value={status} onChange={setStatus} className="w-full" disabled={busy} />
                  </section>

                  <section className="flex flex-col gap-2">
                    <label className="text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
                      Status comment
                    </label>
                    <CustomStatusField
                      value={customStatus}
                      emoji={customEmoji}
                      onValueChange={setCustomStatus}
                      onEmojiChange={setCustomEmoji}
                      placeholder="What's on your mind?"
                      disabled={busy}
                    />
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[10px] text-faint">Saved with &quot;Don&apos;t clear&quot; on Discord.</p>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setCustomStatus("");
                          setCustomEmoji("");
                        }}
                        className="text-[10px] font-medium text-muted hover:text-fg disabled:opacity-50"
                      >
                        Clear comment
                      </button>
                    </div>
                  </section>

                  {note && <p className="text-[11px] text-muted">{note}</p>}
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="h-8 rounded-md border border-border px-3 text-[12px] text-muted hover:bg-elevated hover:text-fg disabled:opacity-50"
              >
                Cancel
              </button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                disabled={busy || loading || !initial}
                onClick={apply}
                className={cn(
                  "flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-[12px] font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
                )}
              >
                {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                {busy ? "Saving…" : "Save"}
              </motion.button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
