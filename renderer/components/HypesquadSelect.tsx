import { cn } from "../lib/utils";

export type HypesquadHouseId = 1 | 2 | 3;

const HOUSES: Array<{
  id: HypesquadHouseId | null;
  label: string;
  color: string;
}> = [
  { id: null, label: "None", color: "var(--color-offline)" },
  { id: 1, label: "Bravery", color: "#9b84ec" },
  { id: 2, label: "Brilliance", color: "#f47b67" },
  { id: 3, label: "Balance", color: "#45ddc0" },
];

export function HypesquadSelect({
  value,
  onChange,
  disabled,
}: {
  value: HypesquadHouseId | null | undefined;
  onChange: (houseId: HypesquadHouseId | null) => void;
  disabled?: boolean;
}) {
  return (
    <div className="grid grid-cols-4 gap-1">
      {HOUSES.map((house) => {
        const selected = (value ?? null) === house.id;
        return (
          <button
            key={house.label}
            type="button"
            disabled={disabled}
            onClick={() => onChange(house.id)}
            title={house.label}
            className={cn(
              "flex h-8 items-center justify-center gap-1 rounded-md border px-1 text-[10px] font-medium transition-colors disabled:opacity-50",
              selected
                ? "border-border-strong bg-elevated text-fg"
                : "border-border bg-elevated/40 text-muted hover:bg-elevated hover:text-fg"
            )}
          >
            <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: house.color }} />
            <span className="truncate">{house.label}</span>
          </button>
        );
      })}
    </div>
  );
}
