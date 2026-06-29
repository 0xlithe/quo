import { cn } from "../lib/utils";
import type { Lane } from "../global";

export function LaneBadge({ lane, lanes }: { lane: string; lanes: Lane[] }) {
  const label = lanes.find((l) => l.id === lane)?.label || lane;
  return (
    <span className="rounded-full border border-border bg-elevated px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
      {label}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: string }) {
  const colors: Record<string, string> = {
    urgent: "border-dnd/40 bg-dnd/10 text-dnd",
    high: "border-idle/40 bg-idle/10 text-idle",
    normal: "border-border bg-elevated text-muted",
  };
  return (
    <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase", colors[priority] || colors.normal)}>
      {priority}
    </span>
  );
}

export function LaneSelect({
  value,
  lanes,
  onChange,
  className,
}: {
  value: string;
  lanes: Lane[];
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        "h-8 rounded-md border border-border bg-elevated px-2 text-[12px] text-fg outline-none focus:border-accent",
        className
      )}
    >
      {lanes.map((l) => (
        <option key={l.id} value={l.id}>
          {l.label}
        </option>
      ))}
    </select>
  );
}
