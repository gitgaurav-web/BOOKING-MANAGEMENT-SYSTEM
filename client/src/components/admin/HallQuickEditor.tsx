import React, { useEffect, useState } from 'react';
import { Building2, CheckCircle2, MapPin, Save, Tag, Users } from 'lucide-react';
import { apiRequest } from '../../services/api';
import {
  useSettings,
  getHallCalendarLabel,
  buildUpdatedHallCalendarLabels,
} from '../../contexts/SettingsContext';
import { Hall } from '../../types';

interface HallQuickEditorProps {
  canEdit: boolean;
}

/**
 * Column-by-column inline editor inside IQAC Settings for updating campus hall capacities,
 * locations, statuses, and descriptions without leaving Settings.
 */
export const HallQuickEditor: React.FC<HallQuickEditorProps> = ({ canEdit }) => {
  const { settings, refreshSettings } = useSettings();
  const [halls, setHalls] = useState<Hall[]>([]);
  const [calendarLabels, setCalendarLabels] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    loadHalls();
  }, []);

  const loadHalls = async () => {
    try {
      setLoading(true);
      const data = await apiRequest<Hall[]>('/halls');
      setHalls(data);
      const initialLabels: Record<string, string> = {};
      data.forEach((h) => {
        initialLabels[h.id] = getHallCalendarLabel(h, settings.hallCalendarLabels);
      });
      setCalendarLabels(initialLabels);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load campus halls.');
    } finally {
      setLoading(false);
    }
  };

  const updateField = (id: string, field: keyof Hall, value: string | number) => {
    setHalls((prev) => prev.map((h) => (h.id === id ? { ...h, [field]: value } : h)));
  };

  const handleSaveHall = async (hall: Hall) => {
    try {
      setSavingId(hall.id);
      setErrorMsg(null);
      const nextCalendarLabel = (calendarLabels[hall.id] || '').trim() || getHallCalendarLabel(hall, settings.hallCalendarLabels);
      const updatedHallCalendarLabels = buildUpdatedHallCalendarLabels(
        hall,
        nextCalendarLabel,
        settings.hallCalendarLabels
      );

      await apiRequest(`/halls/${hall.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: hall.name,
          code: hall.code,
          description: hall.description,
          location: hall.location,
          capacity: Number(hall.capacity) || 100,
          facilities: hall.facilities || [],
          image: hall.image || null,
          status: hall.status || 'ACTIVE',
        }),
      });

      await apiRequest('/settings', {
        method: 'PUT',
        body: JSON.stringify({
          hallCalendarLabels: updatedHallCalendarLabels,
        }),
      });
      await refreshSettings();
      setCalendarLabels((prev) => ({ ...prev, [hall.id]: nextCalendarLabel }));
      setSavedId(hall.id);
      setTimeout(() => setSavedId(null), 3000);
    } catch (err: any) {
      setErrorMsg(err?.message || `Failed to save ${hall.name}`);
    } finally {
      setSavingId(null);
    }
  };

  if (loading) {
    return (
      <div className="p-6 text-center text-xs text-slate-500">
        Loading campus halls configuration...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {halls.map((hall) => {
          const isSeminar = hall.name.toLowerCase().includes('seminar');
          const previewImage = isSeminar
            ? '/images/seminar-hall-stage.jpg'
            : hall.image && !hall.image.includes('unsplash.com')
            ? hall.image
            : '/images/av-hall.jpg';

          return (
            <div
              key={hall.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 overflow-hidden flex flex-col justify-between"
            >
              <div>
                <div className="relative h-36 bg-slate-900">
                  <img
                    src={previewImage}
                    alt={hall.name}
                    className="w-full h-full object-cover opacity-90"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/30 to-transparent" />
                  <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-slate-950/85 text-amber-300 border border-amber-400/30">
                      {hall.code}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg bg-blue-950/90 text-white border border-blue-400/30">
                      <Users className="w-3.5 h-3.5 text-amber-400" />
                      <span>{hall.capacity} Seats</span>
                    </span>
                  </div>
                </div>

                <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Hall Display Name
                    </label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={hall.name}
                      onChange={(e) => updateField(hall.id, 'name', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white disabled:opacity-60"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                      <Tag className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Calendar Badge Label</span>
                    </label>
                    <input
                      type="text"
                      maxLength={36}
                      disabled={!canEdit}
                      placeholder="e.g. Seminar or Sir MV Hall"
                      value={calendarLabels[hall.id] ?? getHallCalendarLabel(hall, settings.hallCalendarLabels)}
                      onChange={(e) =>
                        setCalendarLabels((prev) => ({ ...prev, [hall.id]: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-semibold disabled:opacity-60"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                      <Users className="w-3.5 h-3.5 text-blue-500" />
                      <span>Seating Capacity</span>
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={5000}
                      disabled={!canEdit}
                      value={hall.capacity}
                      onChange={(e) => updateField(hall.id, 'capacity', Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-bold disabled:opacity-60"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Operational Status</span>
                    </label>
                    <select
                      disabled={!canEdit}
                      value={hall.status}
                      onChange={(e) => updateField(hall.id, 'status', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white disabled:opacity-60"
                    >
                      <option value="ACTIVE">ACTIVE (Open for Booking)</option>
                      <option value="MAINTENANCE">MAINTENANCE (Paused)</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Campus Block / Floor Location</span>
                    </label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={hall.location}
                      onChange={(e) => updateField(hall.id, 'location', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white disabled:opacity-60"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Facility Overview / Description
                    </label>
                    <textarea
                      rows={2}
                      disabled={!canEdit}
                      value={hall.description}
                      onChange={(e) => updateField(hall.id, 'description', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white disabled:opacity-60"
                    />
                  </div>
                </div>
              </div>

              {canEdit && (
                <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-700/80 bg-white/70 dark:bg-slate-900/60 flex items-center justify-between gap-2">
                  {savedId === hall.id ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Hall updated!</span>
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Saves directly to campus hall directory
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSaveHall(hall)}
                    disabled={savingId === hall.id}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs shadow-xs transition cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingId === hall.id ? 'Saving...' : 'Update Hall'}</span>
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
