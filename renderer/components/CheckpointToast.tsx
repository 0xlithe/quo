import { motion, AnimatePresence } from "framer-motion";
import { CheckCircle2 } from "lucide-react";

export function CheckpointToast({ message }: { message: string | null }) {
  return (
    <AnimatePresence>
      {message && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 8 }}
          transition={{ type: "spring", stiffness: 480, damping: 32 }}
          className="pointer-events-none absolute bottom-14 left-1/2 z-[70] -translate-x-1/2"
        >
          <div
            className="flex items-center gap-2 rounded-full border border-online/30 bg-surface px-4 py-2 shadow-lg"
            role="status"
          >
            <CheckCircle2 className="size-4 shrink-0 text-online" />
            <span className="text-[12px] font-medium text-fg">{message}</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
