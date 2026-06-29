import { motion } from "framer-motion";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

import type { StatusValue } from "../global";



export const STATUS_ORDER: StatusValue[] = ["online", "idle", "dnd", "invisible"];



export const STATUS_META: Record<StatusValue, { label: string; color: string }> = {

  online: { label: "Online", color: "var(--color-online)" },

  idle: { label: "Idle", color: "var(--color-idle)" },

  dnd: { label: "Do Not Disturb", color: "var(--color-dnd)" },

  invisible: { label: "Invisible", color: "var(--color-offline)" },

};



export function Dot({ color, pulse = false }: { color: string; pulse?: boolean }) {

  return (

    <motion.span

      className="inline-block shrink-0 rounded-full"

      style={{ width: 8, height: 8, backgroundColor: color }}

      animate={pulse ? { opacity: [1, 0.35, 1] } : { opacity: 1 }}

      transition={

        pulse ? { duration: 1.4, repeat: Infinity, ease: "easeInOut" } : { duration: 0.2 }

      }

    />

  );

}



function StatusTriggerLabel({ value }: { value?: StatusValue }) {

  if (!value || !STATUS_META[value]) {

    return <SelectValue placeholder="Status…" />;

  }

  const meta = STATUS_META[value];

  return (

    <span className="flex items-center gap-2">

      <Dot color={meta.color} />

      <span>{meta.label}</span>

    </span>

  );

}



export function StatusSelect({
  value,
  onChange,
  placeholder,
  className,
  actionOnly = false,
  disabled = false,
}: {
  value?: StatusValue;
  onChange: (v: StatusValue) => void;
  placeholder?: string;
  className?: string;
  /** No fixed value — for one-shot actions like “Set all”. */
  actionOnly?: boolean;
  disabled?: boolean;
}) {
  const trigger = (
    <SelectTrigger className={className ?? "w-[164px]"} disabled={disabled}>
      {actionOnly || !value ? (
        <SelectValue placeholder={placeholder ?? "Status…"} />
      ) : (
        <StatusTriggerLabel value={value} />
      )}
    </SelectTrigger>
  );

  const content = (
    <SelectContent>
      {STATUS_ORDER.map((s) => (
        <SelectItem key={s} value={s}>
          <span className="flex items-center gap-2">
            <Dot color={STATUS_META[s].color} />
            {STATUS_META[s].label}
          </span>
        </SelectItem>
      ))}
    </SelectContent>
  );

  if (actionOnly) {
    return (
      <Select disabled={disabled} onValueChange={(v) => onChange(v as StatusValue)}>
        {trigger}
        {content}
      </Select>
    );
  }

  return (
    <Select disabled={disabled} value={value} onValueChange={(v) => onChange(v as StatusValue)}>
      {trigger}
      {content}
    </Select>
  );
}


