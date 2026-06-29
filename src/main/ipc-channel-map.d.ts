/**
 * Compile-time IPC channel map — keep in sync with src/main/ipc-channels.js handlers.
 */
export type IpcInvokeChannelMap = {
  "get-app-info": { args: []; return: { ok: boolean; tokenEncryption: "safeStorage" | "fallback"; packaged: boolean } };
  "get-checkpoints": { args: []; return: { ok: boolean; checkpoints: unknown[] } };
  "set-status": { args: [{ id: number; status: string }]; return: { ok: boolean } };
  "sync-inbox": { args: []; return: { ok: boolean } };
};

export type IpcInvokeChannel = keyof IpcInvokeChannelMap;
