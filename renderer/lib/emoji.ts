import data from "@emoji-mart/data";
import type { EmojiMartData } from "@emoji-mart/data";

/** Bundled Unicode set for the picker (no CDN — CSP connect-src is none). */
export const emojiMartData = data as EmojiMartData;

function buildDiscordEmojiMap(): Record<string, string> {
  const map: Record<string, string> = Object.create(null);
  for (const emoji of Object.values(emojiMartData.emojis || {})) {
    const native = emoji.skins?.[0]?.native;
    if (!native) continue;
    const id = String(emoji.id || "").toLowerCase();
    map[id] = native;
    map[id.replace(/-/g, "_")] = native;
    map[id.replace(/_/g, "-")] = native;
  }
  for (const [alias, id] of Object.entries(emojiMartData.aliases || {})) {
    const native = map[id] || emojiMartData.emojis[id]?.skins?.[0]?.native;
    if (!native) continue;
    const key = String(alias).toLowerCase();
    map[key] = native;
    map[key.replace(/-/g, "_")] = native;
    map[key.replace(/_/g, "-")] = native;
  }
  return map;
}

const DISCORD_EMOJI_MAP = buildDiscordEmojiMap();

const EMOJI_CHAR_RE = /\p{Extended_Pictographic}/u;
const EMOJI_SEQ_RE = /[\uFE0F\u200D\u20E3]/u;

function lookupDiscordName(name: string): string | null {
  const key = name.toLowerCase().replace(/^:+|:+$/g, "");
  if (!key) return null;
  return (
    DISCORD_EMOJI_MAP[key] ||
    DISCORD_EMOJI_MAP[key.replace(/-/g, "_")] ||
    DISCORD_EMOJI_MAP[key.replace(/_/g, "-")] ||
    null
  );
}

/** Resolve a Discord emoji_name (or pasted unicode) to a glyph for Twemoji rendering. */
export function resolveEmojiGlyph(name: string): string | null {
  const trimmed = String(name || "").trim();
  if (!trimmed) return null;
  if (EMOJI_CHAR_RE.test(trimmed) || EMOJI_SEQ_RE.test(trimmed)) return trimmed;
  const mapped = lookupDiscordName(trimmed);
  if (mapped) return mapped;
  // Discord often stores the unicode character itself in emoji_name.
  if (trimmed.length <= 32 && !/^[a-z0-9_+-]+:?\d*$/i.test(trimmed)) return trimmed;
  return null;
}

export function formatCustomStatusLine(text: string, emojiName?: string): string {
  const glyph = resolveEmojiGlyph(emojiName || "");
  const body = String(text || "").trim();
  if (glyph && body) return `${glyph} ${body}`;
  if (glyph) return glyph;
  return body;
}

/** True when input is a Discord server emoji (id, name:id, or <:name:id>), not unicode. */
export function isCustomServerEmojiInput(raw: string) {
  const s = String(raw || "").trim();
  if (!s) return false;
  if (/^<(?:a)?:[\w~+-]+:\d{15,22}>$/i.test(s)) return true;
  if (/^[\w~+-]+:\d{15,22}$/.test(s)) return true;
  if (/^\d{15,22}$/.test(s)) return true;
  return false;
}
