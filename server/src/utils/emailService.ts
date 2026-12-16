import nodemailer, { Transporter } from 'nodemailer';
import path from 'path';
import fs from 'fs';
import { prisma } from '../prisma';
import { generateBookingPdfBuffer, BookingPdfData } from './pdfGenerator';

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST;
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (host && user && pass) {
    transporter = nodemailer.createTransport({
      host,
      port,
      secure: process.env.SMTP_SECURE === 'true' || port === 465,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      auth: {
        user,
        pass,
      },
    });
    return transporter;
  }

  return null;
}

export function getSealImagePath(): string | null {
  const possiblePaths = [
    path.resolve(__dirname, '../../assets/seal.png'),
    path.resolve(process.cwd(), 'assets/seal.png'),
    path.resolve(process.cwd(), 'server/assets/seal.png'),
    path.resolve(__dirname, '../../../client/public/images/sairam-seal.png'),
    path.resolve(process.cwd(), 'client/public/images/sairam-seal.png'),
  ];
  for (const p of possiblePaths) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export interface EmailConfig {
  headerTitle: string;
  headerSubtitle: string;
  approvedHeadline: string;
  approvedMessage: string;
  pendingHeadline: string;
  pendingMessage: string;
  rejectedHeadline: string;
  rejectedMessage: string;
  cancelledHeadline: string;
  cancelledMessage: string;
  guidelinesTitle: string;
  facultyGuidelines: string[];
  footerLine1: string;
  footerLine2: string;
}

export const DEFAULT_EMAIL_CONFIG: EmailConfig = {
  headerTitle: 'SRI SAIRAM COLLEGE OF ENGINEERING',
  headerSubtitle: 'Central Facilities Office • Official Campus Reservation Service',
  approvedHeadline: 'Your Facility Reservation is Confirmed!',
  approvedMessage: 'Great news! Your booking request for {hallName} has been approved by the administration. Your official Event Gate Pass & Entry Ticket is attached to this email as a PDF.',
  pendingHeadline: 'Booking Request Received & Under Review',
  pendingMessage: 'Thank you for submitting your booking request. Your reservation for {hallName} has been received and is currently under review by the Central Facilities Office. You will receive a confirmation once it is approved.',
  rejectedHeadline: 'Booking Request Could Not Be Approved',
  rejectedMessage: 'We regret to inform you that your reservation request for {hallName} on {bookingDate} could not be approved at this time.',
  cancelledHeadline: 'Facility Reservation Cancelled',
  cancelledMessage: 'This is to inform you that your reservation for {hallName} on {bookingDate} has been cancelled. The facility has been released and is open for other campus events.',
  guidelinesTitle: 'Important Guidelines for Faculty Coordinator:',
  facultyGuidelines: [
    'Entry Pass: Please present the attached PDF Gate Pass at the campus security gate and hall entrance.',
    'Keys & AV Setup: Collect the hall key and verify equipment with the Store & Estate Office before your program starts.',
    'Hall Decorum: Food, colored beverages, and sticking adhesive tapes or nails on walls/furniture are strictly prohibited.',
    'Post-Event Checklist: Ensure all lights, projectors, and air conditioning units are switched off immediately upon conclusion.',
  ],
  footerLine1: 'Central Facilities Office • Sri Sairam College of Engineering',
  footerLine2: 'Sai Leo Nagar, Guddanahalli Village, Anekal, Bengaluru, Karnataka • Helpdesk: facilities@sairamce.edu.in',
};

export async function getEmailConfig(): Promise<EmailConfig> {
  try {
    const list = await prisma.systemSetting.findMany();
    const map: Record<string, string> = {};
    for (const item of list) {
      map[item.key] = item.value;
    }

    let guidelines = DEFAULT_EMAIL_CONFIG.facultyGuidelines;
    if (map.emailFacultyGuidelines) {
      try {
        const parsed = JSON.parse(map.emailFacultyGuidelines);
        if (Array.isArray(parsed) && parsed.length > 0) {
          guidelines = parsed.map((item: any) => String(item).trim()).filter(Boolean);
        }
      } catch {
        const lines = map.emailFacultyGuidelines.split('\n').map((l) => l.trim()).filter(Boolean);
        if (lines.length > 0) guidelines = lines;
      }
    }

    return {
      headerTitle: map.emailHeaderTitle || DEFAULT_EMAIL_CONFIG.headerTitle,
      headerSubtitle: map.emailHeaderSubtitle || DEFAULT_EMAIL_CONFIG.headerSubtitle,
      approvedHeadline: map.emailApprovedHeadline || DEFAULT_EMAIL_CONFIG.approvedHeadline,
      approvedMessage: map.emailApprovedMessage || DEFAULT_EMAIL_CONFIG.approvedMessage,
      pendingHeadline: map.emailPendingHeadline || DEFAULT_EMAIL_CONFIG.pendingHeadline,
      pendingMessage: map.emailPendingMessage || DEFAULT_EMAIL_CONFIG.pendingMessage,
      rejectedHeadline: map.emailRejectedHeadline || DEFAULT_EMAIL_CONFIG.rejectedHeadline,
      rejectedMessage: map.emailRejectedMessage || DEFAULT_EMAIL_CONFIG.rejectedMessage,
      cancelledHeadline: map.emailCancelledHeadline || DEFAULT_EMAIL_CONFIG.cancelledHeadline,
      cancelledMessage: map.emailCancelledMessage || DEFAULT_EMAIL_CONFIG.cancelledMessage,
      guidelinesTitle: map.emailGuidelinesTitle || DEFAULT_EMAIL_CONFIG.guidelinesTitle,
      facultyGuidelines: guidelines,
      footerLine1: map.emailFooterLine1 || DEFAULT_EMAIL_CONFIG.footerLine1,
      footerLine2: map.emailFooterLine2 || DEFAULT_EMAIL_CONFIG.footerLine2,
    };
  } catch {
    return DEFAULT_EMAIL_CONFIG;
  }
}

export function interpolateTemplate(template: string, vars: Record<string, string>): string {
  if (!template) return '';
  return template.replace(/\{(\w+)\}/g, (match, key) => {
    return vars[key] !== undefined ? vars[key] : match;
  });
}

async function isEmailNotificationsEnabled(): Promise<boolean> {
  try {
    const setting = await prisma.systemSetting.findUnique({
      where: { key: 'emailNotificationsEnabled' },
    });
    if (!setting) return true;
    return setting.value === 'true';
  } catch {
    return true;
  }
}

async function getDesignatedNotificationEmails(): Promise<{ iqacEmail: string; storeEmail: string }> {
  try {
    const [iqacSetting, storeSetting] = await Promise.all([
      prisma.systemSetting.findUnique({ where: { key: 'iqacNotificationEmail' } }),
      prisma.systemSetting.findUnique({ where: { key: 'storeNotificationEmail' } }),
    ]);

    return {
      iqacEmail: iqacSetting?.value?.trim() || 'iqac@sairamce.edu.in',
      storeEmail: storeSetting?.value?.trim() || 'store@sairamce.edu.in',
    };
  } catch {
    return {
      iqacEmail: 'iqac@sairamce.edu.in',
      storeEmail: 'store@sairamce.edu.in',
    };
  }
}

export interface BookingEmailPayload {
  to: string;
  recipientName: string;
  bookingId: string;
  eventName: string;
  hallName: string;
  hallLocation?: string;
  departmentName?: string;
  bookingDate: string;
  endDate?: string | null;
  timeSlot: string;
  startTime?: string;
  endTime?: string;
  bookingType?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  rejectionReason?: string;
  coordinatorName?: string;
  contactNumber?: string;
  email?: string;
  participantCount?: number;
  guestCount?: number;
  mementoCount?: number;
  purpose?: string;
  description?: string;
  specialRequirements?: string | string[];
  adminNotes?: string;
  pdfBuffer?: Buffer;
  facultyEmail?: string;
}

export function escapeHtml(str: string | undefined | null): string {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendBookingNotificationEmail(payload: BookingEmailPayload): Promise<boolean> {
  const enabled = await isEmailNotificationsEnabled();
  if (!enabled) {
    return false;
  }

  const {
    to,
    recipientName,
    bookingId,
    eventName,
    hallName,
    hallLocation,
    departmentName,
    bookingDate,
    endDate,
    timeSlot,
    startTime = '09:00',
    endTime = '17:00',
    bookingType = 'FULL_DAY',
    status,
    rejectionReason,
    coordinatorName,
    contactNumber = '',
    email = '',
    participantCount = 0,
    guestCount = 0,
    mementoCount = 0,
    purpose = '',
    description = '',
    specialRequirements = [],
    adminNotes,
    facultyEmail,
  } = payload;

  const { iqacEmail, storeEmail } = await getDesignatedNotificationEmails();

  // Generate official PDF Gate Pass Buffer
  let pdfBuffer: Buffer | null = payload.pdfBuffer || null;
  if (!pdfBuffer) {
    try {
      const pdfData: BookingPdfData = {
        bookingId,
        eventName,
        hallName,
        hallLocation,
        departmentName,
        bookingDate,
        endDate,
        startTime,
        endTime,
        bookingType,
        status,
        coordinatorName: coordinatorName || recipientName,
        contactNumber,
        email: email || to,
        participantCount,
        guestCount,
        mementoCount,
        purpose,
        description,
        specialRequirements,
        adminNotes,
        rejectionReason,
      };
      pdfBuffer = await generateBookingPdfBuffer(pdfData);
    } catch (err) {
      console.error(`[EmailService] Failed to generate PDF pass for ${bookingId}:`, err);
    }
  }

  // Determine recipients list
  // 1. Applicant / Coordinator email is always included
  const recipientList: { email: string; roleTag: string }[] = [];

  if (to && to.trim()) {
    recipientList.push({ email: to.trim(), roleTag: 'APPLICANT_COORDINATOR' });
  }

  // 1b. Registered Faculty user email (who submitted the request) is always included
  if (
    facultyEmail &&
    facultyEmail.trim() &&
    !recipientList.some((r) => r.email.toLowerCase() === facultyEmail.trim().toLowerCase())
  ) {
    recipientList.push({ email: facultyEmail.trim(), roleTag: 'FACULTY_USER' });
  }

  // 2. IQAC always receives notification for all requests (Pending, Approved, Rejected, Cancelled)
  if (iqacEmail && !recipientList.some((r) => r.email.toLowerCase() === iqacEmail.toLowerCase())) {
    recipientList.push({ email: iqacEmail, roleTag: 'IQAC_CELL' });
  }

  // 3. Store team receives approval setup requisition & cancellation alerts
  if (
    (status === 'APPROVED' || status === 'CANCELLED') &&
    storeEmail &&
    !recipientList.some((r) => r.email.toLowerCase() === storeEmail.toLowerCase())
  ) {
    recipientList.push({ email: storeEmail, roleTag: 'STORE_LOGISTICS' });
  }

  const fromAddress = process.env.SMTP_FROM || 'Seminar & AV Hall System <facilities@sairamce.edu.in>';
  const emailConfig = await getEmailConfig();

  const safeRecipient = escapeHtml(recipientName);
  const safeBookingId = escapeHtml(bookingId);
  const safeEventName = escapeHtml(eventName);
  const safeHallName = escapeHtml(hallName);
  const safeLocation = escapeHtml(hallLocation || 'Campus Main Block');
  const safeDate = escapeHtml(bookingDate + (endDate && endDate !== bookingDate ? ` to ${endDate}` : ''));
  const safeTimeSlot = escapeHtml(timeSlot);
  const safeStatus = escapeHtml(status);
  const safeReason = escapeHtml(rejectionReason);
  const safeAdminNotes = escapeHtml(adminNotes);
  const safeDescription = escapeHtml(description);
  const safePurpose = escapeHtml(purpose);
  const safeCoordinator = escapeHtml(coordinatorName || recipientName);
  const safeContact = escapeHtml(contactNumber);
  const safeDept = escapeHtml(departmentName || 'Academic Unit');

  const templateVars: Record<string, string> = {
    bookingId: safeBookingId,
    hallName: safeHallName,
    eventName: safeEventName,
    bookingDate: safeDate,
    recipientName: safeRecipient,
    departmentName: safeDept,
    status: safeStatus,
    coordinatorName: safeCoordinator,
  };

  let subject = `Booking Update: ${hallName} [${bookingId}]`;
  let headline = `Your Facility Booking Request`;
  let leadParagraph = `Please find the latest update regarding your facility reservation below.`;
  let statusColor = '#2563EB';

  if (status === 'APPROVED') {
    subject = `Booking Confirmed: ${hallName} on ${bookingDate} [${bookingId}]`;
    headline = interpolateTemplate(emailConfig.approvedHeadline, templateVars);
    leadParagraph = interpolateTemplate(emailConfig.approvedMessage, templateVars);
    statusColor = '#059669';
  } else if (status === 'PENDING') {
    subject = `Booking Request Received: ${hallName} on ${bookingDate} [${bookingId}]`;
    headline = interpolateTemplate(emailConfig.pendingHeadline, templateVars);
    leadParagraph = interpolateTemplate(emailConfig.pendingMessage, templateVars);
    statusColor = '#D97706';
  } else if (status === 'REJECTED') {
    subject = `Booking Request Update: ${hallName} [${bookingId}]`;
    headline = interpolateTemplate(emailConfig.rejectedHeadline, templateVars);
    leadParagraph = interpolateTemplate(emailConfig.rejectedMessage, templateVars);
    statusColor = '#DC2626';
  } else if (status === 'CANCELLED') {
    subject = `Booking Cancelled: ${hallName} on ${bookingDate} [${bookingId}]`;
    headline = interpolateTemplate(emailConfig.cancelledHeadline, templateVars);
    leadParagraph = interpolateTemplate(emailConfig.cancelledMessage, templateVars);
    statusColor = '#475569';
  }

  // Parse equipment list
  let reqItems: string[] = [];
  if (Array.isArray(specialRequirements)) {
    reqItems = specialRequirements;
  } else if (typeof specialRequirements === 'string') {
    try {
      const parsed = JSON.parse(specialRequirements);
      if (Array.isArray(parsed)) reqItems = parsed;
      else reqItems = [specialRequirements];
    } catch {
      reqItems = specialRequirements ? [specialRequirements] : [];
    }
  }

  const sealPath = getSealImagePath();

  const innerBodyHtml = `
      <div style="padding: 28px 24px;">
        <p style="font-size: 15px; color: #0f172a; margin: 0 0 12px;">Dear <strong>${safeRecipient}</strong>,</p>
        <p style="font-size: 14px; color: #334155; margin: 0 0 22px; line-height: 1.6;">${leadParagraph}</p>

        <!-- Main Details Table -->
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 13px;">
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; width: 160px; font-weight: 500;">Booking Reference:</td>
            <td style="padding: 10px 0; font-weight: 700; color: #1d4ed8; font-family: monospace; font-size: 15px;">${safeBookingId}</td>
          </tr>
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; font-weight: 500;">Event Name:</td>
            <td style="padding: 10px 0; font-weight: 700; color: #0f172a; font-size: 14px;">${safeEventName}</td>
          </tr>
          ${safePurpose ? `
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; font-weight: 500;">Purpose / Objective:</td>
            <td style="padding: 10px 0; color: #334155;">${safePurpose}</td>
          </tr>
          ` : ''}
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; font-weight: 500;">Reserved Facility:</td>
            <td style="padding: 10px 0; font-weight: 600; color: #0f172a;">${safeHallName} <span style="font-size: 12px; color: #64748b; font-weight: 400;">(${safeLocation})</span></td>
          </tr>
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; font-weight: 500;">Date & Schedule:</td>
            <td style="padding: 10px 0; font-weight: 600; color: #0f172a;">${safeDate} &bull; ${safeTimeSlot}</td>
          </tr>
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; font-weight: 500;">Host Department:</td>
            <td style="padding: 10px 0; font-weight: 600; color: #0f172a;">${safeDept}</td>
          </tr>
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; font-weight: 500;">Coordinator In-charge:</td>
            <td style="padding: 10px 0; font-weight: 600; color: #0f172a;">${safeCoordinator} ${safeContact ? `<span style="color: #64748b; font-weight: 400;">(&bull; Phone: ${safeContact})</span>` : ''}</td>
          </tr>
          ${safeDescription ? `
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; color: #64748b; font-weight: 500; vertical-align: top;">Event Description:</td>
            <td style="padding: 10px 0; color: #334155; line-height: 1.5;">${safeDescription}</td>
          </tr>
          ` : ''}
          <tr>
            <td style="padding: 10px 0; color: #64748b; font-weight: 500;">Status:</td>
            <td style="padding: 10px 0; font-weight: 800; color: ${statusColor}; font-size: 14px;">${safeStatus}</td>
          </tr>
        </table>

        <!-- Logistics & Store Requisition Summary -->
        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px; margin-bottom: 22px;">
          <h3 style="margin: 0 0 10px; font-size: 12px; font-weight: 700; color: #0f2b5c; text-transform: uppercase; letter-spacing: 0.5px;">
            📦 Event Scale &amp; Store Requisition Summary
          </h3>
          <table style="width: 100%; font-size: 12px; border-collapse: collapse;">
            <tr>
              <td style="padding: 5px 0; color: #64748b; width: 45%;">Expected Attendees:</td>
              <td style="padding: 5px 0; font-weight: 700; color: #0f172a;">👥 ${participantCount || 0} Persons</td>
            </tr>
            <tr>
              <td style="padding: 5px 0; color: #64748b;">Chief Guests & Dignitaries:</td>
              <td style="padding: 5px 0; font-weight: 700; color: #b45309;">🎖️ ${guestCount || 0} Dignitaries</td>
            </tr>
            <tr>
              <td style="padding: 5px 0; color: #64748b;">Mementos / Shawls:</td>
              <td style="padding: 5px 0; font-weight: 700; color: #7e22ce;">🏆 ${mementoCount || 0} Units</td>
            </tr>
            ${reqItems.length > 0 ? `
            <tr>
              <td style="padding: 5px 0; color: #64748b; vertical-align: top;">Requested AV & Equipment:</td>
              <td style="padding: 5px 0; font-weight: 600; color: #1d4ed8;">⚡ ${reqItems.map(escapeHtml).join(' &bull; ')}</td>
            </tr>
            ` : ''}
          </table>
        </div>

        <!-- Official Admin Notice / Notes (if present) -->
        ${safeAdminNotes ? `
        <div style="background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 10px; padding: 14px 16px; margin-bottom: 22px; font-size: 13px; color: #92400e;">
          <strong style="display: block; margin-bottom: 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.4px;">📌 Official Admin Instructions / Store Notice:</strong>
          <span>${safeAdminNotes}</span>
        </div>
        ` : ''}

        <!-- Rejection / Cancellation Reason (if present) -->
        ${safeReason ? `
        <div style="background-color: #fef2f2; border: 1px solid #fecaca; border-radius: 10px; padding: 14px 16px; margin-bottom: 22px; font-size: 13px; color: #991b1b;">
          <strong style="display: block; margin-bottom: 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.4px;">⚠️ Reason / Administrative Remarks:</strong>
          <span>${safeReason}</span>
        </div>
        ` : ''}

        ${pdfBuffer ? `
        <div style="background-color: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 10px; padding: 14px 16px; font-size: 13px; color: #065f46; margin-bottom: 22px;">
          <span>📎 <strong>Official PDF Gate Pass &amp; Entry Ticket Attached:</strong> Please download or print the attached gate pass. It contains the security QR code and verified admission details.</span>
        </div>
        ` : ''}
      </div>
  `;

  const htmlContent = renderBrandedEmailFrame({
    emailConfig,
    sealPath,
    statusColor,
    headline,
    innerBodyHtml,
  });

  const mailAttachments: any[] = [];

  if (sealPath) {
    mailAttachments.push({
      filename: 'sairam-seal.png',
      path: sealPath,
      cid: 'college-seal-logo',
    });
  }

  if (pdfBuffer) {
    mailAttachments.push({
      filename: `Gate-Pass-${safeBookingId}.pdf`,
      content: pdfBuffer,
      contentType: 'application/pdf',
    });
  }

  return dispatchEmail({
    fromAddress,
    recipientList,
    subject,
    htmlContent,
    mailAttachments,
    logSummary: `${status} hall booking ${bookingId} (${eventName} - ${hallName})`,
  });
}

function renderBrandedEmailFrame(params: {
  emailConfig: EmailConfig;
  sealPath: string | null;
  statusColor: string;
  headline: string;
  innerBodyHtml: string;
}): string {
  const { emailConfig, sealPath, statusColor, headline, innerBodyHtml } = params;
  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 650px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 14px; overflow: hidden; background-color: #ffffff; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);">
      <div style="background-color: #0f2b5c; padding: 22px 20px; text-align: center; color: #ffffff;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin: 0 auto; text-align: left;">
          <tr>
            ${sealPath ? `
            <td style="vertical-align: middle; padding-right: 16px;">
              <img src="cid:college-seal-logo" alt="College Seal" width="56" height="56" style="display: block; width: 56px; height: 56px; border-radius: 50%; border: 2px solid #ffffff; background-color: #ffffff; box-shadow: 0 2px 6px rgba(0,0,0,0.25);" />
            </td>
            ` : ''}
            <td style="vertical-align: middle;">
              <h1 style="margin: 0; font-size: 19px; font-weight: 800; color: #ffffff; letter-spacing: 0.3px; line-height: 1.25;">
                ${escapeHtml(emailConfig.headerTitle)}
              </h1>
              <p style="margin: 4px 0 0; font-size: 12px; color: #93c5fd; letter-spacing: 0.3px; line-height: 1.2;">
                ${escapeHtml(emailConfig.headerSubtitle)}
              </p>
            </td>
          </tr>
        </table>
      </div>

      <div style="background-color: ${statusColor}; padding: 12px 24px; text-align: center; color: #ffffff;">
        <span style="font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">${headline}</span>
      </div>

      ${innerBodyHtml}

      <div style="padding: 0 24px 24px;">
        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 16px; font-size: 12px; color: #475569; line-height: 1.5;">
          <strong style="display: block; color: #0f172a; margin-bottom: 6px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.4px;">
            📋 ${escapeHtml(emailConfig.guidelinesTitle)}
          </strong>
          <ul style="margin: 0; padding-left: 18px;">
            ${emailConfig.facultyGuidelines.map((item) => `<li style="margin-bottom: 4px;">${escapeHtml(item)}</li>`).join('')}
          </ul>
        </div>
      </div>

      <div style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px 20px; text-align: center; font-size: 11px; color: #64748b; line-height: 1.4;">
        <span>${escapeHtml(emailConfig.footerLine1)}</span><br />
        <span style="color: #94a3b8;">${escapeHtml(emailConfig.footerLine2)}</span>
      </div>
    </div>
  `;
}

function serializeAttachmentsBase64(mailAttachments: any[]) {
  const out: { filename: string; contentBase64: string; contentType: string; cid?: string }[] = [];
  for (const att of mailAttachments) {
    try {
      let buf: Buffer | null = null;
      if (Buffer.isBuffer(att.content)) {
        buf = att.content;
      } else if (typeof att.path === 'string' && fs.existsSync(att.path)) {
        buf = fs.readFileSync(att.path);
      }
      if (!buf) continue;
      out.push({
        filename: att.filename || 'attachment',
        contentBase64: buf.toString('base64'),
        contentType: att.contentType || (String(att.filename || '').endsWith('.png') ? 'image/png' : 'application/pdf'),
        ...(att.cid ? { cid: String(att.cid) } : {}),
      });
    } catch {
      // Skip unreadable attachment
    }
  }
  return out;
}

async function dispatchViaHttpsProviders(params: {
  fromAddress: string;
  recipientEmails: string;
  subject: string;
  htmlContent: string;
  mailAttachments: any[];
  logSummary: string;
}): Promise<{ handled: boolean; sent: boolean; provider?: string; error?: string }> {
  const webhookUrl = (process.env.EMAIL_WEBHOOK_URL || '').trim();
  const brevoApiKey = (process.env.BREVO_API_KEY || '').trim();

  if (webhookUrl) {
    try {
      const encodedAttachments = serializeAttachmentsBase64(params.mailAttachments);
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          secret: (process.env.EMAIL_WEBHOOK_SECRET || '').trim(),
          to: params.recipientEmails,
          subject: params.subject,
          html: params.htmlContent,
          senderName: 'Sri Sairam Central Facilities',
          attachments: encodedAttachments,
        }),
      });
      const text = await res.text();
      if (!res.ok) {
        throw new Error(`Webhook HTTP ${res.status}: ${text.slice(0, 200)}`);
      }
      let parsed: any = null;
      try { parsed = JSON.parse(text); } catch { /* ignore non-json */ }
      if (parsed && parsed.ok === false) {
        throw new Error(parsed.error || 'Email webhook rejected request');
      }
      console.log(`[EmailService] Dispatched via HTTPS Webhook (${params.logSummary}) to [${params.recipientEmails}]`);
      return { handled: true, sent: true, provider: 'HTTPS_WEBHOOK' };
    } catch (err: any) {
      console.error(`[EmailService] HTTPS Webhook failed for [${params.recipientEmails}]:`, err?.message || err);
      return { handled: true, sent: false, provider: 'HTTPS_WEBHOOK', error: err?.message || 'HTTPS Webhook error' };
    }
  }

  if (brevoApiKey) {
    try {
      const encodedAttachments = serializeAttachmentsBase64(params.mailAttachments).filter((a) => !a.cid);
      const fromMatch = params.fromAddress.match(/^(.*)<([^>]+)>$/);
      const senderName = fromMatch ? fromMatch[1].trim() : 'Sri Sairam Central Facilities';
      const senderEmail = fromMatch ? fromMatch[2].trim() : (process.env.SMTP_USER || 'venues.portal@gmail.com');
      const toList = params.recipientEmails.split(',').map((e) => ({ email: e.trim() })).filter((e) => e.email);

      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-key': brevoApiKey,
        },
        body: JSON.stringify({
          sender: { name: senderName, email: senderEmail },
          to: toList,
          subject: params.subject,
          htmlContent: params.htmlContent,
          ...(encodedAttachments.length > 0
            ? { attachment: encodedAttachments.map((a) => ({ name: a.filename, content: a.contentBase64 })) }
            : {}),
        }),
      });
      const text = await res.text();
      if (!res.ok) {
        throw new Error(`Brevo API ${res.status}: ${text.slice(0, 200)}`);
      }
      console.log(`[EmailService] Dispatched via Brevo HTTPS API (${params.logSummary}) to [${params.recipientEmails}]`);
      return { handled: true, sent: true, provider: 'BREVO_API' };
    } catch (err: any) {
      console.error(`[EmailService] Brevo API failed for [${params.recipientEmails}]:`, err?.message || err);
      return { handled: true, sent: false, provider: 'BREVO_API', error: err?.message || 'Brevo API error' };
    }
  }

  return { handled: false, sent: false };
}

async function dispatchEmail(params: {
  fromAddress: string;
  recipientList: { email: string; roleTag: string }[];
  subject: string;
  htmlContent: string;
  mailAttachments: any[];
  logSummary: string;
}): Promise<boolean> {
  const { fromAddress, recipientList, subject, htmlContent, mailAttachments, logSummary } = params;
  const recipientEmails = recipientList.map((r) => r.email).filter(Boolean).join(', ');
  if (!recipientEmails) return false;

  // Priority 1: Port-443 HTTPS Providers (Render Free Tier blocks SMTP ports 25/465/587)
  const httpsAttempt = await dispatchViaHttpsProviders({
    fromAddress,
    recipientEmails,
    subject,
    htmlContent,
    mailAttachments,
    logSummary,
  });
  if (httpsAttempt.handled) {
    return httpsAttempt.sent;
  }

  // Priority 2: Standard Nodemailer SMTP (VPS / Paid Cloud / Localhost)
  const activeTransporter = getTransporter();
  if (activeTransporter) {
    try {
      await activeTransporter.sendMail({
        from: fromAddress,
        to: recipientEmails,
        subject,
        html: htmlContent,
        attachments: mailAttachments,
      });
      console.log(`[EmailService] Dispatched ${logSummary} to [${recipientEmails}]`);
      return true;
    } catch (err) {
      console.error(`[EmailService] Failed to send email via SMTP to [${recipientEmails}]:`, err);
      return false;
    }
  }

  console.log(`[EmailService - Simulated Outbound Delivery] ${logSummary}`);
  console.log(`  To: ${recipientEmails} (${recipientList.map((r) => `${r.roleTag}: ${r.email}`).join(' | ')})`);
  console.log(`  Subject: ${subject}`);
  console.log(`  Attachments: ${mailAttachments.map((a) => a.filename).join(', ') || 'None'}`);
  return true;
}

export interface VehicleEmailPayload {
  to: string;
  facultyEmail?: string;
  recipientName: string;
  bookingId: string;
  tripTitle: string;
  tripPurpose?: string;
  vehicleName: string;
  registrationNo: string;
  vehicleType: string;
  pickupLocation: string;
  dropLocation: string;
  startDate: string;
  endDate?: string | null;
  departureTime: string;
  returnTime: string;
  passengerCount: number;
  departmentName?: string;
  coordinatorName?: string;
  coordinatorPhone?: string;
  driverName?: string | null;
  driverPhone?: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'COMPLETED';
  adminNotes?: string | null;
  rejectionReason?: string | null;
}

export async function sendVehicleNotificationEmail(payload: VehicleEmailPayload): Promise<boolean> {
  const enabled = await isEmailNotificationsEnabled();
  if (!enabled) return false;

  const { iqacEmail } = await getDesignatedNotificationEmails();
  const recipientList: { email: string; roleTag: string }[] = [];

  if (payload.to?.trim()) {
    recipientList.push({ email: payload.to.trim(), roleTag: 'APPLICANT_COORDINATOR' });
  }
  if (
    payload.facultyEmail?.trim() &&
    !recipientList.some((r) => r.email.toLowerCase() === payload.facultyEmail!.trim().toLowerCase())
  ) {
    recipientList.push({ email: payload.facultyEmail.trim(), roleTag: 'FACULTY_USER' });
  }
  if (iqacEmail && !recipientList.some((r) => r.email.toLowerCase() === iqacEmail.toLowerCase())) {
    recipientList.push({ email: iqacEmail, roleTag: 'IQAC_TRANSPORT_MONITOR' });
  }

  const emailConfig = await getEmailConfig();
  const sealPath = getSealImagePath();
  const fromAddress = process.env.SMTP_FROM || 'SSCE Central Transport & Facilities <facilities@sairamce.edu.in>';

  const statusMeta: Record<string, { color: string; subject: string; headline: string; lead: string }> = {
    APPROVED: {
      color: '#059669',
      subject: `Transport Trip Approved: ${payload.vehicleName} on ${payload.startDate} [${payload.bookingId}]`,
      headline: 'Your Campus Vehicle Requisition is Confirmed!',
      lead: `Your transport requisition for <strong>${escapeHtml(payload.vehicleName)} (${escapeHtml(payload.registrationNo)})</strong> has been approved by the Transport &amp; Estate Administration.`,
    },
    PENDING: {
      color: '#D97706',
      subject: `Transport Requisition Received: ${payload.vehicleName} on ${payload.startDate} [${payload.bookingId}]`,
      headline: 'Transport Requisition Received & Under Review',
      lead: `Your trip request for <strong>${escapeHtml(payload.vehicleName)} (${escapeHtml(payload.registrationNo)})</strong> has been logged and is awaiting Transport Office approval.`,
    },
    REJECTED: {
      color: '#DC2626',
      subject: `Transport Requisition Declined [${payload.bookingId}]`,
      headline: 'Transport Requisition Could Not Be Approved',
      lead: `Your transport requisition for <strong>${escapeHtml(payload.vehicleName)}</strong> on ${escapeHtml(payload.startDate)} could not be approved at this time.`,
    },
    CANCELLED: {
      color: '#475569',
      subject: `Transport Requisition Cancelled [${payload.bookingId}]`,
      headline: 'Transport Requisition Cancelled',
      lead: `The scheduled trip for <strong>${escapeHtml(payload.vehicleName)}</strong> on ${escapeHtml(payload.startDate)} has been cancelled and the vehicle has been released.`,
    },
    COMPLETED: {
      color: '#2563EB',
      subject: `Transport Trip Completed [${payload.bookingId}]`,
      headline: 'Campus Transport Trip Completed',
      lead: `Your trip using <strong>${escapeHtml(payload.vehicleName)}</strong> has been marked as completed in the fleet log.`,
    },
  };

  const meta = statusMeta[payload.status] || statusMeta.PENDING;
  const dateRange = escapeHtml(payload.startDate + (payload.endDate && payload.endDate !== payload.startDate ? ` to ${payload.endDate}` : ''));

  const innerBodyHtml = `
      <div style="padding: 28px 24px;">
        <p style="font-size: 15px; color: #0f172a; margin: 0 0 12px;">Dear <strong>${escapeHtml(payload.recipientName)}</strong>,</p>
        <p style="font-size: 14px; color: #334155; margin: 0 0 22px; line-height: 1.6;">${meta.lead}</p>

        <table style="width: 100%; border-collapse: collapse; margin-bottom: 22px; font-size: 13px;">
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 9px 0; color: #64748b; width: 165px; font-weight: 500;">Trip Reference:</td>
            <td style="padding: 9px 0; font-weight: 700; color: #1d4ed8; font-family: monospace; font-size: 15px;">${escapeHtml(payload.bookingId)}</td>
          </tr>
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 9px 0; color: #64748b; font-weight: 500;">Trip Title:</td>
            <td style="padding: 9px 0; font-weight: 700; color: #0f172a;">${escapeHtml(payload.tripTitle)}</td>
          </tr>
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 9px 0; color: #64748b; font-weight: 500;">Assigned Vehicle:</td>
            <td style="padding: 9px 0; font-weight: 600; color: #0f172a;">${escapeHtml(payload.vehicleName)} (${escapeHtml(payload.registrationNo)} &bull; ${escapeHtml(payload.vehicleType)})</td>
          </tr>
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 9px 0; color: #64748b; font-weight: 500;">Route (Pickup &rarr; Drop):</td>
            <td style="padding: 9px 0; color: #0f172a;">${escapeHtml(payload.pickupLocation)} &rarr; ${escapeHtml(payload.dropLocation)}</td>
          </tr>
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 9px 0; color: #64748b; font-weight: 500;">Date &amp; Timing:</td>
            <td style="padding: 9px 0; font-weight: 600; color: #0f172a;">${dateRange} &bull; ${escapeHtml(payload.departureTime)} - ${escapeHtml(payload.returnTime)}</td>
          </tr>
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 9px 0; color: #64748b; font-weight: 500;">Passengers &amp; Dept:</td>
            <td style="padding: 9px 0; color: #0f172a;">${payload.passengerCount} Persons &bull; ${escapeHtml(payload.departmentName || 'Campus Unit')}</td>
          </tr>
          ${payload.driverName ? `
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 9px 0; color: #64748b; font-weight: 500;">Driver Allocated:</td>
            <td style="padding: 9px 0; font-weight: 600; color: #0f172a;">${escapeHtml(payload.driverName)} ${payload.driverPhone ? `(${escapeHtml(payload.driverPhone)})` : ''}</td>
          </tr>
          ` : ''}
          <tr>
            <td style="padding: 9px 0; color: #64748b; font-weight: 500;">Status:</td>
            <td style="padding: 9px 0; font-weight: 800; color: ${meta.color};">${escapeHtml(payload.status)}</td>
          </tr>
        </table>

        ${payload.adminNotes ? `
        <div style="background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 10px; padding: 14px 16px; margin-bottom: 18px; font-size: 13px; color: #92400e;">
          <strong>Transport Office Notes:</strong><br/><span>${escapeHtml(payload.adminNotes)}</span>
        </div>
        ` : ''}

        ${payload.rejectionReason ? `
        <div style="background-color: #fef2f2; border: 1px solid #fecaca; border-radius: 10px; padding: 14px 16px; margin-bottom: 18px; font-size: 13px; color: #991b1b;">
          <strong>Remarks / Cancellation Reason:</strong><br/><span>${escapeHtml(payload.rejectionReason)}</span>
        </div>
        ` : ''}
      </div>
  `;

  const htmlContent = renderBrandedEmailFrame({
    emailConfig,
    sealPath,
    statusColor: meta.color,
    headline: meta.headline,
    innerBodyHtml,
  });

  const mailAttachments: any[] = sealPath
    ? [{ filename: 'sairam-seal.png', path: sealPath, cid: 'college-seal-logo' }]
    : [];

  return dispatchEmail({
    fromAddress,
    recipientList,
    subject: meta.subject,
    htmlContent,
    mailAttachments,
    logSummary: `${payload.status} vehicle trip ${payload.bookingId} (${payload.vehicleName})`,
  });
}

export function getSmtpDiagnostics() {
  const webhookUrl = (process.env.EMAIL_WEBHOOK_URL || '').trim();
  const brevoKey = (process.env.BREVO_API_KEY || '').trim();
  const host = (process.env.SMTP_HOST || '').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;

  if (webhookUrl) {
    return {
      configured: true,
      mode: 'HTTPS_WEBHOOK' as const,
      host: 'script.google.com (Port 443 HTTPS)',
      port: 443,
      secure: true,
      sender: process.env.SMTP_FROM || user || 'venues.portal@gmail.com',
    };
  }

  if (brevoKey) {
    return {
      configured: true,
      mode: 'BREVO_API' as const,
      host: 'api.brevo.com (Port 443 HTTPS)',
      port: 443,
      secure: true,
      sender: process.env.SMTP_FROM || user || 'venues.portal@gmail.com',
    };
  }

  const smtpConfigured = Boolean(host && user && pass);
  return {
    configured: smtpConfigured,
    mode: smtpConfigured ? ('SMTP' as const) : ('SIMULATED' as const),
    host: smtpConfigured ? host : null,
    port,
    secure,
    sender: process.env.SMTP_FROM || (smtpConfigured ? user : 'facilities@sairamce.edu.in'),
  };
}

export async function sendTestDiagnosticEmail(recipientEmail: string): Promise<{ sent: boolean; mode: string; message: string }> {
  const diag = getSmtpDiagnostics();
  if (!diag.configured) {
    return {
      sent: false,
      mode: 'SIMULATED',
      message: 'No HTTPS Email Webhook (EMAIL_WEBHOOK_URL), Brevo API (BREVO_API_KEY), or SMTP credentials are configured yet.',
    };
  }

  const emailConfig = await getEmailConfig();
  const sealPath = getSealImagePath();
  const fromAddress = process.env.SMTP_FROM || process.env.SMTP_USER || 'facilities@sairamce.edu.in';
  const htmlContent = renderBrandedEmailFrame({
    emailConfig,
    sealPath,
    statusColor: '#059669',
    headline: 'Email Delivery Verification Test',
    innerBodyHtml: `
      <div style="padding: 28px 24px;">
        <p style="font-size: 14px; color: #0f172a; margin: 0 0 12px;">
          This is an automated verification message from the <strong>Sri Sairam College of Engineering Facility &amp; Transport Booking Portal</strong>.
        </p>
        <p style="font-size: 13px; color: #334155; line-height: 1.6;">
          Your production email transport (<strong>${escapeHtml(diag.mode)} &bull; ${escapeHtml(diag.host || '')}</strong>) is working properly and ready to deliver hall &amp; CTVRP transport notifications.
        </p>
      </div>
    `,
  });

  const mailAttachments: any[] = sealPath
    ? [{ filename: 'sairam-seal.png', path: sealPath, cid: 'college-seal-logo' }]
    : [];

  const httpsAttempt = await dispatchViaHttpsProviders({
    fromAddress,
    recipientEmails: recipientEmail,
    subject: 'SSCE Facility Portal - Email Delivery Verified',
    htmlContent,
    mailAttachments,
    logSummary: `Diagnostic test (${diag.mode})`,
  });

  if (httpsAttempt.handled) {
    return {
      sent: httpsAttempt.sent,
      mode: httpsAttempt.provider || diag.mode,
      message: httpsAttempt.sent
        ? `Verification email successfully dispatched to ${recipientEmail} via ${httpsAttempt.provider}.`
        : `HTTPS email dispatch failed: ${httpsAttempt.error}`,
    };
  }

  const activeTransporter = getTransporter();
  if (!activeTransporter) {
    return {
      sent: false,
      mode: 'SIMULATED',
      message: 'No active mail transporter available.',
    };
  }

  await activeTransporter.sendMail({
    from: fromAddress,
    to: recipientEmail,
    subject: 'SSCE Facility Portal - SMTP Email Delivery Verified',
    html: htmlContent,
    attachments: mailAttachments,
  });

  return {
    sent: true,
    mode: 'SMTP',
    message: `Verification email successfully dispatched to ${recipientEmail}.`,
  };
}
