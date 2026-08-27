import type { CaptchaCheckpoint, CaptchaSolvedPayload } from "../global";

export const CHECKPOINT_OP_LABELS: Record<string, string> = {
  join_server: "Join server",
  leave_guild: "Leave server",
  open_dm: "Open DM",
  send_message: "Send message",
  update_profile: "Update profile",
  update_avatar: "Update avatar",
  update_status: "Update status",
  update_custom_status: "Custom status",
  update_hypesquad: "HypeSquad",
  update_about: "Bio or pronouns",
  update_clan: "Server tag",
};

export function checkpointOpLabel(op: string) {
  return CHECKPOINT_OP_LABELS[op] || "Verification";
}

/** Operations where dismissing means the user's edit was not applied. */
export const CHECKPOINT_ABANDON_OPS = new Set([
  "update_profile",
  "update_avatar",
  "update_status",
  "update_custom_status",
  "update_hypesquad",
  "update_about",
  "update_clan",
]);

export function checkpointAbandonMessage(cp: CaptchaCheckpoint) {
  return `Dismiss without verifying? Changes for "${cp.accountLabel}" (${cp.operationLabel}) were not saved to Discord.`;
}

export function checkpointSolvedMessage(solved: CaptchaSolvedPayload) {
  const who = solved.accountLabel || "Account";
  switch (solved.operation) {
    case "update_status":
      return `Status updated for ${who}`;
    case "update_profile":
      return `Profile updated for ${who}`;
    case "update_avatar":
      return `Avatar updated for ${who}`;
    case "update_custom_status":
      return `Custom status updated for ${who}`;
    case "update_hypesquad":
      return `HypeSquad updated for ${who}`;
    case "update_about":
      return `Bio updated for ${who}`;
    case "update_clan":
      return `Server tag updated for ${who}`;
    case "join_server":
      return `Server join completed for ${who}`;
    case "leave_guild":
      return `Left server for ${who}`;
    case "open_dm":
      return `DM opened for ${who}`;
    case "send_message":
      return `Message send resumed for ${who}`;
    default:
      return `Verified for ${who}`;
  }
}
