import { formatCustomStatusLine, resolveEmojiGlyph } from "../lib/emoji";
import { EmojiGlyph } from "./EmojiGlyph";
import { cn } from "../lib/utils";

export function CustomStatusLine({
  text,
  emojiName,
  className,
}: {
  text?: string;
  emojiName?: string;
  className?: string;
}) {
  const glyph = resolveEmojiGlyph(emojiName || "");
  const body = String(text || "").trim();

  if (!glyph && !body) return null;

  if (glyph) {
    return (
      <span className={cn("inline-flex min-w-0 items-center gap-1 truncate", className)}>
        <EmojiGlyph className="shrink-0 text-[14px] leading-none">{glyph}</EmojiGlyph>
        {body ? <span className="truncate">{body}</span> : null}
      </span>
    );
  }

  return <span className={cn("truncate font-emoji", className)}>{formatCustomStatusLine(body)}</span>;
}
