import React, { useState } from 'react';
import { Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { EquipmentCategoryConfig } from '../../contexts/SettingsContext';

interface EquipmentCategoriesEditorProps {
  categories: EquipmentCategoryConfig[];
  canEdit: boolean;
  onChange: (updated: EquipmentCategoryConfig[]) => void;
  onResetDefault: () => void;
}

const COLOR_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'blue', label: 'Blue' },
  { value: 'indigo', label: 'Indigo' },
  { value: 'emerald', label: 'Emerald' },
  { value: 'sky', label: 'Sky' },
  { value: 'cyan', label: 'Cyan' },
  { value: 'amber', label: 'Amber' },
  { value: 'purple', label: 'Purple' },
];

/**
 * Interactive IQAC editor for Booking Form Section 5 primary service cards and sub-options.
 */
export const EquipmentCategoriesEditor: React.FC<EquipmentCategoriesEditorProps> = ({
  categories,
  canEdit,
  onChange,
  onResetDefault,
}) => {
  const [newSubInputs, setNewSubInputs] = useState<Record<number, string>>({});
  const [newCardTitle, setNewCardTitle] = useState('');
  const [newCardIcon, setNewCardIcon] = useState('🎛️');
  const [newCardColor, setNewCardColor] = useState('blue');

  const updateCategory = (index: number, patch: Partial<EquipmentCategoryConfig>) => {
    onChange(categories.map((cat, idx) => (idx === index ? { ...cat, ...patch } : cat)));
  };

  const removeCategory = (index: number) => {
    if (categories.length <= 1) return;
    onChange(categories.filter((_, idx) => idx !== index));
  };

  const addSubOption = (catIdx: number) => {
    const raw = (newSubInputs[catIdx] || '').trim();
    if (!raw) return;
    const cat = categories[catIdx];
    if (!cat) return;
    if (cat.options.some((o) => o.label.toLowerCase() === raw.toLowerCase() || o.id.toLowerCase() === raw.toLowerCase())) {
      setNewSubInputs((prev) => ({ ...prev, [catIdx]: '' }));
      return;
    }
    updateCategory(catIdx, {
      subPrompt: cat.subPrompt || 'Select Options:',
      options: [...cat.options, { id: raw, label: raw }],
    });
    setNewSubInputs((prev) => ({ ...prev, [catIdx]: '' }));
  };

  const removeSubOption = (catIdx: number, optIndex: number) => {
    const cat = categories[catIdx];
    if (!cat) return;
    updateCategory(catIdx, {
      options: cat.options.filter((_, i) => i !== optIndex),
    });
  };

  const addNewCategory = () => {
    const title = newCardTitle.trim();
    if (!title) return;
    if (categories.some((c) => c.title.toLowerCase() === title.toLowerCase() || c.id.toLowerCase() === title.toLowerCase())) {
      setNewCardTitle('');
      return;
    }
    onChange([
      ...categories,
      {
        id: title,
        title,
        icon: newCardIcon.trim() || '🎛️',
        color: newCardColor,
        options: [],
      },
    ]);
    setNewCardTitle('');
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-extrabold text-slate-800 dark:text-slate-100 uppercase tracking-wider">
            Booking Form Section 5 Cards &amp; Equipment Options
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Edit card titles or add/remove sub-options shown to faculty when reserving a hall.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={onResetDefault}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Default</span>
          </button>
        )}
      </div>

      <div className="space-y-2.5 max-h-[34rem] overflow-y-auto pr-1">
        {categories.map((cat, idx) => (
          <div
            key={`${cat.id}-${idx}`}
            className="p-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5"
          >
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                disabled={!canEdit}
                maxLength={4}
                value={cat.icon}
                onChange={(e) => updateCategory(idx, { icon: e.target.value })}
                aria-label="Category icon"
                className="w-11 text-center px-1.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs disabled:opacity-60"
              />
              <input
                type="text"
                disabled={!canEdit}
                value={cat.title}
                onChange={(e) => updateCategory(idx, { title: e.target.value })}
                placeholder="Category card title"
                className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs font-bold disabled:opacity-60"
              />
              <select
                disabled={!canEdit}
                value={cat.color}
                onChange={(e) => updateCategory(idx, { color: e.target.value })}
                className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-700 dark:text-slate-300 disabled:opacity-60"
              >
                {COLOR_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              {canEdit && categories.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeCategory(idx)}
                  title="Remove equipment category card"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {cat.options.map((opt, optIdx) => (
                <span
                  key={`${opt.id}-${optIdx}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                >
                  <span>{opt.label}</span>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => removeSubOption(idx, optIdx)}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      aria-label={`Remove ${opt.label}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ))}
              {cat.options.length === 0 && (
                <span className="text-[11px] text-slate-400 italic">
                  Single-click toggle (no sub-options — add sub-options below if needed)
                </span>
              )}
            </div>

            {canEdit && (
              <div className="flex gap-1.5">
                <input
                  type="text"
                  placeholder={`Add sub-option inside "${cat.title}"...`}
                  value={newSubInputs[idx] || ''}
                  onChange={(e) =>
                    setNewSubInputs((prev) => ({ ...prev, [idx]: e.target.value }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addSubOption(idx);
                    }
                  }}
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => addSubOption(idx)}
                  disabled={!(newSubInputs[idx] || '').trim()}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-40 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Option</span>
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {canEdit && (
        <div className="p-3 rounded-xl border border-dashed border-blue-300 dark:border-blue-800/80 bg-blue-50/40 dark:bg-blue-950/20 flex flex-wrap gap-2 items-center">
          <input
            type="text"
            maxLength={4}
            value={newCardIcon}
            onChange={(e) => setNewCardIcon(e.target.value)}
            aria-label="New card icon"
            className="w-11 text-center px-1.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
          />
          <input
            type="text"
            placeholder="New category card title (e.g. Refreshments / VIP Pantry)"
            value={newCardTitle}
            onChange={(e) => setNewCardTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addNewCategory();
              }
            }}
            className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
          />
          <select
            value={newCardColor}
            onChange={(e) => setNewCardColor(e.target.value)}
            className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-300"
          >
            {COLOR_OPTIONS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={addNewCategory}
            disabled={!newCardTitle.trim()}
            className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Card</span>
          </button>
        </div>
      )}
    </div>
  );
};
