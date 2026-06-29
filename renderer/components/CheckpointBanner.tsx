import { ShieldAlert } from "lucide-react";
import { motion } from "framer-motion";

export function CheckpointBanner({
  count,
  sendPaused,
  pendingFromSession,
  onOpen,
}: {
  count: number;
  sendPaused?: boolean;
  pendingFromSession?: boolean;
  onOpen: () => void;
}) {
  if (count <= 0) return null;

  let detail = `Discord blocked ${count} action${count === 1 ? "" : "s"} — complete CAPTCHA to continue.`;
  if (pendingFromSession) {
    detail = `${count} verification${count === 1 ? "" : "s"} pending from earlier — complete CAPTCHA to continue.`;
  }
  if (sendPaused) {
    detail += " Mass DM is paused until you verify.";
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex shrink-0 items-center gap-3 border-b border-idle/30 bg-idle/10 px-4 py-2"
    >
      <ShieldAlert className="size-3.5 shrink-0 text-idle" />
      <div className="min-w-0 flex-1">
        <p className="text-[11.5px] font-semibold text-idle">Verification required</p>
        <p className="text-[11px] text-muted">{detail}</p>
      </div>
      <button
        type="button"
        onClick={onOpen}
        className="shrink-0 rounded-md bg-idle px-3 py-1.5 text-[11px] font-semibold text-bg hover:bg-idle/90"
      >
        Verify now
      </button>
    </motion.div>
  );
}
