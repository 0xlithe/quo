export type AccountState = "online" | "offline" | "connecting";
export type StatusValue = "online" | "idle" | "dnd" | "invisible";
export type AlertPriority = "normal" | "high" | "urgent";
export type AlertType = "dm" | "mention" | "ticket" | "thread" | "message";
export type TicketStatus = "open" | "assigned" | "resolved";

export interface TicketMessage {
  messageId?: string | null;
  content: string;
  authorName: string | null;
  timestamp: number;
}
export type CampaignStatus =
  | "queued"
  | "running"
  | "opening"
  | "paused"
  | "paused_captcha"
  | "paused_quarantine"
  | "done"
  | "failed"
  | "cancelled";

export interface OptInStats {
  count: number;
  users: Array<{ userId: string; username?: string; globalName?: string; reason?: string; timestamp: number }>;
}

export type AccountHealth = "healthy" | "degraded" | "invalid" | "unknown";
export type TokenStatus = "valid" | "invalid" | "unknown";

export interface Account {
  id: number;
  label: string;
  state: AccountState;
  status: StatusValue;
  custom: string;
  customEmoji?: string;
  lane?: string;
  tokenPreview?: string;
  username?: string;
  avatarUrl?: string | null;
  health?: AccountHealth;
  tokenStatus?: TokenStatus;
}

export interface Lane {
  id: string;
  label: string;
}

export interface LogEntry {
  name: string;
  msg: string;
  state: AccountState;
  time: string;
}

export interface Alert {
  id: string;
  type: AlertType;
  accountId: number;
  accountLabel: string;
  lane: string;
  laneLabel: string;
  priority: AlertPriority;
  title: string;
  body: string;
  channelId: string | null;
  guildId: string | null;
  ticketId: string | null;
  authorId: string | null;
  authorName: string | null;
  read: boolean;
  timestamp: number;
}

export interface Ticket {
  id: string;
  channelId: string;
  guildId: string | null;
  name: string;
  lane: string;
  laneLabel: string;
  priority: AlertPriority;
  assignedAccountId: number | null;
  assignedLabel: string | null;
  status: TicketStatus;
  lastMessage: string;
  authorName: string | null;
  tags: string[];
  sourceAccountId: number | null;
  messages?: TicketMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface ClosedTicket extends Ticket {
  status: "closed";
  closedAt: number;
  closeReason?: string;
  messages: TicketMessage[];
}

export interface Campaign {
  id: string;
  name: string;
  accountId: number;
  accountLabel: string;
  lane?: string;
  message: string;
  recipientCount: number;
  newDmDelayMs: number;
  existingChannelDelayMs: number;
  twoPhase: boolean;
  optInOnly: boolean;
  delayMs: number;
  phase: string | null;
  status: CampaignStatus;
  progress: { sent: number; failed: number; total: number; opened?: number };
  errors: string[];
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
}

export interface AlertsPayload {
  alerts: Alert[];
  unread: number;
}

export interface InboxDm {
  id: string;
  channelId: string;
  accountId: number;
  accountLabel: string;
  peerId: string | null;
  peerName: string;
  peerUsername: string | null;
  isGroup: boolean;
  lastMessage: string;
  lastMessageAt: number;
  lane: string;
  laneLabel: string;
  priority: AlertPriority;
  tags: string[];
  read: boolean;
  readAt: number;
  lastMessageInbound: boolean;
}

export interface InboxDmsPayload {
  dms: InboxDm[];
  unread: number;
}

export interface AccountStudioGuild {
  id: string;
  name: string;
  iconUrl: string | null;
}

export interface AccountStudioProfile {
  userId: string;
  username: string;
  globalName: string | null;
  avatarUrl: string | null;
  status: StatusValue;
  customStatus: string;
  customEmoji: string;
  hypesquadHouse: 1 | 2 | 3 | null;
  bio: string;
  pronouns: string;
  clanGuildId: string | null;
  clanTag: string | null;
  guilds: AccountStudioGuild[];
  inFleet: boolean;
  fleetAccountId: number | null;
  fleetLabel: string | null;
}

export type SendDistribution = "split" | "each";

export interface CaptchaCheckpoint {
  id: string;
  accountLabel: string;
  accountId: number | null;
  operation: string;
  operationLabel: string;
  createdAt: number;
  challenge: {
    sitekey: string | null;
    invisible: boolean;
    service: string;
  };
  meta: Record<string, unknown>;
}

export interface CaptchaSolvedPayload {
  operation: string;
  meta: Record<string, unknown>;
  result: unknown;
  accountLabel?: string;
  operationLabel?: string;
}

export interface AccountInvalidPayload {
  id: number;
  label: string;
  reason?: string;
}

export interface StatusAPI {
  onLog: (cb: (entry: LogEntry) => void) => () => void;
  onInit: (cb: (entries: LogEntry[]) => void) => () => void;
  onSummary: (cb: (summary: string) => void) => () => void;
  onAccounts: (cb: (list: Account[]) => void) => () => void;
  onLanes: (cb: (lanes: Lane[]) => void) => () => void;
  onAlerts: (cb: (data: AlertsPayload) => void) => () => void;
  onInboxDms: (cb: (data: InboxDmsPayload) => void) => () => void;
  onTickets: (cb: (list: Ticket[]) => void) => () => void;
  onClosedTickets: (cb: (list: ClosedTicket[]) => void) => () => void;
  onCampaigns: (cb: (list: Campaign[]) => void) => () => void;
  onOptIn: (cb: (data: { count: number }) => void) => () => void;
  onAccountInvalid: (cb: (payload: AccountInvalidPayload) => void) => () => void;
  setStatus: (id: number, status: StatusValue) => Promise<{ ok: boolean }>;
  setAllStatus: (status: StatusValue) => Promise<{
    ok: boolean;
    count?: number;
    captchaCount?: number;
    checkpoints?: CaptchaCheckpoint[];
    error?: string;
  }>;
  reconnectAccount: (id: number) => Promise<{ ok: boolean }>;
  addAccounts: (tokens: string[], status: StatusValue, lane?: string) => Promise<{ ok: boolean; added: number }>;
  removeAccount: (id: number) => Promise<{ ok: boolean }>;
  setAccountLane: (id: number, lane: string) => Promise<{ ok: boolean }>;
  markAlertRead: (id: string) => Promise<{ ok: boolean }>;
  markAllAlertsRead: () => Promise<{ ok: boolean }>;
  clearAlerts: () => Promise<{ ok: boolean }>;
  syncInbox: () => Promise<{ ok: boolean; count?: number; unread?: number; error?: string }>;
  markInboxRead: (id: string) => Promise<{ ok: boolean }>;
  markAllInboxRead: (accountId?: number) => Promise<{ ok: boolean }>;
  assignTicket: (id: string) => Promise<{ ok: boolean }>;
  resolveTicket: (id: string) => Promise<{ ok: boolean }>;
  getTicketToolConfig: () => Promise<{
    ok: boolean;
    enabled: boolean;
    panelChannelId: string | null;
    closeCommand: string;
    deleteCommand: string;
    guildId: string;
    serverName: string;
    channelPrefix: string;
    lanes: Lane[];
  }>;
  closeTicketTool: (id: string) => Promise<{ ok: boolean; error?: string; command?: string; accountLabel?: string }>;
  deleteTicketTool: (id: string) => Promise<{ ok: boolean; error?: string; command?: string; accountLabel?: string }>;
  clearClosedTickets: () => Promise<{ ok: boolean }>;
  createCampaign: (payload: {
    name?: string;
    accountId: number;
    message: string;
    recipients: string[] | string;
    newDmDelayMs?: number;
    existingChannelDelayMs?: number;
    twoPhase?: boolean;
    optInOnly?: boolean;
    retryFromCampaignId?: string;
  }) => Promise<{ ok: boolean; campaign?: Campaign; error?: string; recipientCount?: number; skippedByOptIn?: number }>;
  sendMessages: (payload: {
    accountId?: number;
    accountIds?: number[];
    message: string;
    recipients: string[] | string;
    distribution?: SendDistribution;
  }) => Promise<{
    ok: boolean;
    id?: string;
    ids?: string[];
    recipientCount?: number;
    campaignCount?: number;
    distribution?: SendDistribution;
    totalSends?: number;
    perAccount?: Array<{ id: string; accountLabel: string; recipientCount: number }>;
    warnings?: string[];
    error?: string;
  }>;
  joinAccountsInvite: (payload: {
    accountIds: number[];
    invite: string;
  }) => Promise<{
    ok: boolean;
    joined?: number;
    failed?: number;
    captchaCount?: number;
    checkpointId?: string | null;
    results?: Array<{
      accountId: number;
      accountLabel: string;
      ok: boolean;
      guildName?: string;
      error?: string;
      checkpointId?: string;
    }>;
    checkpoints?: CaptchaCheckpoint[];
    error?: string;
  }>;
  previewMessageLink: (payload: {
    messageLink: string;
    accountId?: number;
    channelId?: string;
  }) => Promise<{
    ok: boolean;
    preview?: {
      guildId: string | null;
      channelId: string;
      messageId: string;
      authorName: string;
      content: string;
    };
    error?: string;
  }>;
  listReactionChannels: (payload?: { accountId?: number }) => Promise<{
    ok: boolean;
    channels?: Array<{
      id: string;
      name: string;
      guildId: string | null;
      group: "ticket" | "channel" | "thread" | "dm";
    }>;
    error?: string;
  }>;
  reactToMessage: (payload: {
    accountIds: number[];
    messageLink: string;
    emoji: string;
    customEmoji?: string;
    channelId?: string;
  }) => Promise<{
    ok: boolean;
    reacted?: number;
    failed?: number;
    captchaCount?: number;
    results?: Array<{
      accountId: number;
      accountLabel: string;
      ok: boolean;
      error?: string;
      checkpointId?: string;
    }>;
    error?: string;
  }>;
  startCampaign: (id: string) => Promise<{ ok: boolean }>;
  pauseCampaign: (id: string) => Promise<{ ok: boolean }>;
  cancelCampaign: (id: string) => Promise<{ ok: boolean }>;
  clearCampaignHistory: () => Promise<{ ok: boolean; removed?: number; campaigns?: Campaign[] }>;
  validateAllAccounts: (deep?: boolean) => Promise<{
    ok: boolean;
    results?: Array<{ id: number; ok: boolean; error?: string }>;
    invalid?: number;
    error?: string;
  }>;
  retryCampaignFailed: (id: string, message?: string) => Promise<{ ok: boolean; campaign?: Campaign; error?: string }>;
  resolveGuildMembers: (payload: {
    accountId?: number;
    guildId: string;
    roleId?: string;
  }) => Promise<{ ok: boolean; count?: number; userIds?: string[]; error?: string }>;
  probeAccountStudio: (payload: {
    token?: string;
    accountId?: number;
  }) => Promise<{ ok: boolean; profile?: AccountStudioProfile; error?: string }>;
  updateAccountStudioProfile: (payload: {
    token?: string;
    accountId?: number;
    accountLabel?: string;
    globalName?: string;
    username?: string;
    password?: string;
  }) => Promise<{ ok: boolean; profile?: AccountStudioProfile; error?: string; checkpointId?: string }>;
  updateAccountStudioStatus: (payload: {
    token?: string;
    accountId?: number;
    status: StatusValue;
  }) => Promise<{ ok: boolean; profile?: AccountStudioProfile; error?: string; checkpointId?: string }>;
  updateAccountStudioCustomStatus: (payload: {
    token?: string;
    accountId?: number;
    text?: string;
    emojiName?: string;
  }) => Promise<{ ok: boolean; profile?: AccountStudioProfile; error?: string; checkpointId?: string }>;
  updateAccountStudioAvatar: (payload: {
    token?: string;
    accountId?: number;
    avatarDataUri?: string | null;
  }) => Promise<{ ok: boolean; profile?: AccountStudioProfile; error?: string }>;
  updateAccountStudioHypesquad: (payload: {
    token?: string;
    accountId?: number;
    houseId: 1 | 2 | 3 | null;
  }) => Promise<{ ok: boolean; profile?: AccountStudioProfile; error?: string; checkpointId?: string }>;
  updateAccountStudioAbout: (payload: {
    token?: string;
    accountId?: number;
    bio?: string;
    pronouns?: string;
  }) => Promise<{ ok: boolean; profile?: AccountStudioProfile; error?: string; checkpointId?: string }>;
  updateAccountStudioClan: (payload: {
    token?: string;
    accountId?: number;
    guildId: string | null;
  }) => Promise<{ ok: boolean; profile?: AccountStudioProfile; error?: string; checkpointId?: string }>;
  joinAccountStudioInvite: (payload: {
    token?: string;
    accountId?: number;
    invite: string;
  }) => Promise<{
    ok: boolean;
    profile?: AccountStudioProfile;
    joined?: { code: string; guildId: string | null; guildName: string };
    error?: string;
  }>;
  leaveAccountStudioGuild: (payload: {
    token?: string;
    accountId?: number;
    guildId: string;
  }) => Promise<{ ok: boolean; profile?: AccountStudioProfile; error?: string }>;
  getAppInfo: () => Promise<{
    ok: boolean;
    tokenEncryption: "safeStorage" | "fallback";
    packaged: boolean;
  }>;
  getCheckpoints: () => Promise<{ ok: boolean; checkpoints: CaptchaCheckpoint[] }>;
  solveCheckpoint: (id: string) => Promise<{
    ok: boolean;
    checkpoints?: CaptchaCheckpoint[];
    solved?: CaptchaSolvedPayload;
    error?: string;
  }>;
  dismissCheckpoint: (id: string) => Promise<{ ok: boolean; checkpoints?: CaptchaCheckpoint[]; error?: string }>;
  onCheckpoints: (cb: (checkpoints: CaptchaCheckpoint[]) => void) => () => void;
  getOptInStats: () => Promise<{ ok: boolean; count: number; users: OptInStats["users"] }>;
  winMinimize: () => void;
  winMaximizeToggle: () => void;
  winClose: () => void;
  ready: () => void;
}

declare global {
  interface Window {
    statusAPI: StatusAPI;
  }
}
