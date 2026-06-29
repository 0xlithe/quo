import { useEffect, useRef, useState } from "react";
import type { CaptchaCheckpoint } from "../global";

/**
 * Auto-open the checkpoint modal when Discord queues a new verification challenge.
 * Skips the initial snapshot on mount (no modal spam on app open).
 * Returns how many checkpoints were already pending when the UI first loaded.
 */
export function useCheckpointAutoOpen(
  checkpoints: CaptchaCheckpoint[],
  onNewCheckpoint: (id: string) => void
) {
  const seenRef = useRef<Set<string>>(new Set());
  const bootedRef = useRef(false);
  const [pendingOnBoot, setPendingOnBoot] = useState(0);

  useEffect(() => {
    const seen = seenRef.current;
    const liveIds = new Set(checkpoints.map((cp) => cp.id));

    for (const id of seen) {
      if (!liveIds.has(id)) seen.delete(id);
    }

    if (!bootedRef.current) {
      if (checkpoints.length > 0) setPendingOnBoot(checkpoints.length);
      checkpoints.forEach((cp) => seen.add(cp.id));
      bootedRef.current = true;
      return;
    }

    const fresh = checkpoints.filter((cp) => !seen.has(cp.id));
    if (fresh.length > 0) {
      fresh.forEach((cp) => seen.add(cp.id));
      onNewCheckpoint(fresh[0].id);
    }
  }, [checkpoints, onNewCheckpoint]);

  return pendingOnBoot;
}
