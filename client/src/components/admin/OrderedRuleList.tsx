import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Check, Edit2, Plus, RotateCcw, Trash2 } from 'lucide-react';

interface OrderedRuleListProps {
  title: string;
  subtitle: string;
  badgeText: string;
  items: string[];
  canEdit: boolean;
  inputLabel: string;
  inputPlaceholder: string;
  addButtonLabel: string;
  accentColor?: 'purple' | 'blue';
  onChange: (updatedItems: string[]) => void;
  onResetDefault?: () => void;
  minItems?: number;
}

/**
 * Reusable numbered rule/guideline list with add, inline-edit, reorder, delete, and optional reset.
 */
export const OrderedRuleList: React.FC<OrderedRuleListProps> = ({
  title,
  subtitle,
  badgeText,
  items,
  canEdit,
  inputLabel,
  inputPlaceholder,
  addButtonLabel,
  accentColor = 'blue',
  onChange,
  onResetDefault,
  minItems = 1,
}) => {
  const [newInput, setNewInput] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState('');

  const isPurple = accentColor === 'purple';
  const btnPrimary = isPurple
    ? 'bg-purple-600 hover:bg-purple-700'
    : 'bg-blue-600 hover:bg-blue-700';

  const handleAdd = (e?: React.MouseEvent | React.KeyboardEvent) => {
    if (e) e.preventDefault();
    const trimmed = newInput.trim();
    if (!trimmed) return;
    onChange([...items, trimmed]);
    setNewInput('');
  };

  const handleDelete = (index: number) => {
    if (items.length <= minItems) {
      alert(`At least ${minItems} item is required.`);
      return;
    }
    onChange(items.filter((_, idx) => idx !== index));
    if (editingIndex === index) {
      setEditingIndex(null);
      setEditingValue('');
    }
  };

  const handleMove = (index: number, direction: 'up' | 'down') => {
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= items.length) return;
    const copy = [...items];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    onChange(copy);
  };

  const handleSaveEdit = (index: number) => {
    const trimmed = editingValue.trim();
    if (!trimmed) return;
    const copy = [...items];
    copy[index] = trimmed;
    onChange(copy);
    setEditingIndex(null);
    setEditingValue('');
  };

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-extrabold text-slate-900 dark:text-white uppercase tracking-wide">
            {title}
          </h4>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            {badgeText}
          </span>
          {canEdit && onResetDefault && (
            <button
              type="button"
              onClick={onResetDefault}
              className="px-2.5 py-1 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold transition flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Default</span>
            </button>
          )}
        </div>
      </div>

      {canEdit && (
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-2">
          <label className="block font-semibold text-slate-700 dark:text-slate-300 text-xs">
            {inputLabel}
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder={inputPlaceholder}
              value={newInput}
              onChange={(e) => setNewInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAdd(e);
                }
              }}
              className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
            />
            <button
              type="button"
              onClick={handleAdd}
              disabled={!newInput.trim()}
              className={`px-3.5 py-2 rounded-xl ${btnPrimary} disabled:opacity-40 text-white font-semibold text-xs transition flex items-center gap-1 shrink-0 cursor-pointer`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{addButtonLabel}</span>
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
        {items.map((item, index) => {
          const isEditing = editingIndex === index;
          return (
            <div
              key={index}
              className={`p-3 rounded-xl border transition flex items-start justify-between gap-2.5 ${
                isEditing
                  ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-300 dark:border-blue-800'
                  : 'bg-white dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80'
              }`}
            >
              <div className="flex items-start gap-2.5 flex-1 min-w-0">
                <span className="shrink-0 w-5 h-5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-[11px] flex items-center justify-center mt-0.5">
                  {index + 1}
                </span>
                {isEditing ? (
                  <div className="flex-1 space-y-2">
                    <textarea
                      rows={2}
                      value={editingValue}
                      onChange={(e) => setEditingValue(e.target.value)}
                      className="w-full p-2 rounded-lg border border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(index)}
                        disabled={!editingValue.trim()}
                        className={`px-2.5 py-1 rounded-md ${btnPrimary} text-white font-semibold text-xs flex items-center gap-1 cursor-pointer`}
                      >
                        <Check className="w-3 h-3" />
                        <span>Save</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingIndex(null);
                          setEditingValue('');
                        }}
                        className="px-2.5 py-1 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed break-words">
                    {item}
                  </p>
                )}
              </div>

              {canEdit && !isEditing && (
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleMove(index, 'up')}
                    disabled={index === 0}
                    title="Move Up"
                    className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-white disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMove(index, 'down')}
                    disabled={index === items.length - 1}
                    title="Move Down"
                    className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-white disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingIndex(index);
                      setEditingValue(item);
                    }}
                    title="Edit"
                    className="p-1 rounded text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/60 cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(index)}
                    title="Delete"
                    className="p-1 rounded text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/60 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
