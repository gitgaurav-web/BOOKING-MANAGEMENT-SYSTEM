import React, { createContext, useContext, useState, useEffect } from 'react';
import { apiRequest } from '../services/api';

export interface SystemSettings {
  siteName: string;
  institutionName: string;
  contactEmail: string;
  contactPhone: string;
  address: string;
  academicSession: string;
  accreditationText: string;
  allowedEmailDomain: string;
  minAdvanceNoticeDays: string;
  maxAdvanceNoticeDays: string;
  requireAdminApproval: string;
  requireUserApproval: string;
  allowWeekendBookings: string;
  allowHolidayBookings: string;
  emailNotificationsEnabled: string;
  publicUpcomingDisplay: string;
  customEquipmentCatalog?: string;
  iqacNotificationEmail?: string;
  storeNotificationEmail?: string;
  bookingTermsAndConditions?: string;
  bookingPurposesCatalog?: string;
  hallCalendarLabels?: string;
  equipmentCategoriesCatalog?: string;
  googleClientId?: string;
  // Super Admin Email Customization
  emailHeaderTitle?: string;
  emailHeaderSubtitle?: string;
  emailApprovedHeadline?: string;
  emailApprovedMessage?: string;
  emailPendingHeadline?: string;
  emailPendingMessage?: string;
  emailRejectedHeadline?: string;
  emailRejectedMessage?: string;
  emailCancelledHeadline?: string;
  emailCancelledMessage?: string;
  emailGuidelinesTitle?: string;
  emailFacultyGuidelines?: string;
  emailFooterLine1?: string;
  emailFooterLine2?: string;
}

export const DEFAULT_BOOKING_TERMS: string[] = [
  'Sticking posters or notices on walls is strictly prohibited.',
  'Use of double-sided tape, glue, nails, or any adhesive on walls is not allowed.',
  'Any damage to walls, furniture, equipment, or other facilities must be repaired at the cost of the hosting department.',
  'Furniture must be handled carefully and returned to its original arrangement after use.',
  'All audio-visual equipment must be handled carefully. Unauthorised operation is not permitted.',
  'Food and beverages are not permitted inside.',
  'Any decorations or banners must be approved in advance.',
  'Lights, AC, projectors, and other equipment must be switched off after use.',
  'The hall must be vacated on time and left in proper condition.',
  'Any damage or technical issues must be reported to the concerned authority immediately.',
  'The hosting department is responsible for ensuring that all participants follow these rules.',
];

export const DEFAULT_BOOKING_PURPOSES: string[] = [
  'Faculty meeting',
  'Staff meeting',
  'Alumni Meet',
  'Student Induction Program',
  'Orientation',
  'Seminar/Workshop',
  'Conference',
  'Guest Lecture',
  'Handson Training',
  'SDP',
  'FDP',
  'Club activity',
  'Other',
];

export const DEFAULT_EMAIL_GUIDELINES: string[] = [
  'Entry Pass: Please present the attached PDF Gate Pass at the campus security gate and hall entrance.',
  'Keys & AV Setup: Collect the hall key and verify equipment with the Store & Estate Office before your program starts.',
  'Hall Decorum: Food, colored beverages, and sticking adhesive tapes or nails on walls/furniture are strictly prohibited.',
  'Post-Event Checklist: Ensure all lights, projectors, and air conditioning units are switched off immediately upon conclusion.',
];

export interface EquipmentSubOptionConfig {
  id: string;
  label: string;
}

export interface EquipmentCategoryConfig {
  id: string;
  title: string;
  icon: string;
  color: string;
  subPrompt?: string;
  options: EquipmentSubOptionConfig[];
}

export const DEFAULT_EQUIPMENT_CATEGORIES: EquipmentCategoryConfig[] = [
  {
    id: 'Microphone',
    title: 'Microphone Setup',
    icon: '🎙️',
    color: 'blue',
    subPrompt: 'Choose Mic Types:',
    options: [
      { id: 'Handheld Cordless Mic', label: 'Handmic (Cordless)' },
      { id: 'Collar / Lapel Mic', label: 'Collar / Handsfree' },
      { id: 'Podium Gooseneck Mic', label: 'Podium Mic' },
    ],
  },
  {
    id: 'Audio System',
    title: 'Audio & Coverage System',
    icon: '🔊',
    color: 'indigo',
    subPrompt: 'Select Audio/Video Options:',
    options: [
      { id: 'Still Photography', label: '📸 Photo Coverage' },
      { id: 'HD Video Recording', label: '🎥 Video Recording' },
      { id: 'Live Video Telecast', label: '📡 Live Telecast (YouTube/Zoom)' },
      { id: 'Stage Return Monitors', label: '🔊 Extra Stage Speakers' },
    ],
  },
  {
    id: 'Projector',
    title: 'Projector & Presentation',
    icon: '📽️',
    color: 'emerald',
    subPrompt: 'Presentation Tools:',
    options: [
      { id: 'Stage HDMI Interface', label: 'HDMI Cable Interface' },
      { id: 'Wireless Presentation Clicker', label: 'Wireless Clicker' },
      { id: 'Dual Screen Display', label: 'Dual Screens' },
    ],
  },
  {
    id: 'AC',
    title: 'Air Conditioning (Full Hall HVAC)',
    icon: '❄️',
    color: 'sky',
    options: [],
  },
  {
    id: 'Internet',
    title: 'High-Speed Wi-Fi / Stage LAN Port',
    icon: '🌐',
    color: 'cyan',
    options: [],
  },
  {
    id: 'Stage Lighting',
    title: 'Stage Lighting & Podiums',
    icon: '💡',
    color: 'amber',
    subPrompt: 'Stage Requirements:',
    options: [
      { id: 'Stage Focus Lights', label: 'Spot Focus Lights' },
      { id: 'Dignitary Stage Chairs', label: 'VIP Chairs on Stage' },
      { id: 'Podium Stand & Banner Frame', label: 'Podium Banner Frame' },
    ],
  },
];

export const parseEquipmentCategories = (raw?: string): EquipmentCategoryConfig[] => {
  if (!raw) return DEFAULT_EQUIPMENT_CATEGORIES;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const valid = parsed
        .map((c: any) => {
          const title = String(c?.title ?? '').trim();
          const id = String(c?.id ?? title).trim();
          if (!id || !title) return null;
          const options = Array.isArray(c?.options)
            ? c.options
                .map((o: any) => {
                  const label = String(o?.label ?? '').trim();
                  const optId = String(o?.id ?? label).trim();
                  return optId && label ? { id: optId, label } : null;
                })
                .filter(Boolean) as EquipmentSubOptionConfig[]
            : [];
          return {
            id,
            title,
            icon: String(c?.icon ?? '🔧').trim() || '🔧',
            color: String(c?.color ?? 'blue').trim() || 'blue',
            ...(c?.subPrompt ? { subPrompt: String(c.subPrompt).trim() } : {}),
            options,
          };
        })
        .filter(Boolean) as EquipmentCategoryConfig[];
      if (valid.length > 0) return valid;
    }
  } catch {
    // Fallback to defaults on malformed JSON
  }
  return DEFAULT_EQUIPMENT_CATEGORIES;
};

export const DEFAULT_HALL_CALENDAR_LABELS: Record<string, string> = {
  SEMINAR: 'Seminar',
  AV: 'Sir MV Hall',
};

export const parseHallCalendarLabels = (raw?: string): Record<string, string> => {
  const merged: Record<string, string> = { ...DEFAULT_HALL_CALENDAR_LABELS };
  if (!raw) return merged;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [key, value] of Object.entries(parsed)) {
        const cleanVal = String(value ?? '').trim();
        if (cleanVal) {
          merged[key] = cleanVal;
        }
      }
    }
  } catch {
    // Keep defaults on malformed JSON
  }
  return merged;
};

export const getHallCalendarLabel = (
  hall: { id?: string; code?: string; name: string },
  rawLabelsJson?: string
): string => {
  const labels = parseHallCalendarLabels(rawLabelsJson);
  if (hall.id && labels[hall.id]) return labels[hall.id];
  if (hall.code && labels[hall.code]) return labels[hall.code];

  const lower = (hall.name || '').toLowerCase();
  if (lower.includes('seminar')) return labels.SEMINAR || 'Seminar';
  if (lower.includes('av') || lower.includes('visvesvaraya') || lower.includes('mv') || lower.includes('sir')) {
    return labels.AV || 'Sir MV Hall';
  }
  return hall.name.split(' ')[0] || hall.name;
};

export const buildUpdatedHallCalendarLabels = (
  hall: { id: string; code?: string; name: string },
  nextLabel: string,
  currentLabelsJson?: string
): string => {
  const existing = parseHallCalendarLabels(currentLabelsJson);
  const trimmed = nextLabel.trim() || getHallCalendarLabel(hall, currentLabelsJson);
  const next: Record<string, string> = {
    ...existing,
    [hall.id]: trimmed,
  };
  if (hall.code) next[hall.code] = trimmed;

  const lower = (hall.name || '').toLowerCase();
  if (lower.includes('seminar')) next.SEMINAR = trimmed;
  if (lower.includes('av') || lower.includes('visvesvaraya') || lower.includes('mv') || lower.includes('sir')) {
    next.AV = trimmed;
  }
  return JSON.stringify(next);
};

export const DEFAULT_EMAIL_SETTINGS = {
  emailHeaderTitle: 'SRI SAIRAM COLLEGE OF ENGINEERING',
  emailHeaderSubtitle: 'Central Facilities Office • Official Campus Reservation Service',
  emailApprovedHeadline: 'Your Facility Reservation is Confirmed!',
  emailApprovedMessage: 'Great news! Your booking request for {hallName} has been approved by the administration. Your official Event Gate Pass & Entry Ticket is attached to this email as a PDF.',
  emailPendingHeadline: 'Booking Request Received & Under Review',
  emailPendingMessage: 'Thank you for submitting your booking request. Your reservation for {hallName} has been received and is currently under review by the Central Facilities Office. You will receive a confirmation once it is approved.',
  emailRejectedHeadline: 'Booking Request Could Not Be Approved',
  emailRejectedMessage: 'We regret to inform you that your reservation request for {hallName} on {bookingDate} could not be approved at this time.',
  emailCancelledHeadline: 'Facility Reservation Cancelled',
  emailCancelledMessage: 'This is to inform you that your reservation for {hallName} on {bookingDate} has been cancelled. The facility has been released and is open for other campus events.',
  emailGuidelinesTitle: 'Important Guidelines for Faculty Coordinator:',
  emailFacultyGuidelines: JSON.stringify(DEFAULT_EMAIL_GUIDELINES),
  emailFooterLine1: 'Central Facilities Office • Sri Sairam College of Engineering',
  emailFooterLine2: 'Sai Leo Nagar, Guddanahalli Village, Anekal, Bengaluru, Karnataka • Helpdesk: facilities@sairamce.edu.in',
};

function parseStringList(raw: string | undefined, fallback: string[]): string[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const cleaned = parsed.map((item) => String(item).trim()).filter(Boolean);
      if (cleaned.length > 0) return cleaned;
    }
  } catch {
    const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length > 0) return lines;
  }
  return fallback;
}

export const parseBookingTerms = (termsString?: string): string[] =>
  parseStringList(termsString, DEFAULT_BOOKING_TERMS);

export const parseBookingPurposes = (purposesString?: string): string[] =>
  parseStringList(purposesString, DEFAULT_BOOKING_PURPOSES);

export const parseEmailGuidelines = (raw?: string): string[] =>
  parseStringList(raw, DEFAULT_EMAIL_GUIDELINES);

const defaultSettings: SystemSettings = {
  siteName: 'Sri Sairam College Facility Booking Portal',
  institutionName: 'Sri Sairam College of Engineering',
  contactEmail: 'info@sairamce.edu.in',
  contactPhone: '080-27830221',
  address: 'Sai Leo Nagar, Guddanahalli Village, Samandur Post, Anekal, Bengaluru, Karnataka - 562106',
  academicSession: 'Academic Session 2026-27',
  accreditationText: 'Approved by AICTE · Affiliated to VTU Belagavi · NAAC Accredited',
  allowedEmailDomain: '',
  minAdvanceNoticeDays: '0',
  maxAdvanceNoticeDays: '90',
  requireAdminApproval: 'true',
  requireUserApproval: 'true',
  allowWeekendBookings: 'true',
  allowHolidayBookings: 'false',
  emailNotificationsEnabled: 'true',
  publicUpcomingDisplay: 'EVENT_TITLE',
  customEquipmentCatalog: '',
  iqacNotificationEmail: 'iqac@sairamce.edu.in',
  storeNotificationEmail: 'store@sairamce.edu.in',
  bookingTermsAndConditions: JSON.stringify(DEFAULT_BOOKING_TERMS),
  hallCalendarLabels: JSON.stringify(DEFAULT_HALL_CALENDAR_LABELS),
  equipmentCategoriesCatalog: JSON.stringify(DEFAULT_EQUIPMENT_CATEGORIES),
  ...DEFAULT_EMAIL_SETTINGS,
};

interface SettingsContextType {
  settings: SystemSettings;
  loading: boolean;
  refreshSettings: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [settings, setSettings] = useState<SystemSettings>(defaultSettings);
  const [loading, setLoading] = useState<boolean>(true);

  const fetchSettings = async () => {
    try {
      const data = await apiRequest<Record<string, string>>('/settings');
      if (data && typeof data === 'object') {
        setSettings((prev) => ({
          ...prev,
          ...data,
        }));
      }
    } catch {
      // Use fallback defaults
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, []);

  return (
    <SettingsContext.Provider value={{ settings, loading, refreshSettings: fetchSettings }}>
      {children}
    </SettingsContext.Provider>
  );
};

export const useSettings = () => {
  const context = useContext(SettingsContext);
  if (!context) {
    throw new Error('useSettings must be used within a SettingsProvider');
  }
  return context;
};
