import type { ReactNode } from "react";
import { cn } from "../lib/utils";

export function EmojiGlyph({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <span className={cn("font-emoji", className)}>{children}</span>;
}
