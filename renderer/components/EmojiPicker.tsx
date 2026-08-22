import { useState } from "react";
import { Smile } from "lucide-react";
import { cn } from "../lib/utils";
import { STATUS_EMOJI_OPTIONS, resolveEmojiGlyph } from "../lib/emoji";
import { EmojiGlyph } from "./EmojiGlyph";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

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

  const pickEmoji = (name: string) => {
    onEmojiChange(emoji === name ? "" : name);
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
        <PopoverContent className="w-[280px] p-2" align="end">
          <div className="grid grid-cols-8 gap-0.5">
            {STATUS_EMOJI_OPTIONS.map(({ char, name }) => (
              <button
                key={name}
                type="button"
                title={name}
                onClick={() => pickEmoji(name)}
                className={cn(
                  "flex size-8 items-center justify-center rounded-md border text-[17px] leading-none transition-colors",
                  emoji === name
                    ? "border-accent bg-accent/15"
                    : "border-transparent hover:border-border hover:bg-elevated"
                )}
              >
                <EmojiGlyph>{char}</EmojiGlyph>
              </button>
            ))}
          </div>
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

  const pickEmoji = (name: string) => {
    onEmojiChange(name);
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
      <PopoverContent className="w-[280px] p-2" align="start">
        <div className="grid grid-cols-8 gap-0.5">
          {STATUS_EMOJI_OPTIONS.map(({ char, name }) => (
            <button
              key={name}
              type="button"
              title={name}
              onClick={() => pickEmoji(name)}
              className={cn(
                "flex size-8 items-center justify-center rounded-md border text-[17px] leading-none transition-colors",
                emoji === name
                  ? "border-accent bg-accent/15"
                  : "border-transparent hover:border-border hover:bg-elevated"
              )}
            >
              <EmojiGlyph>{char}</EmojiGlyph>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
