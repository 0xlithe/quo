import { useEffect, useRef, useState } from "react";
import { Smile } from "lucide-react";
import { cn } from "../lib/utils";
import { resolveEmojiGlyph, emojiMartData } from "../lib/emoji";
import { EmojiGlyph } from "./EmojiGlyph";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

type MartEmoji = {
  id?: string;
  native?: string;
};

function storedFromMart(emoji: MartEmoji): string {
  const native = String(emoji?.native || "").trim();
  if (native) return native;
  return String(emoji?.id || "").replace(/-/g, "_");
}

function DiscordEmojiPicker({ onSelect }: { onSelect: (stored: string) => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;

    void (async () => {
      const { Picker } = await import("emoji-mart");
      if (cancelled || !hostRef.current) return;
      const picker = new Picker({
        data: emojiMartData,
        theme: "dark",
        set: "native",
        autoFocus: true,
        previewPosition: "bottom",
        skinTonePosition: "preview",
        maxFrequentRows: 2,
        perLine: 8,
        emojiButtonSize: 34,
        emojiSize: 22,
        emojiVersion: 15,
        onEmojiSelect: (emoji: MartEmoji) => {
          const stored = storedFromMart(emoji);
          if (stored) onSelectRef.current(stored);
        },
      }) as unknown as HTMLElement;
      host.replaceChildren(picker);
    })();

    return () => {
      cancelled = true;
      host.replaceChildren();
    };
  }, []);

  return <div ref={hostRef} className="quo-emoji-mart" />;
}

export function CustomStatusField({
  value,
  emoji,
  onValueChange,
  onEmojiChange,
  onBlur,
  placeholder = "Status text",
  disabled,
  maxLength = 128,
  className,
}: {
  value: string;
  emoji: string;
  onValueChange: (value: string) => void;
  onEmojiChange: (name: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  disabled?: boolean;
  maxLength?: number;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const preview = resolveEmojiGlyph(emoji);

  const pickEmoji = (stored: string) => {
    const current = resolveEmojiGlyph(emoji) || emoji;
    const next = resolveEmojiGlyph(stored) || stored;
    onEmojiChange(current && current === next ? "" : stored);
    setOpen(false);
  };

  return (
    <div className={cn("relative", className)}>
      <input
        value={value}
        disabled={disabled}
        onChange={(e) => onValueChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        maxLength={maxLength}
        className="h-9 w-full rounded-md border border-border bg-elevated py-2 pl-3 pr-10 text-[12px] text-fg outline-none focus:border-accent disabled:opacity-60"
      />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            title="Pick emoji"
            className={cn(
              "absolute right-1 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted transition-colors",
              "hover:bg-surface hover:text-fg disabled:opacity-50",
              open && "bg-surface text-fg"
            )}
          >
            {preview ? (
              <EmojiGlyph className="text-[18px] leading-none">{preview}</EmojiGlyph>
            ) : (
              <Smile className="size-4" />
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent
          className="w-[324px] overflow-hidden p-0"
          align="end"
          collisionPadding={16}
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <DiscordEmojiPicker onSelect={pickEmoji} />
        </PopoverContent>
      </Popover>
    </div>
  );
}

export function ReactionEmojiPicker({
  emoji,
  onEmojiChange,
  disabled,
  className,
}: {
  emoji: string;
  onEmojiChange: (name: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const preview = resolveEmojiGlyph(emoji);

  const pickEmoji = (stored: string) => {
    onEmojiChange(stored);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          title="Pick reaction emoji"
          className={cn(
            "flex h-9 min-w-[3rem] items-center justify-center gap-1 rounded-md border border-border bg-elevated px-2 text-muted transition-colors",
            "hover:border-border-strong hover:text-fg disabled:opacity-50",
            open && "border-accent text-fg",
            className
          )}
        >
          {preview ? (
            <EmojiGlyph className="text-[20px] leading-none">{preview}</EmojiGlyph>
          ) : (
            <Smile className="size-4" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[324px] overflow-hidden p-0"
        align="start"
        collisionPadding={16}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <DiscordEmojiPicker onSelect={pickEmoji} />
      </PopoverContent>
    </Popover>
  );
}
