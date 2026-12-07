"use client";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type { CustomizationConfig } from "@/lib/customization";

interface Props {
  value: CustomizationConfig;
  onChange: (value: CustomizationConfig) => void;
}

const TYPE_LABELS: Record<CustomizationConfig["type"], string> = {
  none: "Sin personalización",
  sin_list: "Lista SIN",
  ingredient_pick: "Elegir ingredientes",
  flavor_picker: "Sabores",
};

export function CustomizationEditor({ value, onChange }: Props) {
  const handleTypeChange = (type: CustomizationConfig["type"]) => {
    if (type === "none") {
      onChange({ type: "none" });
    } else if (type === "sin_list") {
      onChange({ type: "sin_list", options: (value as { options?: string[] }).options ?? [] });
    } else if (type === "ingredient_pick") {
      const opts = (value as { options?: string[] }).options ?? [];
      onChange({ type: "ingredient_pick", required_count: 1, options: opts });
    } else if (type === "flavor_picker") {
      onChange({ type: "flavor_picker", options: (value as { options?: string[] }).options ?? [] });
    }
  };

  const getOptions = (): string[] => {
    if (value.type === "none") return [];
    return (value as { options: string[] }).options;
  };

  const setOptions = (options: string[]) => {
    if (value.type === "none") return;
    if (value.type === "ingredient_pick") {
      onChange({ ...value, options });
    } else {
      onChange({ ...value, options } as CustomizationConfig);
    }
  };

  const addOption = () => setOptions([...getOptions(), ""]);

  const removeOption = (index: number) => {
    const opts = getOptions().filter((_, i) => i !== index);
    setOptions(opts);
  };

  const updateOption = (index: number, text: string) => {
    const opts = [...getOptions()];
    opts[index] = text;
    setOptions(opts);
  };

  return (
    <div className="space-y-4 rounded-2xl border border-border bg-surface-2 p-4">
      <div>
        <label className="text-sm font-semibold text-muted">Tipo de personalización</label>
        <select
          className="mt-1 h-11 w-full rounded-2xl border border-border bg-surface px-4 text-base text-ink"
          value={value.type}
          onChange={(e) => handleTypeChange(e.target.value as CustomizationConfig["type"])}
        >
          {(Object.keys(TYPE_LABELS) as CustomizationConfig["type"][]).map((t) => (
            <option key={t} value={t}>
              {TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </div>

      {value.type === "ingredient_pick" && (
        <div>
          <label className="text-sm font-semibold text-muted">Cantidad requerida</label>
          <Input
            type="number"
            min={1}
            max={getOptions().length || 1}
            value={value.required_count}
            onChange={(e) =>
              onChange({ ...value, required_count: Number(e.target.value) })
            }
            className="mt-1"
          />
        </div>
      )}

      {value.type !== "none" && (
        <div className="space-y-2">
          <label className="text-sm font-semibold text-muted">Opciones</label>
          {getOptions().map((opt, i) => (
            <div key={i} className="flex gap-2">
              <Input
                value={opt}
                onChange={(e) => updateOption(i, e.target.value)}
                placeholder={`Opción ${i + 1}`}
              />
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => removeOption(i)}
              >
                Quitar
              </Button>
            </div>
          ))}
          <Button type="button" variant="secondary" size="md" onClick={addOption}>
            + Agregar opción
          </Button>
        </div>
      )}
    </div>
  );
}
