import React, { useState, useEffect } from 'react';
import { apiRequest } from '../../services/api';
import {
  Building2,
  CheckCircle2,
  CloudUpload,
  Eye,
  FileText,
  Lock,
  Mail,
  Plus,
  RotateCcw,
  Save,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  useSettings,
  DEFAULT_BOOKING_TERMS,
  parseBookingTerms,
  DEFAULT_BOOKING_PURPOSES,
  parseBookingPurposes,
  DEFAULT_EQUIPMENT_CATEGORIES,
  parseEquipmentCategories,
  DEFAULT_EMAIL_SETTINGS,
  parseEmailGuidelines,
} from '../../contexts/SettingsContext';
import { useAuth } from '../../contexts/AuthContext';
import { DataArchivalManager } from '../../components/admin/DataArchivalManager';
import { OrderedRuleList } from '../../components/admin/OrderedRuleList';
import { HallQuickEditor } from '../../components/admin/HallQuickEditor';
import { EquipmentCategoriesEditor } from '../../components/admin/EquipmentCategoriesEditor';

type SettingsSectionTab =
  | 'ALL'
  | 'IDENTITY'
  | 'RULES'
  | 'HALLS'
  | 'CATALOG_TERMS'
  | 'EMAIL'
  | 'ARCHIVE';

const SECTION_TABS: Array<{ id: SettingsSectionTab; label: string; icon: React.ComponentType<any> }> = [
  { id: 'ALL', label: 'All Columns', icon: SlidersHorizontal },
  { id: 'IDENTITY', label: '1. Identity & Domain', icon: ShieldCheck },
  { id: 'RULES', label: '2. Booking Rules & Alerts', icon: Settings },
  { id: 'HALLS', label: '3. Halls & Seats', icon: Building2 },
  { id: 'CATALOG_TERMS', label: '4. Equipment, Purposes & Terms', icon: FileText },
  { id: 'EMAIL', label: '5. Email & Preview', icon: Mail },
  { id: 'ARCHIVE', label: '6. Google Drive Archive', icon: CloudUpload },
];

const inputClass =
  'w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white disabled:opacity-60 text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden';

export const AdminSettingsPage: React.FC = () => {
  const { refreshSettings } = useSettings();
  const { isSuperAdmin } = useAuth();
  const [activeSection, setActiveSection] = useState<SettingsSectionTab>('ALL');
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [newEquipmentInput, setNewEquipmentInput] = useState('');

  // Email Templates & Diagnostics State
  const [activeEmailTab, setActiveEmailTab] = useState<'APPROVED' | 'PENDING' | 'REJECTED' | 'CANCELLED'>('APPROVED');
  const [showEmailPreview, setShowEmailPreview] = useState(true);
  const [emailStatus, setEmailStatus] = useState<{
    configured: boolean;
    mode: string;
    host: string | null;
    port: number;
    sender: string;
  } | null>(null);
  const [testingEmail, setTestingEmail] = useState(false);
  const [testEmailResult, setTestEmailResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    loadSettings();
    apiRequest<any>('/settings/email-status')
      .then((res) => setEmailStatus(res))
      .catch(() => {});
  }, []);

  const loadSettings = async () => {
    try {
      setLoading(true);
      const data = await apiRequest('/settings');
      setSettings(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    try {
      setSaving(true);
      setSaveError(null);
      const { googleClientId: _ignoredReadOnly, ...writableSettings } = settings;
      await apiRequest('/settings', {
        method: 'PUT',
        body: JSON.stringify(writableSettings),
      });
      await refreshSettings();
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3500);
    } catch (err: any) {
      setSaveError(err.message || 'Failed to update settings');
    } finally {
      setSaving(false);
    }
  };

  const handleTestSmtpEmail = async () => {
    try {
      setTestingEmail(true);
      setTestEmailResult(null);
      const res = await apiRequest<{ sent: boolean; mode: string; message?: string; error?: string }>(
        '/settings/test-email',
        {
          method: 'POST',
          body: JSON.stringify({}),
        }
      );
      setTestEmailResult({
        ok: Boolean(res.sent),
        text: res.message || res.error || 'Verification completed.',
      });
    } catch (err: any) {
      setTestEmailResult({
        ok: false,
        text: err.message || 'Email test failed.',
      });
    } finally {
      setTestingEmail(false);
    }
  };

  const handleChange = (key: string, value: string) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const currentEquipmentList = (settings.customEquipmentCatalog || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const handleAddEquipment = (e?: React.MouseEvent | React.KeyboardEvent) => {
    if (e) e.preventDefault();
    const trimmed = newEquipmentInput.trim();
    if (!trimmed) return;
    if (currentEquipmentList.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      setNewEquipmentInput('');
      return;
    }
    handleChange('customEquipmentCatalog', [...currentEquipmentList, trimmed].join(', '));
    setNewEquipmentInput('');
  };

  const handleDeleteEquipment = (itemToDelete: string) => {
    handleChange(
      'customEquipmentCatalog',
      currentEquipmentList.filter((item) => item.toLowerCase() !== itemToDelete.toLowerCase()).join(', ')
    );
  };

  const currentTermsList = parseBookingTerms(settings.bookingTermsAndConditions);
  const currentPurposesList = parseBookingPurposes(settings.bookingPurposesCatalog);
  const currentEquipmentCategories = parseEquipmentCategories(settings.equipmentCategoriesCatalog);
  const currentGuidelinesList = parseEmailGuidelines(settings.emailFacultyGuidelines);

  const handleResetEquipmentCategories = () => {
    if (window.confirm('Restore default Booking Form Section 5 equipment cards and options?')) {
      handleChange('equipmentCategoriesCatalog', JSON.stringify(DEFAULT_EQUIPMENT_CATEGORIES));
    }
  };

  const handleResetTerms = () => {
    if (window.confirm('Restore default institutional Terms & Conditions?')) {
      handleChange('bookingTermsAndConditions', JSON.stringify(DEFAULT_BOOKING_TERMS));
    }
  };

  const handleResetPurposes = () => {
    if (window.confirm('Restore default Booking Purpose dropdown options?')) {
      handleChange('bookingPurposesCatalog', JSON.stringify(DEFAULT_BOOKING_PURPOSES));
    }
  };

  const handleResetEmailSettings = () => {
    if (window.confirm('Restore default institutional Email Templates and Content?')) {
      for (const [key, value] of Object.entries(DEFAULT_EMAIL_SETTINGS)) {
        handleChange(key, value);
      }
    }
  };

  const show = (tab: Exclude<SettingsSectionTab, 'ALL'>) =>
    activeSection === 'ALL' || activeSection === tab;

  if (loading) {
    return <div className="p-12 text-center text-slate-500 text-sm">Loading IQAC control panel...</div>;
  }

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header + Top Save CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              IQAC Control Center &amp; System Settings
            </h1>
            {isSuperAdmin && (
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-200 border border-purple-200 dark:border-purple-700 uppercase tracking-wider">
                IQAC Master Access
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Column-by-column management for college branding, hall seating capacity, booking policies, email templates, and Google Drive archival.
          </p>
        </div>

        <button
          type="button"
          onClick={() => handleSave()}
          disabled={saving}
          className="self-start sm:self-auto px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs shadow-md shadow-blue-500/20 transition flex items-center gap-2 cursor-pointer shrink-0"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'Saving Changes...' : 'Save Settings'}</span>
        </button>
      </div>

      {/* Category Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        {SECTION_TABS.map(({ id, label, icon: Icon }) => {
          const isActive = activeSection === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveSection(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                isActive
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {savedSuccess && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>All IQAC system settings saved cleanly to PostgreSQL!</span>
        </div>
      )}

      {saveError && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-semibold">
          {saveError}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* ROW 1: Two Structured Side-by-Side Columns (Identity & Domain | Booking Rules & Alerts) */}
        {(show('IDENTITY') || show('RULES')) && (
          <div
            className={`grid grid-cols-1 ${
              show('IDENTITY') && show('RULES') ? 'xl:grid-cols-2' : ''
            } gap-6 items-start`}
          >
            {/* COLUMN 1: Institutional Branding & Strict Domain */}
            {show('IDENTITY') && (
              <section className="p-5 sm:p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-widest text-blue-600 dark:text-blue-400">
                      Section 1
                    </span>
                    <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                      Institutional Identity &amp; Domain Lock
                    </h2>
                  </div>
                  <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      College / Organization Name
                    </label>
                    <input
                      type="text"
                      value={settings.institutionName || ''}
                      onChange={(e) => handleChange('institutionName', e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Current Academic Session
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Academic Session 2026-27"
                      value={settings.academicSession || ''}
                      onChange={(e) => handleChange('academicSession', e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Facilities Helpdesk Email
                    </label>
                    <input
                      type="email"
                      value={settings.contactEmail || ''}
                      onChange={(e) => handleChange('contactEmail', e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Facilities Contact Phone
                    </label>
                    <input
                      type="text"
                      value={settings.contactPhone || ''}
                      onChange={(e) => handleChange('contactPhone', e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Campus Location Address
                    </label>
                    <input
                      type="text"
                      value={settings.address || ''}
                      onChange={(e) => handleChange('address', e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Accreditation &amp; Affiliation Claims
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Approved by AICTE · Affiliated to VTU Belagavi · NAAC Accredited"
                      value={settings.accreditationText || ''}
                      onChange={(e) => handleChange('accreditationText', e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Strict Allowed Login Domain
                    </label>
                    <input
                      type="text"
                      placeholder="sairamce.edu.in"
                      value={settings.allowedEmailDomain || ''}
                      onChange={(e) => handleChange('allowedEmailDomain', e.target.value)}
                      className={inputClass}
                    />
                    <p className="text-[11px] text-slate-400 mt-1">
                      Strictly blocks non-institutional emails (like <code>@gmail.com</code>).
                    </p>
                  </div>
                </div>
              </section>
            )}

            {/* COLUMN 2: Booking Policies, Approval Switches & Dispatch Emails */}
            {show('RULES') && (
              <section className="p-5 sm:p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-widest text-indigo-600 dark:text-indigo-400">
                      Section 2
                    </span>
                    <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                      Booking Rules, Workflows &amp; Alert Emails
                    </h2>
                  </div>
                  <Settings className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Min Advance Notice (Days)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="30"
                      value={settings.minAdvanceNoticeDays ?? '0'}
                      onChange={(e) => handleChange('minAdvanceNoticeDays', e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Max Advance Window (Days)
                    </label>
                    <input
                      type="number"
                      min="7"
                      max="365"
                      value={settings.maxAdvanceNoticeDays || '90'}
                      onChange={(e) => handleChange('maxAdvanceNoticeDays', e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      IQAC Requisition Alert Email
                    </label>
                    <input
                      type="email"
                      placeholder="iqac@sairamce.edu.in"
                      value={settings.iqacNotificationEmail ?? 'iqac@sairamce.edu.in'}
                      onChange={(e) => handleChange('iqacNotificationEmail', e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Store &amp; Logistics Email
                    </label>
                    <input
                      type="email"
                      placeholder="store@sairamce.edu.in"
                      value={settings.storeNotificationEmail ?? 'store@sairamce.edu.in'}
                      onChange={(e) => handleChange('storeNotificationEmail', e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Public Upcoming Events Privacy Mode
                    </label>
                    <select
                      value={settings.publicUpcomingDisplay || 'EVENT_TITLE'}
                      onChange={(e) => handleChange('publicUpcomingDisplay', e.target.value)}
                      className={inputClass}
                    >
                      <option value="EVENT_TITLE">Full Event Title (e.g. "Cloud Computing FDP")</option>
                      <option value="DEPARTMENT_EVENT">Department Masked (e.g. "CSE Academic Event")</option>
                      <option value="RESERVED_SLOT">Fully Anonymous (e.g. "Reserved Academic Session")</option>
                    </select>
                  </div>
                </div>

                {/* Rule Toggles */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  {[
                    {
                      id: 'weekendPolicy',
                      key: 'allowWeekendBookings',
                      checked: settings.allowWeekendBookings === 'true',
                      label: 'Allow Weekend Bookings (Sat/Sun)',
                    },
                    {
                      id: 'holidayPolicy',
                      key: 'allowHolidayBookings',
                      checked: settings.allowHolidayBookings === 'true',
                      label: 'Allow Holiday Bookings',
                    },
                    {
                      id: 'approvalPolicy',
                      key: 'requireAdminApproval',
                      checked: settings.requireAdminApproval !== 'false',
                      label: 'Require IQAC Approval',
                    },
                    {
                      id: 'userApprovalPolicy',
                      key: 'requireUserApproval',
                      checked: settings.requireUserApproval === 'true',
                      label: 'Verify New User Accounts',
                    },
                    {
                      id: 'emailNotif',
                      key: 'emailNotificationsEnabled',
                      checked: settings.emailNotificationsEnabled === 'true',
                      label: 'Enable Automated Emails & PDF Pass',
                      span2: true,
                    },
                  ].map((toggle) => (
                    <label
                      key={toggle.id}
                      htmlFor={toggle.id}
                      className={`flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/70 cursor-pointer ${
                        toggle.span2 ? 'sm:col-span-2' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        id={toggle.id}
                        checked={toggle.checked}
                        onChange={(e) => handleChange(toggle.key, String(e.target.checked))}
                        className="rounded text-blue-600 h-4 w-4 shrink-0"
                      />
                      <span className="text-slate-700 dark:text-slate-200 font-semibold">
                        {toggle.label}
                      </span>
                    </label>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* SECTION 3: Campus Halls & Seating Capacity Quick Editor (2 Columns) */}
        {show('HALLS') && (
          <section className="p-5 sm:p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-amber-600 dark:text-amber-400">
                  Section 3
                </span>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Campus Halls, Seating Capacity &amp; Venue Info
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Directly update Hall Display Names, Calendar Badge Labels (e.g. Seminar &amp; Sir MV Hall), seating counts, floor locations, and status.
                </p>
              </div>
              <Building2 className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
            </div>

            <HallQuickEditor canEdit={isSuperAdmin} />
          </section>
        )}

        {/* ROW 2: Equipment Catalog (Left Column) | Terms & Conditions (Right Column) */}
        {show('CATALOG_TERMS') && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
            {/* COLUMN 4A: Technical Equipment Catalog */}
            <section className="p-5 sm:p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-blue-600 dark:text-blue-400">
                    Section 4A
                  </span>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Technical Equipment Catalog
                  </h2>
                </div>
                <span className="text-[11px] font-semibold text-slate-500 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  {currentEquipmentList.length} items
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-2">
                <label className="block font-semibold text-slate-700 dark:text-slate-300 text-xs">
                  Add New Equipment / Facility Option
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="e.g. Wireless Clicker, VIP Mic Setup..."
                    value={newEquipmentInput}
                    onChange={(e) => setNewEquipmentInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddEquipment(e);
                      }
                    }}
                    className={inputClass}
                  />
                  <button
                    type="button"
                    onClick={handleAddEquipment}
                    disabled={!newEquipmentInput.trim()}
                    className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white font-semibold text-xs transition flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {currentEquipmentList.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center w-full border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
                    No custom equipment options added yet.
                  </p>
                ) : (
                  currentEquipmentList.map((item) => (
                    <div
                      key={item}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 text-xs font-medium"
                    >
                      <span>{item}</span>
                      <button
                        type="button"
                        onClick={() => handleDeleteEquipment(item)}
                        className="p-0.5 rounded text-blue-500 hover:text-rose-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <details className="text-xs text-slate-500 pt-1">
                <summary className="cursor-pointer font-semibold hover:text-slate-700 dark:hover:text-slate-300">
                  Bulk Edit (Comma-Separated)
                </summary>
                <textarea
                  rows={2}
                  value={settings.customEquipmentCatalog || ''}
                  onChange={(e) => handleChange('customEquipmentCatalog', e.target.value)}
                  className={`${inputClass} mt-2 font-mono`}
                />
              </details>

              <div className="pt-4 mt-2 border-t border-slate-100 dark:border-slate-800">
                <EquipmentCategoriesEditor
                  categories={currentEquipmentCategories}
                  canEdit={isSuperAdmin}
                  onChange={(updated) => handleChange('equipmentCategoriesCatalog', JSON.stringify(updated))}
                  onResetDefault={handleResetEquipmentCategories}
                />
              </div>
            </section>

            {/* COLUMN 4B: Facility Booking Terms & Conditions */}
            <section className="p-5 sm:p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-purple-600 dark:text-purple-400">
                    Section 4B &bull; IQAC Exclusive
                  </span>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Facility Booking Terms &amp; Conditions
                  </h2>
                </div>
                <FileText className="w-5 h-5 text-purple-600 dark:text-purple-400" />
              </div>

              {!isSuperAdmin && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>Only Super Admin (IQAC) can modify rules.</span>
                </div>
              )}

              <OrderedRuleList
                title="Booking Form & Gate Pass Rules"
                subtitle="Shown to faculty before submission and printed on confirmation PDFs."
                badgeText={`${currentTermsList.length} Rules Active`}
                items={currentTermsList}
                canEdit={isSuperAdmin}
                inputLabel="Add New Compliance Rule"
                inputPlaceholder="e.g. Outside catering is strictly prohibited without approval..."
                addButtonLabel="Add Rule"
                accentColor="purple"
                onChange={(updated) => handleChange('bookingTermsAndConditions', JSON.stringify(updated))}
                onResetDefault={handleResetTerms}
              />
            </section>

            {/* SECTION 4C: Booking Purpose Dropdown Options (IQAC Exclusive) */}
            <section className="xl:col-span-2 p-5 sm:p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
                    Section 4C &bull; IQAC Exclusive
                  </span>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Purpose of Reservation Dropdown Options
                  </h2>
                </div>
                <FileText className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              </div>

              {!isSuperAdmin && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>Only Super Admin (IQAC) can modify booking purpose dropdown options.</span>
                </div>
              )}

              <OrderedRuleList
                title="Booking Form Purpose Options"
                subtitle="Faculty select one purpose from this dropdown (e.g. Seminar/Workshop, FDP, SDP, Alumni Meet). Click Save Settings after editing."
                badgeText={`${currentPurposesList.length} Purposes Active`}
                items={currentPurposesList}
                canEdit={isSuperAdmin}
                inputLabel="Add New Purpose Option"
                inputPlaceholder="e.g. Hackathon, Placement Drive, Academic Council Meeting..."
                addButtonLabel="Add Purpose"
                accentColor="blue"
                onChange={(updated) => handleChange('bookingPurposesCatalog', JSON.stringify(updated))}
                onResetDefault={handleResetPurposes}
              />
            </section>
          </div>
        )}

        {/* SECTION 5: Email Templates, Live Delivery Diagnostics & Side-by-Side Live Preview */}
        {show('EMAIL') && (
          <section className="p-5 sm:p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-blue-600 dark:text-blue-400">
                  Section 5 &bull; IQAC Exclusive
                </span>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Outbound Email Branding, Templates &amp; Live Preview
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowEmailPreview((p) => !p)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 text-blue-500" />
                  <span>{showEmailPreview ? 'Hide Live Preview' : 'Show Live Preview'}</span>
                </button>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={handleResetEmailSettings}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Default</span>
                  </button>
                )}
              </div>
            </div>

            {emailStatus && (
              <div
                className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                  emailStatus.configured
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                    : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                }`}
              >
                <div className="space-y-1">
                  <div className="font-bold">
                    {emailStatus.configured
                      ? `Live Email Active — ${emailStatus.mode} (${emailStatus.host || `Port ${emailStatus.port}`})`
                      : 'Email Bridge Not Configured — Running in Simulated Console Mode'}
                  </div>
                  <p className="text-[11px] opacity-85">
                    Sender: {emailStatus.sender}
                  </p>
                  {testEmailResult && (
                    <p className={`text-[11px] font-bold ${testEmailResult.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>
                      {testEmailResult.text}
                    </p>
                  )}
                </div>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={handleTestSmtpEmail}
                    disabled={testingEmail}
                    className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700 text-white font-bold text-xs shrink-0 disabled:opacity-50 cursor-pointer"
                  >
                    {testingEmail ? 'Sending Test...' : 'Send Test Email'}
                  </button>
                )}
              </div>
            )}

            <div className={`grid grid-cols-1 ${showEmailPreview ? 'xl:grid-cols-2' : ''} gap-6 items-start`}>
              {/* LEFT COLUMN: Branding + Status Templates + Guidelines + Footer */}
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wide block">
                    Header &amp; Footer Branding
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Header College Title
                      </label>
                      <input
                        type="text"
                        disabled={!isSuperAdmin}
                        value={settings.emailHeaderTitle ?? DEFAULT_EMAIL_SETTINGS.emailHeaderTitle}
                        onChange={(e) => handleChange('emailHeaderTitle', e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Header Office Tagline
                      </label>
                      <input
                        type="text"
                        disabled={!isSuperAdmin}
                        value={settings.emailHeaderSubtitle ?? DEFAULT_EMAIL_SETTINGS.emailHeaderSubtitle}
                        onChange={(e) => handleChange('emailHeaderSubtitle', e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Footer Line 1
                      </label>
                      <input
                        type="text"
                        disabled={!isSuperAdmin}
                        value={settings.emailFooterLine1 ?? DEFAULT_EMAIL_SETTINGS.emailFooterLine1}
                        onChange={(e) => handleChange('emailFooterLine1', e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Footer Line 2
                      </label>
                      <input
                        type="text"
                        disabled={!isSuperAdmin}
                        value={settings.emailFooterLine2 ?? DEFAULT_EMAIL_SETTINGS.emailFooterLine2}
                        onChange={(e) => handleChange('emailFooterLine2', e.target.value)}
                        className={inputClass}
                      />
                    </div>
                  </div>
                </div>

                {/* Status Notification Message Tabs */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wide block">
                    Status Message Templates
                  </span>
                  <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800">
                    {(['APPROVED', 'PENDING', 'REJECTED', 'CANCELLED'] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setActiveEmailTab(tab)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                          activeEmailTab === tab
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {tab}
                      </button>
                    ))}
                  </div>

                  {(() => {
                    const map = {
                      APPROVED: ['emailApprovedHeadline', 'emailApprovedMessage'],
                      PENDING: ['emailPendingHeadline', 'emailPendingMessage'],
                      REJECTED: ['emailRejectedHeadline', 'emailRejectedMessage'],
                      CANCELLED: ['emailCancelledHeadline', 'emailCancelledMessage'],
                    } as const;
                    const [hKey, mKey] = map[activeEmailTab];
                    return (
                      <div className="space-y-3 text-xs">
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            Banner Headline
                          </label>
                          <input
                            type="text"
                            disabled={!isSuperAdmin}
                            value={settings[hKey] ?? (DEFAULT_EMAIL_SETTINGS as any)[hKey]}
                            onChange={(e) => handleChange(hKey, e.target.value)}
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            Message Body (Placeholders: {'{hallName}'}, {'{bookingDate}'}, {'{bookingId}'}, {'{eventName}'})
                          </label>
                          <textarea
                            rows={3}
                            disabled={!isSuperAdmin}
                            value={settings[mKey] ?? (DEFAULT_EMAIL_SETTINGS as any)[mKey]}
                            onChange={(e) => handleChange(mKey, e.target.value)}
                            className={`${inputClass} font-mono`}
                          />
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Coordinator Guidelines using shared OrderedRuleList */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
                  <OrderedRuleList
                    title="Email Coordinator Guidelines"
                    subtitle="Checklist printed inside outbound approval/pending emails."
                    badgeText={`${currentGuidelinesList.length} Guidelines`}
                    items={currentGuidelinesList}
                    canEdit={isSuperAdmin}
                    inputLabel="Add Coordinator Guideline"
                    inputPlaceholder="e.g. Return AV remotes immediately after program..."
                    addButtonLabel="Add"
                    accentColor="blue"
                    onChange={(updated) => handleChange('emailFacultyGuidelines', JSON.stringify(updated))}
                  />
                </div>
              </div>

              {/* RIGHT COLUMN: Live Email Preview */}
              {showEmailPreview && (
                <div className="p-4 sm:p-5 rounded-2xl bg-slate-100 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-700 space-y-3 xl:sticky xl:top-6">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 uppercase tracking-wide">
                      <Eye className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>Live Inbox Preview ({activeEmailTab})</span>
                    </span>
                  </div>

                  <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-md overflow-hidden text-slate-800 dark:text-slate-100">
                    <div className="bg-[#0f2b5c] p-4 text-white text-center">
                      <div className="inline-flex items-center gap-3 text-left">
                        <img
                          src="/images/sairam-seal.png"
                          alt="College Seal"
                          className="w-11 h-11 rounded-full border-2 border-white bg-white object-contain p-0.5 shrink-0"
                        />
                        <div>
                          <h4 className="text-sm font-extrabold text-white leading-tight">
                            {settings.emailHeaderTitle || DEFAULT_EMAIL_SETTINGS.emailHeaderTitle}
                          </h4>
                          <p className="text-[11px] text-blue-200 mt-0.5">
                            {settings.emailHeaderSubtitle || DEFAULT_EMAIL_SETTINGS.emailHeaderSubtitle}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div
                      className={`px-4 py-2 text-center text-white text-xs font-bold uppercase tracking-wider ${
                        activeEmailTab === 'APPROVED'
                          ? 'bg-emerald-600'
                          : activeEmailTab === 'PENDING'
                          ? 'bg-amber-600'
                          : activeEmailTab === 'REJECTED'
                          ? 'bg-rose-600'
                          : 'bg-slate-700'
                      }`}
                    >
                      {activeEmailTab === 'APPROVED' &&
                        (settings.emailApprovedHeadline || DEFAULT_EMAIL_SETTINGS.emailApprovedHeadline)}
                      {activeEmailTab === 'PENDING' &&
                        (settings.emailPendingHeadline || DEFAULT_EMAIL_SETTINGS.emailPendingHeadline)}
                      {activeEmailTab === 'REJECTED' &&
                        (settings.emailRejectedHeadline || DEFAULT_EMAIL_SETTINGS.emailRejectedHeadline)}
                      {activeEmailTab === 'CANCELLED' &&
                        (settings.emailCancelledHeadline || DEFAULT_EMAIL_SETTINGS.emailCancelledHeadline)}
                    </div>

                    <div className="p-4 space-y-3 text-xs">
                      <p className="font-semibold">
                        Dear <strong>Dr. Priya Sharma</strong>,
                      </p>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                        {(() => {
                          const raw =
                            activeEmailTab === 'APPROVED'
                              ? settings.emailApprovedMessage || DEFAULT_EMAIL_SETTINGS.emailApprovedMessage
                              : activeEmailTab === 'PENDING'
                              ? settings.emailPendingMessage || DEFAULT_EMAIL_SETTINGS.emailPendingMessage
                              : activeEmailTab === 'REJECTED'
                              ? settings.emailRejectedMessage || DEFAULT_EMAIL_SETTINGS.emailRejectedMessage
                              : settings.emailCancelledMessage || DEFAULT_EMAIL_SETTINGS.emailCancelledMessage;
                          return raw
                            .replace('{hallName}', 'Leo Muthu Central Seminar Hall')
                            .replace('{bookingDate}', 'Mon, 26 Oct 2026')
                            .replace('{bookingId}', 'SH-OCT26-001')
                            .replace('{eventName}', 'National Robotics Workshop 2026')
                            .replace('{recipientName}', 'Dr. Priya Sharma')
                            .replace('{departmentName}', 'Computer Science & Engineering');
                        })()}
                      </p>
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 space-y-1">
                        <strong className="block text-[11px] uppercase">
                          📋 {settings.emailGuidelinesTitle || DEFAULT_EMAIL_SETTINGS.emailGuidelinesTitle}
                        </strong>
                        <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                          {currentGuidelinesList.map((g, idx) => (
                            <li key={idx}>{g}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="p-3 text-center border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[10px] text-slate-500 dark:text-slate-400">
                      <p className="font-semibold text-slate-700 dark:text-slate-300">
                        {settings.emailFooterLine1 || DEFAULT_EMAIL_SETTINGS.emailFooterLine1}
                      </p>
                      <p>{settings.emailFooterLine2 || DEFAULT_EMAIL_SETTINGS.emailFooterLine2}</p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Bottom Sticky Save Bar for System Settings Sections */}
        {activeSection !== 'ARCHIVE' && activeSection !== 'HALLS' && (
          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs shadow-md shadow-blue-500/20 transition flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Saving Settings...' : 'Save All System Settings'}</span>
            </button>
          </div>
        )}
      </form>

      {/* SECTION 6: Super Admin Data Archival & Google Drive Vault */}
      {show('ARCHIVE') && <DataArchivalManager />}
    </div>
  );
};
