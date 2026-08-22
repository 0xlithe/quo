/** Unicode emoji + Discord emoji_name for custom status. */
export const STATUS_EMOJI_OPTIONS: { char: string; name: string }[] = [
  { char: "😀", name: "grinning" },
  { char: "😎", name: "sunglasses" },
  { char: "🔥", name: "fire" },
  { char: "💀", name: "skull" },
  { char: "💯", name: "100" },
  { char: "✨", name: "sparkles" },
  { char: "🎮", name: "video_game" },
  { char: "🎧", name: "headphones" },
  { char: "💤", name: "zzz" },
  { char: "📚", name: "books" },
  { char: "☕", name: "coffee" },
  { char: "🌙", name: "crescent_moon" },
  { char: "🌈", name: "rainbow" },
  { char: "❤️", name: "heart" },
  { char: "💙", name: "blue_heart" },
  { char: "💜", name: "purple_heart" },
  { char: "💚", name: "green_heart" },
  { char: "💛", name: "yellow_heart" },
  { char: "🖤", name: "black_heart" },
  { char: "⚡", name: "zap" },
  { char: "✅", name: "white_check_mark" },
  { char: "❌", name: "x" },
  { char: "👀", name: "eyes" },
  { char: "👍", name: "thumbsup" },
  { char: "👎", name: "thumbsdown" },
  { char: "🫡", name: "saluting_face" },
];

const DISCORD_EMOJI_MAP = Object.fromEntries(
  STATUS_EMOJI_OPTIONS.map(({ char, name }) => [name.toLowerCase(), char])
);

const EMOJI_CHAR_RE = /\p{Extended_Pictographic}/u;

/** Resolve a Discord emoji_name (or pasted unicode) to a glyph for Twemoji rendering. */
export function resolveEmojiGlyph(name: string): string | null {
  const trimmed = String(name || "").trim();
  if (!trimmed) return null;
  if (EMOJI_CHAR_RE.test(trimmed)) return trimmed;
  const key = trimmed.toLowerCase().replace(/^:+|:+$/g, "");
  return DISCORD_EMOJI_MAP[key] ?? null;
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
