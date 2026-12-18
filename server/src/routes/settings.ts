import { Router, Request, Response } from 'express';
import { prisma } from '../prisma';
import { authenticate, requireRole, AuthRequest } from '../middleware/auth';
import { logActivity } from '../utils/helpers';
import { apiMutationRateLimiter } from '../middleware/rateLimiter';
import { getSmtpDiagnostics, sendTestDiagnosticEmail } from '../utils/emailService';

const router = Router();

export const DEFAULT_BOOKING_TERMS = [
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

export const DEFAULT_BOOKING_PURPOSES = [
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

export const DEFAULT_EMAIL_GUIDELINES = [
  'Entry Pass: Please present the attached PDF Gate Pass at the campus security gate and hall entrance.',
  'Keys & AV Setup: Collect the hall key and verify equipment with the Store & Estate Office before your program starts.',
  'Hall Decorum: Food, colored beverages, and sticking adhesive tapes or nails on walls/furniture are strictly prohibited.',
  'Post-Event Checklist: Ensure all lights, projectors, and air conditioning units are switched off immediately upon conclusion.',
];

export const EMAIL_SETTING_KEYS = [
  'emailHeaderTitle',
  'emailHeaderSubtitle',
  'emailApprovedHeadline',
  'emailApprovedMessage',
  'emailPendingHeadline',
  'emailPendingMessage',
  'emailRejectedHeadline',
  'emailRejectedMessage',
  'emailCancelledHeadline',
  'emailCancelledMessage',
  'emailGuidelinesTitle',
  'emailFacultyGuidelines',
  'emailFooterLine1',
  'emailFooterLine2',
];

export const DEFAULT_HALL_CALENDAR_LABELS: Record<string, string> = {
  SEMINAR: 'Seminar',
  AV: 'Sir MV Hall',
};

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

export const ALLOWED_SETTING_KEYS = new Set([
  'siteName',
  'institutionName',
  'contactEmail',
  'contactPhone',
  'address',
  'academicSession',
  'accreditationText',
  'allowedEmailDomain',
  'minAdvanceNoticeDays',
  'maxAdvanceNoticeDays',
  'requireAdminApproval',
  'requireUserApproval',
  'allowWeekendBookings',
  'allowHolidayBookings',
  'emailNotificationsEnabled',
  'publicUpcomingDisplay',
  'customEquipmentCatalog',
  'iqacNotificationEmail',
  'storeNotificationEmail',
  'bookingTermsAndConditions',
  'bookingPurposesCatalog',
  'hallCalendarLabels',
  'equipmentCategoriesCatalog',
  ...EMAIL_SETTING_KEYS,
]);

// GET /api/settings - retrieve public/configured settings
router.get('/', async (_req: Request, res: Response): Promise<void> => {
  try {
    const list = await prisma.systemSetting.findMany();
    const settingsMap: Record<string, string> = {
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
      publicUpcomingDisplay: 'EVENT_TITLE', // 'EVENT_TITLE' | 'DEPARTMENT_EVENT' | 'RESERVED_SLOT'
      customEquipmentCatalog: '',
      iqacNotificationEmail: 'iqac@sairamce.edu.in',
      storeNotificationEmail: 'store@sairamce.edu.in',
      bookingTermsAndConditions: JSON.stringify(DEFAULT_BOOKING_TERMS),
      bookingPurposesCatalog: JSON.stringify(DEFAULT_BOOKING_PURPOSES),
      hallCalendarLabels: JSON.stringify(DEFAULT_HALL_CALENDAR_LABELS),
      equipmentCategoriesCatalog: JSON.stringify(DEFAULT_EQUIPMENT_CATEGORIES),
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

    for (const item of list) {
      if (ALLOWED_SETTING_KEYS.has(item.key)) {
        settingsMap[item.key] = item.value;
      }
    }

    // Expose configured public Google OAuth Client ID (read-only from server env)
    settingsMap.googleClientId = (process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '').trim();

    res.json(settingsMap);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve settings.' });
  }
});

// PUT /api/settings - update settings (Admin only with strict allowlisting and validation)
router.put('/', authenticate, requireRole('ADMIN', 'SUPER_ADMIN'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const rawUpdates = req.body as Record<string, any>;

    if (!rawUpdates || typeof rawUpdates !== 'object') {
      res.status(400).json({ error: 'Invalid settings payload. Expected an object.' });
      return;
    }

    // Strip read-only computed environment fields returned by GET /api/settings
    const { googleClientId: _ignoredGoogleClientId, ...updates } = rawUpdates;

    // 1. Validate keys against allowlist
    for (const key of Object.keys(updates)) {
      if (!ALLOWED_SETTING_KEYS.has(key)) {
        res.status(400).json({ error: `Invalid setting key '${key}'. Not in allowed configuration keys.` });
        return;
      }
    }

    // 1.1 Super Admin only permission check for institutional security, notification routing & catalogs
    const SUPER_ADMIN_SECURITY_KEYS = [
      'allowedEmailDomain',
      'requireAdminApproval',
      'requireUserApproval',
      'iqacNotificationEmail',
      'storeNotificationEmail',
      'customEquipmentCatalog',
    ];
    if (SUPER_ADMIN_SECURITY_KEYS.some((k) => updates[k] !== undefined) && req.user?.role !== 'SUPER_ADMIN') {
      res.status(403).json({
        error: 'Permission Denied: Only Super Admin (IQAC) is authorized to modify security, domain, or notification policy settings.',
      });
      return;
    }

    const superAdminArrayKeys: Array<{ key: string; label: string }> = [
      { key: 'bookingTermsAndConditions', label: 'Facility Booking Terms & Conditions' },
      { key: 'bookingPurposesCatalog', label: 'Booking Purpose Dropdown Options' },
    ];
    for (const { key, label } of superAdminArrayKeys) {
      if (updates[key] === undefined) continue;
      if (req.user?.role !== 'SUPER_ADMIN') {
        res.status(403).json({
          error: `Permission Denied: Only Super Admin (IQAC) is authorized to modify ${label}.`,
        });
        return;
      }

      try {
        const parsed = typeof updates[key] === 'string'
          ? JSON.parse(updates[key])
          : updates[key];

        if (!Array.isArray(parsed) || parsed.length === 0) {
          res.status(400).json({ error: `${key} must be a non-empty array.` });
          return;
        }

        const cleaned = parsed.map((item: any) => String(item).trim()).filter(Boolean);
        if (cleaned.length === 0) {
          res.status(400).json({ error: `At least one valid entry is required for ${key}.` });
          return;
        }

        updates[key] = JSON.stringify(cleaned);
      } catch {
        res.status(400).json({ error: `Invalid format for ${key}. Must be a valid JSON array of strings.` });
        return;
      }
    }

    // 1.2 Super Admin only permission check for calendar hall badge labels
    if (updates.hallCalendarLabels !== undefined) {
      if (req.user?.role !== 'SUPER_ADMIN') {
        res.status(403).json({
          error: 'Permission Denied: Only Super Admin (IQAC) is authorized to modify Calendar Hall Labels.',
        });
        return;
      }
      try {
        const parsed = typeof updates.hallCalendarLabels === 'string'
          ? JSON.parse(updates.hallCalendarLabels)
          : updates.hallCalendarLabels;

        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          res.status(400).json({ error: 'hallCalendarLabels must be a valid JSON key-value object.' });
          return;
        }

        const sanitized: Record<string, string> = {};
        for (const [key, val] of Object.entries(parsed)) {
          const cleanVal = String(val ?? '').trim().slice(0, 40);
          if (cleanVal) {
            sanitized[String(key).trim()] = cleanVal;
          }
        }
        updates.hallCalendarLabels = JSON.stringify(sanitized);
      } catch {
        res.status(400).json({ error: 'Invalid format for hallCalendarLabels. Must be a valid JSON object.' });
        return;
      }
    }

    // 1.2b Super Admin only validation for structured booking equipment categories
    if (updates.equipmentCategoriesCatalog !== undefined) {
      if (req.user?.role !== 'SUPER_ADMIN') {
        res.status(403).json({
          error: 'Permission Denied: Only Super Admin (IQAC) is authorized to modify Booking Equipment Categories.',
        });
        return;
      }
      try {
        const parsed = typeof updates.equipmentCategoriesCatalog === 'string'
          ? JSON.parse(updates.equipmentCategoriesCatalog)
          : updates.equipmentCategoriesCatalog;

        if (!Array.isArray(parsed)) {
          res.status(400).json({ error: 'equipmentCategoriesCatalog must be a JSON array.' });
          return;
        }

        const sanitizedCategories = parsed
          .map((cat: any) => {
            const title = String(cat?.title ?? '').trim().slice(0, 80);
            const id = String(cat?.id ?? title).trim().slice(0, 80);
            if (!id || !title) return null;
            const rawOpts = Array.isArray(cat?.options) ? cat.options : [];
            const options = rawOpts
              .map((opt: any) => {
                const label = String(opt?.label ?? '').trim().slice(0, 80);
                const optId = String(opt?.id ?? label).trim().slice(0, 80);
                if (!optId || !label) return null;
                return { id: optId, label };
              })
              .filter(Boolean);

            return {
              id,
              title,
              icon: String(cat?.icon ?? '🔧').trim().slice(0, 8) || '🔧',
              color: String(cat?.color ?? 'blue').trim().slice(0, 20) || 'blue',
              ...(cat?.subPrompt ? { subPrompt: String(cat.subPrompt).trim().slice(0, 80) } : {}),
              options,
            };
          })
          .filter(Boolean);

        updates.equipmentCategoriesCatalog = JSON.stringify(sanitizedCategories);
      } catch {
        res.status(400).json({ error: 'Invalid format for equipmentCategoriesCatalog. Must be a valid JSON array.' });
        return;
      }
    }

    // 1.3 Super Admin only permission check for email templates
    const hasEmailUpdate = EMAIL_SETTING_KEYS.some((k) => updates[k] !== undefined);
    if (hasEmailUpdate) {
      if (req.user?.role !== 'SUPER_ADMIN') {
        res.status(403).json({
          error: 'Permission Denied: Only Super Admin (IQAC) is authorized to customize email templates and content.',
        });
        return;
      }

      if (updates.emailFacultyGuidelines !== undefined) {
        try {
          const parsed = typeof updates.emailFacultyGuidelines === 'string'
            ? JSON.parse(updates.emailFacultyGuidelines)
            : updates.emailFacultyGuidelines;
          if (Array.isArray(parsed)) {
            const cleaned = parsed.map((item: any) => String(item).trim()).filter(Boolean);
            updates.emailFacultyGuidelines = JSON.stringify(cleaned);
          }
        } catch {
          // Keep as string
        }
      }
    }

    // 2. Validate boolean settings strictly
    const booleanKeys = [
      'requireAdminApproval',
      'requireUserApproval',
      'allowWeekendBookings',
      'allowHolidayBookings',
      'emailNotificationsEnabled',
    ];
    for (const bKey of booleanKeys) {
      if (updates[bKey] !== undefined) {
        const valStr = String(updates[bKey]).trim().toLowerCase();
        if (valStr !== 'true' && valStr !== 'false') {
          res.status(400).json({ error: `${bKey} must be a boolean ('true' or 'false').` });
          return;
        }
        updates[bKey] = valStr;
      }
    }

    // 2.1 Validate public upcoming display privacy mode
    if (updates.publicUpcomingDisplay !== undefined) {
      const allowedModes = ['EVENT_TITLE', 'DEPARTMENT_EVENT', 'RESERVED_SLOT'];
      if (!allowedModes.includes(String(updates.publicUpcomingDisplay))) {
        res.status(400).json({
          error: `publicUpcomingDisplay must be one of: ${allowedModes.join(', ')}.`,
        });
        return;
      }
    }

    // 2.2 Validate academic session, accreditation, and domain restrictions
    if (updates.academicSession !== undefined) {
      const sessStr = String(updates.academicSession).trim();
      if (sessStr.length > 80) {
        res.status(400).json({ error: 'academicSession must be at most 80 characters.' });
        return;
      }
      updates.academicSession = sessStr;
    }

    if (updates.accreditationText !== undefined) {
      const accStr = String(updates.accreditationText).trim();
      if (accStr.length > 250) {
        res.status(400).json({ error: 'accreditationText must be at most 250 characters.' });
        return;
      }
      updates.accreditationText = accStr;
    }

    if (updates.allowedEmailDomain !== undefined) {
      const domStr = String(updates.allowedEmailDomain).trim().toLowerCase().replace(/^@/, '');
      if (domStr.length > 100) {
        res.status(400).json({ error: 'allowedEmailDomain must be at most 100 characters.' });
        return;
      }
      updates.allowedEmailDomain = domStr;
    }

    // 2.3 Strictly enforce @sairamce.edu.in for institutional notification/contact emails
    const emailDomainToCheck = (updates.allowedEmailDomain || 'sairamce.edu.in').trim().toLowerCase().replace(/^@/, '') || 'sairamce.edu.in';
    for (const emailKey of ['contactEmail', 'iqacNotificationEmail', 'storeNotificationEmail'] as const) {
      if (updates[emailKey] !== undefined && String(updates[emailKey]).trim()) {
        const cleanVal = String(updates[emailKey]).trim().toLowerCase();
        if (!cleanVal.endsWith(`@${emailDomainToCheck}`)) {
          res.status(400).json({
            error: `${emailKey} must be an official @${emailDomainToCheck} email address. Personal emails like @gmail.com are not allowed.`,
          });
          return;
        }
        updates[emailKey] = cleanVal;
      }
    }

    // 3. Validate notice day numerical ranges strictly (reject non-digits like '2abc')
    if (updates.minAdvanceNoticeDays !== undefined) {
      const minStr = String(updates.minAdvanceNoticeDays).trim();
      if (!/^\d+$/.test(minStr)) {
        res.status(400).json({ error: 'minAdvanceNoticeDays must be a non-negative integer between 0 and 365.' });
        return;
      }
      const minDays = parseInt(minStr, 10);
      if (minDays < 0 || minDays > 365) {
        res.status(400).json({ error: 'minAdvanceNoticeDays must be an integer between 0 and 365.' });
        return;
      }
      updates.minAdvanceNoticeDays = String(minDays);
    }

    if (updates.maxAdvanceNoticeDays !== undefined) {
      const maxStr = String(updates.maxAdvanceNoticeDays).trim();
      if (!/^\d+$/.test(maxStr)) {
        res.status(400).json({ error: 'maxAdvanceNoticeDays must be a positive integer between 1 and 730.' });
        return;
      }
      const maxDays = parseInt(maxStr, 10);
      if (maxDays < 1 || maxDays > 730) {
        res.status(400).json({ error: 'maxAdvanceNoticeDays must be an integer between 1 and 730.' });
        return;
      }
      updates.maxAdvanceNoticeDays = String(maxDays);
    }

    // 4. Validate relative relation (min <= max)
    if (updates.minAdvanceNoticeDays !== undefined || updates.maxAdvanceNoticeDays !== undefined) {
      const currentList = await prisma.systemSetting.findMany();
      const currentMap: Record<string, string> = { minAdvanceNoticeDays: '1', maxAdvanceNoticeDays: '90' };
      for (const item of currentList) currentMap[item.key] = item.value;

      const effectiveMin = parseInt(String(updates.minAdvanceNoticeDays ?? currentMap.minAdvanceNoticeDays), 10);
      const effectiveMax = parseInt(String(updates.maxAdvanceNoticeDays ?? currentMap.maxAdvanceNoticeDays), 10);

      if (effectiveMin > effectiveMax) {
        res.status(400).json({
          error: `minAdvanceNoticeDays (${effectiveMin}) cannot be greater than maxAdvanceNoticeDays (${effectiveMax}).`,
        });
        return;
      }
    }

    // 4. Upsert validated settings
    for (const [key, value] of Object.entries(updates)) {
      await prisma.systemSetting.upsert({
        where: { key },
        update: { value: String(value) },
        create: { key, value: String(value) },
      });
    }

    await logActivity(req.user!.id, 'UPDATE_SETTINGS', 'SYSTEM_SETTING', null, 'Updated system settings');

    res.json({ message: 'Settings updated successfully.' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to save settings.' });
  }
});

// GET /api/settings/email-status - Check SMTP live delivery readiness (COO, Admin / Super Admin)
router.get('/email-status', authenticate, requireRole('COO', 'ADMIN', 'SUPER_ADMIN'), (_req: AuthRequest, res: Response): void => {
  res.json(getSmtpDiagnostics());
});

// POST /api/settings/test-email - Dispatch SMTP verification test email (Super Admin only)
router.post('/test-email', authenticate, requireRole('SUPER_ADMIN'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const requestedTo = typeof req.body?.to === 'string' && req.body.to.trim() ? req.body.to.trim().toLowerCase() : req.user!.email;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requestedTo) || !requestedTo.endsWith('@sairamce.edu.in')) {
      res.status(400).json({ error: 'Test email recipient must be an official @sairamce.edu.in email address.' });
      return;
    }

    const result = await sendTestDiagnosticEmail(requestedTo);
    await logActivity(req.user!.id, 'TEST_EMAIL_DELIVERY', 'SYSTEM_SETTING', null, `SMTP test to ${requestedTo}: ${result.mode} (sent=${result.sent})`);
    res.status(result.sent ? 200 : 400).json(result);
  } catch (error: any) {
    res.status(500).json({
      sent: false,
      mode: 'SMTP',
      error: error?.message || 'SMTP test dispatch failed. Verify SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS.',
    });
  }
});

export default router;
