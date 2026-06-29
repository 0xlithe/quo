import { Loader2, ShieldAlert, Trash2 } from "lucide-react";
import type { CaptchaCheckpoint } from "../global";
import { cn } from "../lib/utils";

export function CheckpointInline({
  checkpoint,
  busy,
  onVerify,
  onDismiss,
  className,
}: {
  checkpoint: CaptchaCheckpoint;
  busy?: boolean;
  onVerify: (id: string) => void;
  onDismiss: (id: string) => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-md border border-idle/35 bg-idle/10 px-3 py-2",
        className
      )}
    >
      <ShieldAlert className="size-4 shrink-0 text-idle" />
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold text-idle">Verification required</p>
        <p className="truncate text-[10.5px] text-muted">{checkpoint.operationLabel}</p>
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() => onDismiss(checkpoint.id)}
        title="Dismiss"
        className="flex size-7 shrink-0 items-center justify-center rounded-md border border-border text-muted hover:border-dnd hover:text-dnd disabled:opacity-50"
      >
        <Trash2 className="size-3.5" />
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => onVerify(checkpoint.id)}
        className="flex h-7 shrink-0 items-center gap-1 rounded-md bg-idle px-2.5 text-[10px] font-semibold text-bg hover:bg-idle/90 disabled:opacity-60"
      >
        {busy ? <Loader2 className="size-3 animate-spin" /> : null}
        Verify
      </button>
    </div>
  );
}

export function filterStudioCheckpoints(
  checkpoints: CaptchaCheckpoint[],
  profile: { globalName: string | null; username: string; fleetAccountId: number | null } | null,
  session: { kind: "token" } | { kind: "managed"; accountId: number } | null
) {
  if (!profile || !session) return [];
  const label = profile.globalName || profile.username;
  return checkpoints.filter((cp) => {
    if (session.kind === "managed" && cp.accountId === session.accountId) return true;
    if (profile.fleetAccountId && cp.accountId === profile.fleetAccountId) return true;
    if (cp.accountLabel === label) return true;
    return false;
  });
}
