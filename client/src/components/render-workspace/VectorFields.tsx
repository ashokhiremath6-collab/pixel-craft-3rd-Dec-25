import { Input } from "@/components/ui/input";

type Vector = [number, number, number];
type Props = { label: string; value: Vector; onChange: (value: Vector) => void; step?: number };

export function VectorFields({ label, value, onChange, step = .01 }: Props) {
  return <fieldset className="min-w-0">
    <legend className="mb-1.5 text-[11px] font-semibold uppercase tracking-[.12em] text-[#78776e]">{label}</legend>
    <div className="grid grid-cols-3 gap-1.5">
      {(["X", "Y", "Z"] as const).map((axis, index) => <label key={axis} className="min-w-0">
        <span className="sr-only">{label} {axis}</span>
        <Input aria-label={`${label} ${axis}`} type="number" step={step} value={value[index]} onChange={event => onChange(value.map((current, item) => item === index ? Number(event.target.value) : current) as Vector)} className="h-9 px-2 text-xs tabular-nums" />
      </label>)}
    </div>
  </fieldset>;
}
