import { useRef, useState, useEffect, type ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  UserCircle,
  LogIn,
  Upload,
  Trash2,
  Loader2,
  LogOut,
  RefreshCw,
  Check,
} from "lucide-react";
import { Dot, StatusSelect } from "./status";
import { LaneBadge } from "./lanes";
import type { Account, AccountStudioProfile, Lane, StatusValue } from "../global";
import { cn } from "../lib/utils";
import { CustomStatusField } from "./EmojiPicker";
import { HypesquadSelect } from "./HypesquadSelect";

const STATE_COLOR: Record<Account["state"], string> = {
  online: "var(--color-online)",
  connecting: "var(--color-idle)",
  offline: "var(--color-offline)",
};

type StudioSession =
  | { kind: "token"; token: string }
  | { kind: "managed"; accountId: number }
  | null;

function sessionPayload(session: StudioSession, profile?: AccountStudioProfile | null) {
  const base =
    session.kind === "token" ? { token: session.token } : { accountId: session.accountId };
  const accountLabel = profile?.globalName || profile?.username;
  return accountLabel ? { ...base, accountLabel } : base;
}

function FieldLabel({ children }: { children: ReactNode }) {
  return (
    <label className="text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">{children}</label>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-border bg-surface p-3">
      <div className="mb-2">
        <span className="font-display text-[12px] font-semibold text-fg">{title}</span>
      </div>
      {children}
    </div>
  );
}

export function AccountStudioPanel({
  accounts,
  lanes,
  refreshKey,
  onCaptchaRequired,
}: {
  accounts: Account[];
  lanes: Lane[];
  refreshKey?: number;
  onCaptchaRequired?: (checkpointId?: string) => void;
}) {
  const [tokenInput, setTokenInput] = useState("");
  const [managedPick, setManagedPick] = useState<number | null>(null);
  const [session, setSession] = useState<StudioSession>(null);
  const [profile, setProfile] = useState<AccountStudioProfile | null>(null);

  const [globalName, setGlobalName] = useState("");
  const [username, setUsername] = useState("");
  const [customStatus, setCustomStatus] = useState("");
  const [customEmoji, setCustomEmoji] = useState("");
  const [status, setStatus] = useState<StatusValue>("online");
  const [pronouns, setPronouns] = useState("");
  const [bio, setBio] = useState("");
  const [inviteInput, setInviteInput] = useState("");

  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const avatarRef = useRef<HTMLInputElement>(null);

  const handleStudioFail = (res: { error?: string; checkpointId?: string }, fallback: string) => {
    if (res.checkpointId) {
      setNote("Verification required — complete CAPTCHA in the verification panel.");
      onCaptchaRequired?.(res.checkpointId);
      return true;
    }
    setNote(res.error || fallback);
    return false;
  };

  useEffect(() => {
    if (refreshKey && session) refresh();
  }, [refreshKey]);

  const applyProfile = (p: AccountStudioProfile) => {
    setProfile(p);
    setGlobalName(p.globalName || "");
    setUsername(p.username);
    setCustomStatus(p.customStatus || "");
    setCustomEmoji(p.customEmoji || "");
    setStatus(p.status);
    setPronouns(p.pronouns || "");
    setBio(p.bio || "");
  };

  const connect = async (nextSession: StudioSession) => {
    if (!nextSession) return;
    setBusy(true);
    setNote(null);
    const res = await window.statusAPI.probeAccountStudio(sessionPayload(nextSession));
    if (res.ok && res.profile) {
      let profile = res.profile;
      let activeSession: StudioSession = nextSession;

      if (nextSession.kind === "token" && !profile.inFleet) {
        const addRes = await window.statusAPI.addAccounts(
          [nextSession.token],
          profile.status || "online",
          "general"
        );
        if (addRes.added > 0) {
          setTokenInput("");
          const refreshRes = await window.statusAPI.probeAccountStudio({ token: nextSession.token });
          if (refreshRes.ok && refreshRes.profile) {
            profile = refreshRes.profile;
            if (profile.fleetAccountId) {
              activeSession = { kind: "managed", accountId: profile.fleetAccountId };
              setManagedPick(profile.fleetAccountId);
            }
          }
          setNote(`Added ${profile.globalName || profile.username} to QuO — validating token…`);
        } else {
          setNote(
            `Connected as ${profile.globalName || profile.username}. Could not add — token may already be in QuO.`
          );
        }
      } else {
        if (nextSession.kind === "managed") setManagedPick(nextSession.accountId);
        setNote(`Connected as ${profile.globalName || profile.username}.`);
      }

      if (profile.inFleet && profile.fleetAccountId) {
        activeSession = { kind: "managed", accountId: profile.fleetAccountId };
        setManagedPick(profile.fleetAccountId);
        if (nextSession.kind === "token") setTokenInput("");
      }

      setSession(activeSession);
      applyProfile(profile);
    } else {
      setNote(res.error || "Could not connect — check the token.");
    }
    setBusy(false);
  };

  const connectToken = () => {
    const token = tokenInput.trim();
    if (!token) {
      setNote("Paste a token first.");
      return;
    }
    connect({ kind: "token", token });
  };

  const pickManaged = (accountId: number) => {
    if (busy) return;
    setManagedPick(accountId);
    connect({ kind: "managed", accountId });
  };

  const refresh = async () => {
    if (!session) return;
    setBusy(true);
    setNote(null);
    const res = await window.statusAPI.probeAccountStudio(sessionPayload(session, profile));
    setBusy(false);
    if (res.ok && res.profile) {
      applyProfile(res.profile);
      setNote("Profile refreshed.");
    } else {
      setNote(res.error || "Could not refresh.");
    }
  };

  const clearSession = () => {
    setSession(null);
    setProfile(null);
    setTokenInput("");
    setManagedPick(null);
    setInviteInput("");
    setNote(null);
  };

  const saveProfile = async () => {
    if (!session) return;
    setBusy(true);
    setNote(null);
    const res = await window.statusAPI.updateAccountStudioProfile({
      ...sessionPayload(session, profile),
      globalName,
      username,
    });
    setBusy(false);
    if (res.ok && res.profile) {
      applyProfile(res.profile);
      setNote("Profile updated.");
    } else {
      handleStudioFail(res, "Could not update profile.");
    }
  };

  const saveStatus = async (next: StatusValue) => {
    if (!session) return;
    setStatus(next);
    setBusy(true);
    setNote(null);
    const res = await window.statusAPI.updateAccountStudioStatus({
      ...sessionPayload(session, profile),
      status: next,
    });
    setBusy(false);
    if (res.ok && res.profile) {
      applyProfile(res.profile);
      setNote(`Status set to ${next}.`);
    } else {
      handleStudioFail(res, "Could not update status.");
    }
  };

  const saveCustomStatus = async (overrides?: { text?: string; emojiName?: string }) => {
    if (!session) return;
    const text = overrides?.text ?? customStatus;
    const emojiName = overrides?.emojiName ?? customEmoji;
    setBusy(true);
    setNote(null);
    const res = await window.statusAPI.updateAccountStudioCustomStatus({
      ...sessionPayload(session, profile),
      text,
      emojiName,
    });
    setBusy(false);
    if (res.ok && res.profile) {
      applyProfile(res.profile);
      setNote(
        text.trim() || emojiName.trim()
          ? "Custom status updated."
          : "Custom status cleared."
      );
    } else {
      handleStudioFail(res, "Could not update custom status.");
    }
  };

  const saveProfileIfChanged = async () => {
    if (!session || !profile) return;
    if (globalName === (profile.globalName || "") && username === profile.username) return;
    await saveProfile();
  };

  const saveCustomStatusIfChanged = async () => {
    if (!session || !profile) return;
    if (customStatus === (profile.customStatus || "")) return;
    await saveCustomStatus();
  };

  const onEmojiChange = async (name: string) => {
    setCustomEmoji(name);
    if (!session) return;
    await saveCustomStatus({ emojiName: name });
  };

  const saveHypesquad = async (houseId: 1 | 2 | 3 | null) => {
    if (!session) return;
    if ((profile?.hypesquadHouse ?? null) === houseId) return;
    setBusy(true);
    setNote(null);
    const res = await window.statusAPI.updateAccountStudioHypesquad({
      ...sessionPayload(session, profile),
      houseId,
    });
    setBusy(false);
    if (res.ok && res.profile) {
      applyProfile(res.profile);
      const label =
        houseId === 1 ? "Bravery" : houseId === 2 ? "Brilliance" : houseId === 3 ? "Balance" : null;
      setNote(label ? `HypeSquad set to ${label}.` : "HypeSquad badge removed.");
    } else {
      handleStudioFail(res, "Could not update HypeSquad house.");
    }
  };

  const saveAboutIfChanged = async () => {
    if (!session || !profile) return;
    if (pronouns === (profile.pronouns || "") && bio === (profile.bio || "")) return;
    setBusy(true);
    setNote(null);
    const res = await window.statusAPI.updateAccountStudioAbout({
      ...sessionPayload(session, profile),
      bio,
      pronouns,
    });
    setBusy(false);
    if (res.ok && res.profile) {
      applyProfile(res.profile);
      setNote("Bio and pronouns updated.");
    } else {
      handleStudioFail(res, "Could not update bio or pronouns.");
    }
  };

  const saveClan = async (guildId: string | null) => {
    if (!session) return;
    if ((profile?.clanGuildId ?? null) === guildId) return;
    setBusy(true);
    setNote(null);
    const res = await window.statusAPI.updateAccountStudioClan({
      ...sessionPayload(session, profile),
      guildId,
    });
    setBusy(false);
    if (res.ok && res.profile) {
      applyProfile(res.profile);
      const tag = res.profile.clanTag;
      const name = res.profile.guilds.find((g) => g.id === res.profile?.clanGuildId)?.name;
      setNote(
        res.profile.clanGuildId
          ? `Server tag set${tag ? ` to ${tag}` : name ? ` from ${name}` : ""}.`
          : "Server tag cleared."
      );
    } else {
      handleStudioFail(res, "Could not update server tag.");
    }
  };

  const onAvatarPick = async (file: File | null) => {
    if (!session || !file) return;
    if (file.size > 4 * 1024 * 1024) {
      setNote("Image must be under 4 MB.");
      return;
    }
    setBusy(true);
    setNote(null);
    const dataUri = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("read failed"));
      reader.readAsDataURL(file);
    }).catch(() => null);
    if (!dataUri) {
      setBusy(false);
      setNote("Could not read image.");
      return;
    }
    const res = await window.statusAPI.updateAccountStudioAvatar({
      ...sessionPayload(session, profile),
      avatarDataUri: dataUri,
    });
    setBusy(false);
    if (res.ok && res.profile) {
      applyProfile(res.profile);
      setNote("Avatar updated.");
    } else {
      handleStudioFail(res, "Could not update avatar.");
    }
  };

  const removeAvatar = async () => {
    if (!session) return;
    setBusy(true);
    const res = await window.statusAPI.updateAccountStudioAvatar({
      ...sessionPayload(session, profile),
      avatarDataUri: null,
    });
    setBusy(false);
    if (res.ok && res.profile) {
      applyProfile(res.profile);
      setNote("Avatar removed.");
    } else {
      handleStudioFail(res, "Could not remove avatar.");
    }
  };

  const joinServer = async () => {
    if (!session) return;
    if (!inviteInput.trim()) {
      setNote("Paste an invite link or code.");
      return;
    }
    setBusy(true);
    setNote(null);
    const res = await window.statusAPI.joinAccountStudioInvite({
      ...sessionPayload(session, profile),
      invite: inviteInput.trim(),
    });
    setBusy(false);
    if (res.ok && res.profile) {
      applyProfile(res.profile);
      setInviteInput("");
      if (res.joined?.guildName) {
        setNote(`Joined ${res.joined.guildName}.`);
      } else {
        setNote("Joined server.");
      }
    } else {
      handleStudioFail(res, res.error || "Could not join — check the invite.");
    }
  };

  const leaveServer = async (guildId: string, guildName: string) => {
    if (!session) return;
    if (!window.confirm(`Leave "${guildName}" with this account?`)) return;
    setBusy(true);
    setNote(null);
    const res = await window.statusAPI.leaveAccountStudioGuild({
      ...sessionPayload(session, profile),
      guildId,
    });
    setBusy(false);
    if (res.ok && res.profile) {
      applyProfile(res.profile);
      setNote(`Left ${guildName}.`);
    } else {
      handleStudioFail(res, "Could not leave server.");
    }
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2.5">
        <UserCircle className="size-4 text-accent" />
        <span className="font-display text-[13px] font-bold text-fg">Account Studio</span>
        {profile && (
          <>
            <div className="flex-1" />
            <button
              type="button"
              disabled={busy}
              onClick={refresh}
              title="Refresh profile"
              className="flex size-7 items-center justify-center rounded-md border border-border text-muted hover:bg-elevated hover:text-fg disabled:opacity-50"
            >
              <RefreshCw className={cn("size-3.5", busy && "animate-spin")} />
            </button>
            <button
              type="button"
              onClick={clearSession}
              className="rounded-md border border-border px-2 py-1 text-[10px] text-muted hover:border-dnd hover:text-dnd"
            >
              Clear
            </button>
          </>
        )}
      </div>

      <div className="border-b border-border p-4">
        <div className="flex flex-col gap-4">
          {accounts.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <FieldLabel>Managed accounts</FieldLabel>
                <span className="text-[10px] tabular-nums text-faint">{accounts.length} in QuO</span>
              </div>
              <div
                className={cn(
                  "flex max-h-36 flex-col gap-1 overflow-y-auto rounded-md border border-border bg-elevated/40 p-1.5",
                  busy && "opacity-60"
                )}
              >
                {accounts.map((a) => {
                  const checked =
                    managedPick === a.id ||
                    (session?.kind === "managed" && session.accountId === a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      disabled={busy}
                      onClick={() => pickManaged(a.id)}
                      className={cn(
                        "flex items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors",
                        checked ? "bg-accent/15 text-fg" : "hover:bg-surface"
                      )}
                    >
                      <span
                        className={cn(
                          "flex size-4 shrink-0 items-center justify-center rounded border",
                          checked ? "border-accent bg-accent text-white" : "border-border bg-surface"
                        )}
                      >
                        {checked && <Check className="size-2.5" strokeWidth={3} />}
                      </span>
                      <div className="relative shrink-0">
                        {a.avatarUrl ? (
                          <img
                            src={a.avatarUrl}
                            alt=""
                            className="size-7 rounded-full bg-elevated object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="flex size-7 items-center justify-center rounded-full bg-elevated text-[10px] font-semibold text-muted">
                            {(a.label || "?").slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <span className="absolute -bottom-0.5 -right-0.5">
                          <Dot
                            color={STATE_COLOR[a.state] ?? "var(--color-offline)"}
                            pulse={a.state === "connecting"}
                          />
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12px] font-medium leading-tight">{a.label}</div>
                        {a.username && (
                          <div className="truncate text-[10px] leading-tight text-faint">@{a.username}</div>
                        )}
                      </div>
                      <LaneBadge lane={a.lane || "general"} lanes={lanes} />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {!profile && (
            <div className="flex flex-col gap-2">
              <FieldLabel>Paste token</FieldLabel>
              <textarea
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    connectToken();
                  }
                }}
                spellCheck={false}
                placeholder="Paste account token…"
                className="h-[72px] w-full resize-none rounded-md border border-border bg-elevated px-3 py-2 font-mono text-[12px] text-fg outline-none focus:border-accent"
              />
              <motion.button
                whileTap={{ scale: 0.98 }}
                disabled={busy}
                onClick={connectToken}
                className="flex h-9 items-center justify-center gap-2 rounded-md bg-accent text-[12px] font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
              >
                {busy ? <Loader2 className="size-3.5 animate-spin" /> : <LogIn className="size-3.5" />}
                Connect
              </motion.button>
            </div>
          )}

          {note && !profile && <p className="text-[11px] text-muted">{note}</p>}
        </div>
      </div>

      <AnimatePresence>
        {profile && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ type: "spring", stiffness: 420, damping: 34 }}
            className="flex flex-col gap-3 p-4"
          >
            <div className="rounded-lg border border-border bg-surface p-3">
              <div className="flex items-center gap-3">
                <div className="relative shrink-0">
                  {profile.avatarUrl ? (
                    <img
                      src={profile.avatarUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="size-14 rounded-full border border-border bg-elevated object-cover"
                    />
                  ) : (
                    <div className="flex size-14 items-center justify-center rounded-full border border-border bg-elevated text-faint">
                      <UserCircle className="size-8" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-display text-[14px] font-bold text-fg">
                    {profile.globalName || profile.username}
                  </div>
                  <div className="truncate text-[11px] text-muted">@{profile.username}</div>
                  <div className="mt-0.5 font-mono text-[10px] text-faint">{profile.userId}</div>
                </div>
                <div className="flex shrink-0 flex-col gap-1">
                  <input
                    ref={avatarRef}
                    type="file"
                    accept="image/png,image/jpeg,image/gif,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      onAvatarPick(e.target.files?.[0] || null);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => avatarRef.current?.click()}
                    className="flex h-7 items-center gap-1 rounded-md border border-border px-2 text-[10px] text-muted hover:bg-elevated hover:text-fg disabled:opacity-50"
                  >
                    <Upload className="size-3" /> Icon
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={removeAvatar}
                    className="flex h-7 items-center gap-1 rounded-md border border-border px-2 text-[10px] text-muted hover:border-dnd hover:text-dnd disabled:opacity-50"
                  >
                    <Trash2 className="size-3" /> Remove
                  </button>
                </div>
              </div>

              {note && <p className="text-[11px] text-muted">{note}</p>}

              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-2">
                  <FieldLabel>Display name</FieldLabel>
                <input
                  value={globalName}
                  disabled={busy}
                  onChange={(e) => setGlobalName(e.target.value)}
                  onBlur={saveProfileIfChanged}
                  placeholder="Display name"
                  maxLength={32}
                  className="h-9 rounded-md border border-border bg-elevated px-3 text-[12px] text-fg outline-none focus:border-accent disabled:opacity-60"
                />
                <FieldLabel>Username</FieldLabel>
                <input
                  value={username}
                  disabled={busy}
                  onChange={(e) => setUsername(e.target.value)}
                  onBlur={saveProfileIfChanged}
                  placeholder="Username"
                  maxLength={32}
                  className="h-9 rounded-md border border-border bg-elevated px-3 font-mono text-[12px] text-fg outline-none focus:border-accent disabled:opacity-60"
                />
                <FieldLabel>Pronouns</FieldLabel>
                <input
                  value={pronouns}
                  disabled={busy}
                  onChange={(e) => setPronouns(e.target.value)}
                  onBlur={saveAboutIfChanged}
                  placeholder="they/them"
                  maxLength={40}
                  className="h-9 rounded-md border border-border bg-elevated px-3 text-[12px] text-fg outline-none focus:border-accent disabled:opacity-60"
                />
                <FieldLabel>Bio</FieldLabel>
                <textarea
                  value={bio}
                  disabled={busy}
                  onChange={(e) => setBio(e.target.value)}
                  onBlur={saveAboutIfChanged}
                  placeholder="About me"
                  maxLength={190}
                  rows={3}
                  className="min-h-[72px] w-full resize-none rounded-md border border-border bg-elevated px-3 py-2 text-[12px] text-fg outline-none focus:border-accent disabled:opacity-60"
                />
                <p className="text-[10px] tabular-nums text-faint">{bio.length}/190</p>
                </div>

                <div className="flex flex-col gap-2">
                <FieldLabel>Status</FieldLabel>
                <StatusSelect value={status} onChange={saveStatus} className="w-full" />
                </div>

                <div className="flex flex-col gap-2">
                <FieldLabel>Custom status</FieldLabel>
                <CustomStatusField
                  value={customStatus}
                  emoji={customEmoji}
                  onValueChange={setCustomStatus}
                  onEmojiChange={onEmojiChange}
                  onBlur={saveCustomStatusIfChanged}
                  disabled={busy}
                />
                </div>

                <div className="flex flex-col gap-2">
                <FieldLabel>HypeSquad</FieldLabel>
                <HypesquadSelect
                  value={profile.hypesquadHouse}
                  disabled={busy}
                  onChange={saveHypesquad}
                />
                </div>

                <div className="flex flex-col gap-2">
                <FieldLabel>Server tag</FieldLabel>
                <select
                  value={profile.clanGuildId || ""}
                  disabled={busy || profile.guilds.length === 0}
                  onChange={(e) => saveClan(e.target.value || null)}
                  className="h-8 rounded-md border border-border bg-elevated px-2 text-[11px] text-fg outline-none focus:border-accent disabled:opacity-60"
                >
                  <option value="">None</option>
                  {profile.guilds.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                      {profile.clanGuildId === g.id && profile.clanTag ? ` · ${profile.clanTag}` : ""}
                    </option>
                  ))}
                </select>
                </div>
              </div>
            </div>

            <Section title="Join server">
              <div className="flex gap-2">
                <input
                  value={inviteInput}
                  disabled={busy}
                  onChange={(e) => setInviteInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && joinServer()}
                  placeholder="discord.gg/invite or code"
                  className="h-9 min-w-0 flex-1 rounded-md border border-border bg-elevated px-3 font-mono text-[11px] text-fg outline-none focus:border-accent disabled:opacity-60"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={joinServer}
                  className="h-9 shrink-0 rounded-md bg-accent px-3 text-[11px] font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
                >
                  Join
                </button>
              </div>
            </Section>

            <Section title="Servers">
              {profile.guilds.length === 0 ? (
                <p className="text-[11px] text-faint">No servers listed for this account.</p>
              ) : (
                <div className="max-h-40 space-y-1.5 overflow-y-auto">
                  {profile.guilds.map((g) => (
                    <div
                      key={g.id}
                      className="flex items-center gap-2 rounded-md border border-border bg-elevated/50 px-2 py-1.5"
                    >
                      {g.iconUrl ? (
                        <img
                          src={g.iconUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="size-6 rounded-full object-cover"
                        />
                      ) : (
                        <div className="size-6 rounded-full bg-surface" />
                      )}
                      <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-fg">{g.name}</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => leaveServer(g.id, g.name)}
                        title="Leave server"
                        className="flex size-7 items-center justify-center rounded-md border border-border text-muted hover:border-dnd hover:text-dnd disabled:opacity-50"
                      >
                        <LogOut className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </Section>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
