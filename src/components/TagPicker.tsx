import { useState } from 'react';
import { X } from 'lucide-react';
export function TagPicker({
  label,
  value,
  options,
  onChange,
  max = 12,
}: {
  label: string;
  value: string[];
  options: string[];
  onChange: (value: string[]) => void;
  max?: number;
}) {
  const [custom, setCustom] = useState('');
  function add(raw: string) {
    const next = raw.trim().slice(0, 100);
    if (next && !value.includes(next) && value.length < max) onChange([...value, next]);
    setCustom('');
  }
  return (
    <fieldset className="tag-picker">
      <legend>{label}</legend>
      <div className="tags">
        {value.map((v) => (
          <button
            type="button"
            className="tag active"
            key={v}
            onClick={() => onChange(value.filter((x) => x !== v))}
          >
            {v}
            <X size={12} />
          </button>
        ))}
      </div>
      <div className="tags">
        {options
          .filter((v) => !value.includes(v))
          .map((v) => (
            <button
              type="button"
              disabled={value.length >= max}
              className="tag"
              key={v}
              onClick={() => add(v)}
            >
              + {v}
            </button>
          ))}
      </div>
      <div className="inline-form">
        <input
          aria-label={`Свой вариант: ${label}`}
          placeholder="Добавить свой вариант"
          value={custom}
          maxLength={100}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add(custom);
            }
          }}
        />
        <button
          type="button"
          className="ghost-btn"
          onClick={() => add(custom)}
          disabled={!custom.trim() || value.length >= max}
        >
          Добавить
        </button>
      </div>
    </fieldset>
  );
}
