"use strict";

/**
 * Registry of IPC channels — preload invoke names must match main handlers.
 * Used by scripts/verify-ipc-channels.js in CI.
 */
const INVOKE_CHANNELS = [
  "get-app-info",
  "set-status",
  "set-all-status",
  "reconnect-account",
  "add-accounts",
  "remove-account",
  "sync-inbox",
  "mark-inbox-read",
  "mark-all-inbox-read",
  "mark-alert-read",
  "mark-all-alerts-read",
  "clear-alerts",
  "assign-ticket",
  "resolve-ticket",
  "get-ticket-tool-config",
  "close-ticket-tool",
  "delete-ticket-tool",
  "clear-closed-tickets",
  "set-account-lane",
  "send-messages",
  "join-accounts-invite",
  "react-to-message",
  "list-reaction-channels",
  "preview-message-link",
  "create-campaign",
  "retry-campaign-failed",
  "resolve-guild-members",
  "probe-account-studio",
  "update-account-studio-profile",
  "update-account-studio-status",
  "update-account-studio-custom-status",
  "update-account-studio-avatar",
  "update-account-studio-hypesquad",
  "update-account-studio-about",
  "update-account-studio-clan",
  "join-account-studio-invite",
  "leave-account-studio-guild",
  "get-checkpoints",
  "solve-checkpoint",
  "dismiss-checkpoint",
  "get-opt-in-stats",
  "start-campaign",
  "pause-campaign",
  "cancel-campaign",
  "clear-campaign-history",
  "validate-all-accounts",
];

const SEND_CHANNELS = ["win-minimize", "win-maximize", "win-close", "logs-ready"];

module.exports = { INVOKE_CHANNELS, SEND_CHANNELS };
