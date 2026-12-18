import { Router, Response } from 'express';
import { Prisma, PrismaClient } from '@prisma/client';
import crypto from 'crypto';
import { prisma } from '../prisma';
import { authenticate, requireRole, requireIqacApprover, isIqacApprover, AuthRequest } from '../middleware/auth';
import { logActivity, createNotification } from '../utils/helpers';
import { isValidStrictIsoDate, getLocalIsoDate, getLocalTime, isValidStrictTime } from '../utils/dateValidation';
import { sendBookingNotificationEmail } from '../utils/emailService';
import { apiMutationRateLimiter } from '../middleware/rateLimiter';
import { verifyIqacEmailActionToken } from '../utils/iqacEmailAction';
import { normalizeSpecialRequirements } from '../utils/requirementUtils';
import { doesHolidayApplyToHall } from '../utils/holidayUtils';
import {
  executeApproveBooking,
  executeRejectBooking,
  resolveIqacActorUserId,
  WorkflowError,
} from '../services/bookingWorkflowService';

const router = Router();

export type DbClient = Prisma.TransactionClient | PrismaClient;

// Helper to check for conflict before creating/approving across single or multi-day range
export async function checkBookingConflict(
  client: DbClient,
  hallId: string,
  startDate: string,
  endDate: string,
  startTime: string,
  endTime: string,
  options?: {
    excludeBookingId?: string;
    allowHolidayBookings?: boolean;
  }
): Promise<{ hasConflict: boolean; reason: string }> {
  // 1. Check Maintenance
  const maintenance = await client.maintenance.findFirst({
    where: {
      hallId,
      startDate: { lte: endDate },
      endDate: { gte: startDate },
    },
  });
  if (maintenance) {
    return { hasConflict: true, reason: `Hall is under maintenance: ${maintenance.reason}` };
  }

  // 2. Check Blocked Dates
  const blocked = await client.blockedDate.findFirst({
    where: {
      OR: [{ hallId }, { hallId: null }],
      startDate: { lte: endDate },
      endDate: { gte: startDate },
    },
  });
  if (blocked) {
    return { hasConflict: true, reason: `Date is blocked: ${blocked.reason}` };
  }

  // 3. Check Holidays (honoring system allowHolidayBookings policy and hall-scope aliases)
  if (!options?.allowHolidayBookings) {
    const hall = await client.hall.findUnique({ where: { id: hallId } });
    const holidaysInRange = await client.holiday.findMany({
      where: {
        date: { gte: startDate, lte: endDate },
      },
    });
    const holiday = holidaysInRange.find((h) => doesHolidayApplyToHall(h.hallScope, hall?.name));
    if (holiday) {
      return { hasConflict: true, reason: `Institutional Holiday on ${holiday.date}: ${holiday.name}` };
    }
  }

  // 4. Check Approved Booking overlapping dates
  const existingApproved = await client.booking.findMany({
    where: {
      hallId,
      status: 'APPROVED',
      bookingDate: { lte: endDate },
      ...(options?.excludeBookingId ? { id: { not: options.excludeBookingId } } : {}),
    },
  });

  for (const b of existingApproved) {
    const bEnd = b.endDate || b.bookingDate;
    // Overlapping date intervals: startDate <= bEnd && b.bookingDate <= endDate
    if (startDate <= bEnd && b.bookingDate <= endDate) {
      // If multi-day or full day
      if (b.bookingType === 'FULL_DAY' || b.bookingDate !== bEnd || startDate !== endDate) {
        return {
          hasConflict: true,
          reason: `Hall is already booked from ${b.bookingDate} to ${bEnd} by ${b.requestedBy} (${b.eventName})`,
        };
      }
      // Same-day slot check:
      if (startTime < b.endTime && b.startTime < endTime) {
        return {
          hasConflict: true,
          reason: `Time conflict with existing booking '${b.eventName}' (${b.startTime} - ${b.endTime}) on ${b.bookingDate}`,
        };
      }
    }
  }

  return { hasConflict: false, reason: '' };
}

// Helper to check if a booking's event date has already passed
export function isBookingDatePast(bookingDate: string, endDate?: string | null): boolean {
  const todayIso = getLocalIsoDate();
  const effective = endDate && endDate >= bookingDate ? endDate : bookingDate;
  return effective < todayIso;
}

// Create Booking Request
router.post('/', authenticate, apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    // Authorization Guard: Verified faculty, COO, and campus administrators can submit hall reservations
    const isAuthorizedBooker = ['FACULTY', 'COO', 'ADMIN', 'SUPER_ADMIN'].includes(req.user!.role);
    if (!isAuthorizedBooker) {
      res.status(403).json({
        error: 'Only verified faculty members and campus administrators are authorized to submit seminar hall reservations.',
      });
      return;
    }

    const {
      hallId,
      eventName,
      description,
      purpose,
      departmentId,
      bookingDate,
      endDate,
      bookingType = 'FULL_DAY',
      startTime = '09:00',
      endTime = '17:00',
      participantCount = 0,
      guestCount = 0,
      stageSeatingCount = 0,
      mementoCount = 0,
      coordinatorName,
      contactNumber,
      email,
      specialRequirements,
      attachmentUrl,
      additionalNotes,
    } = req.body;

    if (!hallId || !eventName || !purpose || !bookingDate || !contactNumber || !email) {
      res.status(400).json({ error: 'Please provide all mandatory booking fields.' });
      return;
    }

    // Server-Side Input Boundaries (Layer 01 & Sheet 2: Input Handling)
    if (typeof eventName !== 'string' || eventName.trim().length < 3 || eventName.trim().length > 120) {
      res.status(400).json({ error: 'Event name must be between 3 and 120 characters.' });
      return;
    }

    if (typeof purpose !== 'string' || purpose.trim().length < 2 || purpose.trim().length > 400) {
      res.status(400).json({ error: 'Purpose must be between 2 and 400 characters.' });
      return;
    }

    if (description && (typeof description !== 'string' || description.length > 1000)) {
      res.status(400).json({ error: 'Description cannot exceed 1000 characters.' });
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const cleanContactEmail = String(email).trim().toLowerCase();
    if (!emailRegex.test(cleanContactEmail)) {
      res.status(400).json({ error: 'Invalid contact email format.' });
      return;
    }

    const domainRow = await prisma.systemSetting.findUnique({ where: { key: 'allowedEmailDomain' } });
    const bookingAllowedDomain = (domainRow?.value || 'sairamce.edu.in').trim().toLowerCase().replace(/^@/, '') || 'sairamce.edu.in';
    if (!cleanContactEmail.endsWith(`@${bookingAllowedDomain}`)) {
      res.status(400).json({
        error: `Access Denied: Coordinator email must belong to @${bookingAllowedDomain}. Personal emails such as @gmail.com are strictly not permitted.`,
      });
      return;
    }

    const phoneDigits = String(contactNumber).replace(/\D/g, '');
    if (phoneDigits.length < 10 || phoneDigits.length > 15) {
      res.status(400).json({ error: 'Contact phone number must contain 10 to 15 digits.' });
      return;
    }

    // Strict Date Validation (Rejects impossible rollover dates like 2026-02-31)
    if (!isValidStrictIsoDate(bookingDate)) {
      res.status(400).json({ error: 'Invalid booking date. Please specify a real calendar date in YYYY-MM-DD format.' });
      return;
    }

    if (endDate) {
      if (!isValidStrictIsoDate(endDate)) {
        res.status(400).json({ error: 'Invalid end date. Please specify a real calendar date in YYYY-MM-DD format.' });
        return;
      }
      if (endDate < bookingDate) {
        res.status(400).json({ error: 'End date cannot be earlier than booking date.' });
        return;
      }
    }

    // Strict Time Validation (HH:mm with valid 00-23 hours and 00-59 minutes)
    if (!isValidStrictTime(startTime) || !isValidStrictTime(endTime)) {
      res.status(400).json({ error: 'Invalid time format. Expected 24-hour time HH:mm (hours 00-23, minutes 00-59).' });
      return;
    }

    if (startTime >= endTime) {
      res.status(400).json({ error: 'Start time must be strictly before end time.' });
      return;
    }

    // Strict Booking Type & Participant Count Validation
    const allowedBookingTypes = ['FULL_DAY', 'MORNING', 'AFTERNOON', 'CUSTOM'];
    if (!allowedBookingTypes.includes(bookingType)) {
      res.status(400).json({ error: 'Invalid booking type.' });
      return;
    }

    const pCountStr = String(participantCount ?? '').trim();
    if (!/^\d+$/.test(pCountStr)) {
      res.status(400).json({ error: 'Participant count must be a positive integer.' });
      return;
    }
    const pCount = parseInt(pCountStr, 10);
    if (pCount <= 0 || pCount > 2000) {
      res.status(400).json({ error: 'Participant count must be between 1 and 2000.' });
      return;
    }
    const gCount = Math.max(0, parseInt(String(guestCount ?? 0), 10) || 0);
    const sCount = Math.max(0, parseInt(String(stageSeatingCount ?? 0), 10) || 0);
    const mCount = Math.max(0, parseInt(String(mementoCount ?? 0), 10) || 0);

    // Validate Facility Hall Exists and is Active
    const hall = await prisma.hall.findUnique({ where: { id: hallId } });
    if (!hall || hall.status !== 'ACTIVE') {
      res.status(400).json({ error: 'Selected facility hall is inactive or does not exist.' });
      return;
    }

    const effectiveStart =
      bookingType === 'FULL_DAY'
        ? (startTime || '09:00')
        : bookingType === 'MORNING'
        ? (startTime || '09:00')
        : bookingType === 'AFTERNOON'
        ? (startTime || '13:00')
        : startTime;

    const effectiveEnd = endDate && endDate >= bookingDate ? endDate : bookingDate;

    // Load active system settings
    const settingsList = await prisma.systemSetting.findMany();
    const settingsMap: Record<string, string> = {
      minAdvanceNoticeDays: '0',
      maxAdvanceNoticeDays: '90',
      allowWeekendBookings: 'true',
      allowHolidayBookings: 'false',
      requireAdminApproval: 'true',
    };
    for (const s of settingsList) {
      settingsMap[s.key] = s.value;
    }

    const todayStr = getLocalIsoDate();
    if (bookingDate < todayStr) {
      res.status(400).json({
        error: 'Cannot create reservation for dates in the past. Please select today or an upcoming future date.',
      });
      return;
    }

    // For today's date: start time must be in the future (e.g. if current time is 12:00, allow 13:00 onwards)
    if (bookingDate === todayStr) {
      const currentLocalTime = getLocalTime();
      if (effectiveStart <= currentLocalTime) {
        res.status(400).json({
          error: `Cannot book a past time slot for today. Selected start time (${effectiveStart}) has already passed (current time: ${currentLocalTime}). Please select an upcoming time slot.`,
        });
        return;
      }
    }

    const requestedStart = new Date(bookingDate + 'T00:00:00');
    const todayDate = new Date(todayStr + 'T00:00:00');
    const diffDays = Math.round((requestedStart.getTime() - todayDate.getTime()) / (1000 * 60 * 60 * 24));

    const minNotice = parseInt(settingsMap.minAdvanceNoticeDays || '0', 10);
    const maxNotice = parseInt(settingsMap.maxAdvanceNoticeDays || '365', 10);

    const isIqac = isIqacApprover(req.user);
    const isAdmin = ['COO', 'ADMIN', 'SUPER_ADMIN'].includes(req.user!.role);

    if (!isAdmin) {
      if (minNotice > 0 && diffDays < minNotice) {
        res.status(400).json({
          error: `Minimum advance booking notice required is ${minNotice} day(s). Cannot book dates in the past or on short notice.`,
        });
        return;
      }
      if (diffDays > maxNotice) {
        res.status(400).json({
          error: `Booking exceeds maximum advance reservation window of ${maxNotice} days.`,
        });
        return;
      }

      // Check Weekend policy across ALL dates in range (including intervening weekend days)
      if (settingsMap.allowWeekendBookings === 'false') {
        const curDate = new Date(requestedStart.getTime());
        const endDateObj = new Date(effectiveEnd + 'T00:00:00');
        let containsWeekend = false;

        while (curDate.getTime() <= endDateObj.getTime()) {
          const day = curDate.getDay(); // 0 is Sunday, 6 is Saturday
          if (day === 0 || day === 6) {
            containsWeekend = true;
            break;
          }
          curDate.setDate(curDate.getDate() + 1);
        }

        if (containsWeekend) {
          res.status(400).json({
            error: 'Institutional policy restricts weekend facility reservations. The selected date range includes a Saturday or Sunday.',
          });
          return;
        }
      }
    }

    // Department ownership and authorization check
    let finalDepartmentId: string | null = null;
    if (isAdmin) {
      finalDepartmentId = departmentId || null;
    } else {
      if (req.user!.departmentId) {
        finalDepartmentId = req.user!.departmentId;
      } else if (departmentId) {
        const deptExists = await prisma.department.findUnique({ where: { id: departmentId } });
        finalDepartmentId = deptExists ? deptExists.id : null;
      }
    }

    // Approval Policy: Only IQAC (iqac@sairamce.edu.in) can auto-approve; Faculty, COO & Estate Admin enter PENDING review
    const allowHolidays = settingsMap.allowHolidayBookings === 'true';
    const requireApproval = settingsMap.requireAdminApproval !== 'false';
    const isExplicitAutoApprove = req.body.autoApprove === true && isIqac;
    const initialStatus = (isExplicitAutoApprove || !requireApproval) ? 'APPROVED' : 'PENDING';

    // Atomic transaction to avoid race conditions during concurrent bookings
    const user = req.user!;

    const booking = await prisma.$transaction(async (tx) => {
      // Re-evaluate conflict inside transaction lock using tx client
      const conflict = await checkBookingConflict(
        tx,
        hallId,
        bookingDate,
        effectiveEnd,
        startTime,
        endTime,
        { allowHolidayBookings: allowHolidays }
      );
      if (conflict.hasConflict) {
        throw new Error(`CONFLICT: ${conflict.reason}`);
      }

      // Generate professional, clean Style A booking ID (e.g. SH-OCT26-001, AV-OCT26-001)
      const targetHall = await tx.hall.findUnique({
        where: { id: hallId },
        select: { name: true, code: true },
      });

      let hallPrefix = 'HB';
      if (targetHall) {
        const normName = (targetHall.name || '').toLowerCase();
        const normCode = (targetHall.code || '').toLowerCase();
        if (normName.includes('seminar') || normCode.includes('seminar')) {
          hallPrefix = 'SH';
        } else if (normName.includes('av') || normCode.includes('av')) {
          hallPrefix = 'AV';
        } else {
          const words = (targetHall.name || '').trim().split(/\s+/);
          if (words.length >= 2) {
            hallPrefix = (words[0][0] + words[1][0]).toUpperCase();
          } else {
            hallPrefix = (targetHall.code || targetHall.name || 'HB').slice(0, 3).toUpperCase().replace(/[^A-Z]/g, '');
          }
        }
      }

      // Extract Year and Month from bookingDate (e.g. 2026-10-25 -> OCT26)
      const [bYearFull, bMonthNumStr] = (bookingDate || getLocalIsoDate()).split('-');
      const bYear = (bYearFull || String(new Date().getFullYear())).slice(-2);
      const monthIndex = Math.max(0, Math.min(11, parseInt(bMonthNumStr || '1', 10) - 1));
      const monthNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
      const bMonth = monthNames[monthIndex] || 'GEN';

      const prefixPattern = `${hallPrefix}-${bMonth}${bYear}-`;

      // Find the highest sequence number for this hall and month
      const latestBookingForMonth = await tx.booking.findFirst({
        where: {
          bookingId: {
            startsWith: prefixPattern,
          },
        },
        orderBy: {
          bookingId: 'desc',
        },
        select: { bookingId: true },
      });

      let nextSeq = 1;
      if (latestBookingForMonth) {
        const parts = latestBookingForMonth.bookingId.split('-');
        const lastPart = parts[parts.length - 1];
        const parsed = parseInt(lastPart, 10);
        if (!isNaN(parsed) && parsed >= 1) {
          nextSeq = parsed + 1;
        }
      }

      // Collision-proof guarantee
      let bookingId = `${prefixPattern}${String(nextSeq).padStart(3, '0')}`;
      let collision = await tx.booking.findUnique({ where: { bookingId }, select: { id: true } });
      while (collision) {
        nextSeq++;
        bookingId = `${prefixPattern}${String(nextSeq).padStart(3, '0')}`;
        collision = await tx.booking.findUnique({ where: { bookingId }, select: { id: true } });
      }

      const createdBooking = await tx.booking.create({
        data: {
          bookingId,
          userId: user.id,
          hallId,
          eventName,
          description,
          purpose,
          departmentId: finalDepartmentId,
          bookingDate,
          endDate: effectiveEnd !== bookingDate ? effectiveEnd : null,
          bookingType,
          startTime,
          endTime,
          participantCount: pCount,
          guestCount: gCount,
          stageSeatingCount: sCount,
          mementoCount: mCount,
          requestedBy: user.name,
          coordinatorName: coordinatorName || user.name,
          contactNumber: String(contactNumber).trim(),
          email: cleanContactEmail,
          specialRequirements: JSON.stringify(normalizeSpecialRequirements(specialRequirements)),
          attachmentUrl: attachmentUrl || null,
          additionalNotes,
          status: initialStatus,
          approvedById: initialStatus === 'APPROVED' ? user.id : null,
          approvedAt: initialStatus === 'APPROVED' ? new Date() : null,
        },
        include: { hall: true, department: true },
      });

      // Automatically save/sync phone number onto user's profile (especially for Google SSO accounts with no phone)
      // Only overwrite an existing phone when booking under the user's own email so admin proxy bookings don't clobber admin phone
      const cleanPhone = String(contactNumber).trim();
      const dbUser = await tx.user.findUnique({
        where: { id: user.id },
        select: { phone: true, email: true },
      });
      if (dbUser && (!dbUser.phone?.trim() || cleanContactEmail === dbUser.email.trim().toLowerCase())) {
        if (dbUser.phone?.trim() !== cleanPhone) {
          await tx.user.update({
            where: { id: user.id },
            data: { phone: cleanPhone },
          });
        }
      }

      return createdBooking;
    });

    await logActivity(
      user.id,
      'CREATE_BOOKING',
      'BOOKING',
      booking.id,
      `Booking request ${booking.bookingId} submitted for ${booking.hall.name} on ${bookingDate} (${initialStatus}).`
    );

    // Notify user
    await createNotification(
      user.id,
      initialStatus === 'APPROVED' ? 'Booking Confirmed' : 'Booking Request Submitted',
      initialStatus === 'APPROVED'
        ? `Your booking ${booking.bookingId} for ${booking.hall.name} on ${bookingDate} is confirmed.`
        : `Your booking request ${booking.bookingId} for ${booking.hall.name} on ${bookingDate} is submitted and awaiting administrator approval.`,
      initialStatus === 'APPROVED' ? 'SUCCESS' : 'INFO'
    );

    // Notify admins if created in PENDING status
    if (initialStatus === 'PENDING') {
      const admins = await prisma.user.findMany({ where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] } } });
      for (const adm of admins) {
        await createNotification(
          adm.id,
          'New Booking Request',
          `New request ${booking.bookingId} by ${user.name} for ${booking.hall.name} on ${bookingDate} awaiting approval.`,
          'ALERT'
        );
      }
    }

    // Trigger Outbound Email Notification with Attached PDF Gate Pass
    sendBookingNotificationEmail({
      bookingDbId: booking.id,
      to: booking.email || user.email,
      facultyEmail: user.email,
      recipientName: booking.coordinatorName || booking.requestedBy || user.name,
      bookingId: booking.bookingId,
      eventName: booking.eventName,
      hallName: booking.hall.name,
      hallLocation: booking.hall.location,
      departmentName: booking.department?.name,
      bookingDate: booking.bookingDate,
      endDate: booking.endDate,
      timeSlot: `${booking.startTime} - ${booking.endTime}`,
      startTime: booking.startTime,
      endTime: booking.endTime,
      bookingType: booking.bookingType,
      status: initialStatus as any,
      coordinatorName: booking.coordinatorName || user.name,
      contactNumber: booking.contactNumber,
      email: booking.email,
      participantCount: booking.participantCount,
      guestCount: booking.guestCount ?? 0,
      stageSeatingCount: booking.stageSeatingCount ?? 0,
      mementoCount: booking.mementoCount ?? 0,
      purpose: booking.purpose,
      description: booking.description || undefined,
      specialRequirements: booking.specialRequirements || undefined,
      adminNotes: booking.adminNotes || undefined,
    }).catch(err => console.error('Outbound email error:', err));

    const latestProfile = await prisma.user.findUnique({
      where: { id: user.id },
      select: { phone: true },
    });

    res.status(201).json({
      ...booking,
      specialRequirements: normalizeSpecialRequirements(booking.specialRequirements),
      updatedUserPhone: latestProfile?.phone || null,
      message: isIqac
        ? 'Booking created and confirmed successfully.'
        : 'Booking request submitted successfully. Waiting for IQAC approval.',
    });
  } catch (error: any) {
    if (error.message && error.message.startsWith('CONFLICT:')) {
      res.status(409).json({ error: error.message.replace('CONFLICT:', '').trim() });
      return;
    }
    console.error('Create booking error:', error);
    res.status(500).json({ error: 'Failed to create booking request.' });
  }
});

// Public: Get upcoming approved campus bookings (for public homepage, campus display boards)
router.get('/upcoming', async (_req, res: Response): Promise<void> => {
  try {
    const today = getLocalIsoDate();

    // Check system setting for public upcoming display policy
    const displaySetting = await prisma.systemSetting.findUnique({
      where: { key: 'publicUpcomingDisplay' },
    });
    const displayMode = displaySetting?.value || 'EVENT_TITLE'; // 'EVENT_TITLE' | 'DEPARTMENT_EVENT' | 'RESERVED_SLOT'

    const bookings = await prisma.booking.findMany({
      where: {
        status: 'APPROVED',
        OR: [
          { bookingDate: { gte: today } },
          { endDate: { gte: today } },
        ],
      },
      include: {
        hall: true,
        department: true,
      },
      orderBy: { bookingDate: 'asc' },
      take: 10,
    });

    const sanitized = bookings.map((b) => {
      let publicTitle = b.eventName;
      let publicBookingId = b.bookingId;
      let publicDept = b.department ? { id: b.department.id, name: b.department.name, code: b.department.code } : null;

      if (displayMode === 'DEPARTMENT_EVENT') {
        publicTitle = b.department?.name ? `${b.department.name} Academic Event` : 'Department Academic Event';
      } else if (displayMode === 'RESERVED_SLOT') {
        publicTitle = 'Reserved Academic Session';
        publicBookingId = 'RESERVED';
        publicDept = null;
      }

      return {
        id: b.id,
        bookingId: publicBookingId,
        eventName: publicTitle,
        bookingDate: b.bookingDate,
        endDate: b.endDate,
        startTime: b.startTime,
        endTime: b.endTime,
        bookingType: b.bookingType,
        status: b.status,
        hall: b.hall ? { id: b.hall.id, name: b.hall.name, code: b.hall.code, location: b.hall.location } : null,
        department: publicDept,
      };
    });

    res.json(sanitized);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve upcoming campus events.' });
  }
});

// Get user's own bookings
router.get('/my-bookings', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const bookings = await prisma.booking.findMany({
      where: { userId: req.user!.id },
      include: { hall: true, department: true },
      orderBy: { createdAt: 'desc' },
    });

    const parsed = bookings.map((b) => ({
      ...b,
      specialRequirements: normalizeSpecialRequirements(b.specialRequirements),
    }));

    res.json(parsed);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve bookings.' });
  }
});

// Get all bookings (with search & filters) - for Admin or general directory
router.get('/', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { hallId, status, departmentId, dateRange, search } = req.query as {
      hallId?: string;
      status?: string;
      departmentId?: string;
      dateRange?: string;
      search?: string;
    };

    const isAdmin = ['COO', 'ADMIN', 'SUPER_ADMIN'].includes(req.user!.role);

    // Filter conditions
    const whereClause: any = {};
    const andConditions: any[] = [];

    if (!isAdmin) {
      // Normal user only sees their own or confirmed bookings
      andConditions.push({
        OR: [
          { userId: req.user!.id },
          { status: 'APPROVED' },
        ],
      });
    }

    if (hallId && hallId !== 'ALL') {
      whereClause.hallId = hallId;
    }

    if (status && status !== 'ALL') {
      whereClause.status = status;
    }

    if (departmentId && departmentId !== 'ALL') {
      whereClause.departmentId = departmentId;
    }

    if (search) {
      andConditions.push({
        OR: [
          { eventName: { contains: search } },
          { bookingId: { contains: search } },
          { requestedBy: { contains: search } },
          { purpose: { contains: search } },
        ],
      });
    }

    const today = getLocalIsoDate();
    if (dateRange === 'TODAY') {
      andConditions.push({
        bookingDate: { lte: today },
        OR: [
          { endDate: { gte: today } },
          { endDate: null, bookingDate: today },
        ],
      });
    } else if (dateRange === 'UPCOMING') {
      andConditions.push({
        OR: [
          { bookingDate: { gte: today } },
          { endDate: { gte: today } },
        ],
      });
    }

    if (andConditions.length > 0) {
      whereClause.AND = andConditions;
    }

    const bookings = await prisma.booking.findMany({
      where: whereClause,
      include: {
        hall: true,
        department: true,
        user: { select: { name: true, email: true, phone: true } },
      },
      orderBy: { bookingDate: 'desc' },
    });

    const parsed = bookings.map(b => {
      const isOwner = b.userId === req.user!.id;
      const showPrivate = isAdmin || isOwner;
      return {
        ...b,
        contactNumber: showPrivate ? b.contactNumber : 'Protected',
        email: showPrivate ? b.email : 'Protected',
        attachmentUrl: showPrivate ? b.attachmentUrl : null,
        user: showPrivate ? b.user : { name: b.requestedBy, email: 'Protected', phone: 'Protected' },
        specialRequirements: normalizeSpecialRequirements(b.specialRequirements),
      };
    });

    res.json(parsed);
  } catch (error) {
    console.error('Error fetching bookings:', error);
    res.status(500).json({ error: 'Failed to fetch bookings.' });
  }
});

// IQAC Email Quick-Action: Preview signed token (Safe GET — never mutates database)
router.get('/iqac-email-action/preview', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const token = String(req.query.token || '').trim();
    if (!token) {
      res.status(400).json({ error: 'Missing IQAC verification token.' });
      return;
    }

    let claims;
    try {
      claims = verifyIqacEmailActionToken(token);
    } catch {
      res.status(401).json({ error: 'This approval link is invalid or has expired. Please open the portal dashboard directly.' });
      return;
    }

    const booking = await prisma.booking.findUnique({
      where: { id: claims.bookingDbId },
      include: { hall: true, department: true },
    });

    if (!booking) {
      res.status(404).json({ error: 'Booking record not found.' });
      return;
    }

    res.json({
      intendedAction: claims.action,
      actorEmail: claims.actorEmail,
      isPast: isBookingDatePast(booking.bookingDate, booking.endDate),
      booking: {
        id: booking.id,
        bookingId: booking.bookingId,
        eventName: booking.eventName,
        purpose: booking.purpose,
        hallName: booking.hall.name,
        hallLocation: booking.hall.location,
        departmentName: booking.department?.name || 'Academic Unit',
        bookingDate: booking.bookingDate,
        endDate: booking.endDate,
        startTime: booking.startTime,
        endTime: booking.endTime,
        bookingType: booking.bookingType,
        requestedBy: booking.coordinatorName || booking.requestedBy,
        contactNumber: booking.contactNumber,
        email: booking.email,
        participantCount: booking.participantCount,
        guestCount: booking.guestCount ?? 0,
        stageSeatingCount: booking.stageSeatingCount ?? 0,
        mementoCount: booking.mementoCount ?? 0,
        status: booking.status,
      },
    });
  } catch (error) {
    console.error('IQAC email action preview error:', error);
    res.status(500).json({ error: 'Failed to load booking verification details.' });
  }
});

// IQAC Email Quick-Action: Execute Approve/Reject using exact same production workflow
router.post('/iqac-email-action/execute', apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { token, rejectionReason, adminNotes } = req.body || {};
    if (!token || typeof token !== 'string') {
      res.status(400).json({ error: 'Missing IQAC verification token.' });
      return;
    }

    let claims;
    try {
      claims = verifyIqacEmailActionToken(token);
    } catch {
      res.status(401).json({ error: 'This approval link is invalid or has expired. Please review the booking in the portal.' });
      return;
    }

    const iqacSetting = await prisma.systemSetting.findUnique({ where: { key: 'iqacNotificationEmail' } });
    const configuredIqacEmail = (iqacSetting?.value || 'iqac@sairamce.edu.in').trim().toLowerCase();
    if (claims.actorEmail !== configuredIqacEmail && claims.actorEmail !== 'iqac@sairamce.edu.in') {
      res.status(403).json({ error: 'Authorization revoked: IQAC alert mailbox has changed.' });
      return;
    }

    const actorUserId = await resolveIqacActorUserId(claims.actorEmail);

    if (claims.action === 'APPROVE') {
      const updated = await executeApproveBooking({
        bookingId: claims.bookingDbId,
        actorUserId,
        adminNotes: adminNotes ? String(adminNotes).trim() : undefined,
        requirePending: true,
      });
      res.json({
        success: true,
        action: 'APPROVED',
        bookingId: updated.bookingId,
        status: updated.status,
        message: `Booking ${updated.bookingId} approved successfully! Confirmation & PDF Gate Pass sent to faculty.`,
      });
      return;
    }

    const updated = await executeRejectBooking({
      bookingId: claims.bookingDbId,
      actorUserId,
      rejectionReason: rejectionReason ? String(rejectionReason).trim() : undefined,
      adminNotes: adminNotes ? String(adminNotes).trim() : undefined,
      requirePending: true,
    });
    res.json({
      success: true,
      action: 'REJECTED',
      bookingId: updated.bookingId,
      status: updated.status,
      message: `Booking ${updated.bookingId} rejected cleanly. Rejection notification sent to faculty.`,
    });
  } catch (error: any) {
    if (error instanceof WorkflowError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    console.error('IQAC email action execute error:', error);
    res.status(500).json({ error: 'Failed to process IQAC email decision.' });
  }
});

// Get single booking by ID
router.get('/:id', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        hall: true,
        department: true,
        user: { select: { id: true, name: true, email: true, phone: true } },
      },
    });

    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const isAdmin = ['COO', 'ADMIN', 'SUPER_ADMIN'].includes(req.user!.role);
    const isOwner = booking.userId === req.user!.id;
    if (!isAdmin && !isOwner && booking.status !== 'APPROVED') {
      res.status(403).json({ error: 'Unauthorized to view this booking.' });
      return;
    }

    const showPrivate = isAdmin || isOwner;
    res.json({
      ...booking,
      contactNumber: showPrivate ? booking.contactNumber : 'Protected',
      email: showPrivate ? booking.email : 'Protected',
      attachmentUrl: showPrivate ? booking.attachmentUrl : null,
      adminNotes: showPrivate ? booking.adminNotes : null,
      user: showPrivate
        ? booking.user
        : { id: booking.user?.id, name: booking.requestedBy, email: 'Protected', phone: 'Protected' },
      specialRequirements: normalizeSpecialRequirements(booking.specialRequirements),
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve booking.' });
  }
});

// IQAC Only: Approve Booking
router.patch('/:id/approve', authenticate, requireIqacApprover, apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { adminNotes } = req.body;

    const updated = await executeApproveBooking({
      bookingId: id,
      actorUserId: req.user!.id,
      adminNotes,
    });

    res.json({
      ...updated,
      specialRequirements: normalizeSpecialRequirements(updated.specialRequirements),
      message: 'Booking confirmed successfully.',
    });
  } catch (error: any) {
    if (error instanceof WorkflowError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    console.error('Approve error:', error);
    res.status(500).json({ error: 'Failed to approve booking.' });
  }
});

// IQAC Only: Reject Booking
router.patch('/:id/reject', authenticate, requireIqacApprover, apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { rejectionReason, adminNotes } = req.body;

    const updated = await executeRejectBooking({
      bookingId: id,
      actorUserId: req.user!.id,
      rejectionReason,
      adminNotes,
    });

    res.json({
      ...updated,
      message: 'Booking request rejected.',
    });
  } catch (error: any) {
    if (error instanceof WorkflowError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Failed to reject booking.' });
  }
});

// Cancel Booking (User can cancel their own pending/approved, Admin can cancel any)
router.patch('/:id/cancel', authenticate, apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { reason, adminNotes } = req.body;
    const effectiveReason = reason || adminNotes || 'Booking reservation cancelled upon request.';

    const existing = await prisma.booking.findUnique({ where: { id }, include: { hall: true } });
    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (isBookingDatePast(existing.bookingDate, existing.endDate)) {
      res.status(400).json({ error: 'Action Blocked: Cannot cancel a past event. Historical bookings are permanently frozen.' });
      return;
    }

    const isIqac = isIqacApprover(req.user);
    if (!isIqac && existing.userId !== req.user!.id) {
      res.status(403).json({ error: 'Unauthorized to cancel this booking. Only the requester or IQAC can cancel.' });
      return;
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        adminNotes: adminNotes !== undefined ? adminNotes : (reason ? `Cancelled: ${reason}` : existing.adminNotes),
      },
      include: { hall: true, department: true, user: true },
    });

    await logActivity(
      req.user!.id,
      'CANCEL_BOOKING',
      'BOOKING',
      id,
      `Booking ${existing.bookingId} for ${existing.hall.name} was cancelled by ${req.user!.name}.`
    );

    if (isIqac && existing.userId !== req.user!.id) {
      await createNotification(
        existing.userId,
        'Booking Cancelled',
        `Your booking ${existing.bookingId} on ${existing.bookingDate} has been cancelled by administration. Reason: ${effectiveReason}`,
        'ALERT'
      );
    }

    // Trigger Outbound Cancellation Email Notification with Attached Cancellation Slip
    sendBookingNotificationEmail({
      to: updated.email || updated.user?.email,
      facultyEmail: updated.user?.email,
      recipientName: updated.coordinatorName || updated.requestedBy || updated.user?.name,
      bookingId: updated.bookingId,
      eventName: updated.eventName,
      hallName: updated.hall.name,
      hallLocation: updated.hall.location,
      departmentName: updated.department?.name,
      bookingDate: updated.bookingDate,
      endDate: updated.endDate,
      timeSlot: `${updated.startTime} - ${updated.endTime}`,
      startTime: updated.startTime,
      endTime: updated.endTime,
      bookingType: updated.bookingType,
      status: 'CANCELLED',
      rejectionReason: effectiveReason,
      coordinatorName: updated.coordinatorName || updated.requestedBy,
      contactNumber: updated.contactNumber,
      email: updated.email,
      participantCount: updated.participantCount,
      guestCount: updated.guestCount ?? 0,
      stageSeatingCount: updated.stageSeatingCount ?? 0,
      mementoCount: updated.mementoCount ?? 0,
      purpose: updated.purpose,
      description: updated.description || undefined,
      specialRequirements: updated.specialRequirements || undefined,
      adminNotes: updated.adminNotes || undefined,
    }).catch(err => console.error('Cancellation email error:', err));

    res.json({
      ...updated,
      message: 'Booking cancelled successfully. The hall is now available for other reservations.',
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to cancel booking.' });
  }
});

// IQAC Only: Revert Booking back to Pending Review
router.patch('/:id/pending', authenticate, requireIqacApprover, apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { adminNotes } = req.body;

    const existing = await prisma.booking.findUnique({
      where: { id },
      include: { hall: true, user: true, department: true },
    });
    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (isBookingDatePast(existing.bookingDate, existing.endDate)) {
      res.status(400).json({ error: 'Action Blocked: Cannot move a past event to pending review. Historical records are permanently frozen.' });
      return;
    }

    const previousStatus = existing.status;
    if (previousStatus === 'PENDING') {
      res.status(400).json({ error: 'Booking is already in Pending Review status.' });
      return;
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: {
        status: 'PENDING',
        approvedById: null,
        approvedAt: null,
        rejectionReason: null,
        adminNotes: adminNotes !== undefined ? adminNotes : existing.adminNotes,
      },
      include: { hall: true, department: true, user: true },
    });

    await logActivity(
      req.user!.id,
      'REVERT_TO_PENDING',
      'BOOKING',
      id,
      `Reverted booking ${existing.bookingId} (${existing.eventName}) from ${previousStatus} to PENDING`
    );

    await createNotification(
      existing.userId,
      'Booking Status Moved to Pending Review',
      `Your booking request ${existing.bookingId} for ${existing.hall.name} on ${existing.bookingDate} has been placed back in Pending Review for administrative re-evaluation.`,
      'INFO'
    );

    // Outbound email notification
    sendBookingNotificationEmail({
      bookingDbId: updated.id,
      to: updated.email || updated.user?.email,
      facultyEmail: updated.user?.email,
      recipientName: updated.coordinatorName || updated.requestedBy || updated.user?.name,
      bookingId: updated.bookingId,
      eventName: updated.eventName,
      hallName: updated.hall.name,
      hallLocation: updated.hall.location,
      departmentName: updated.department?.name,
      bookingDate: updated.bookingDate,
      endDate: updated.endDate,
      timeSlot: `${updated.startTime} - ${updated.endTime}`,
      startTime: updated.startTime,
      endTime: updated.endTime,
      bookingType: updated.bookingType,
      status: 'PENDING',
      coordinatorName: updated.coordinatorName || updated.requestedBy,
      contactNumber: updated.contactNumber,
      email: updated.email,
      participantCount: updated.participantCount,
      guestCount: updated.guestCount ?? 0,
      stageSeatingCount: updated.stageSeatingCount ?? 0,
      mementoCount: updated.mementoCount ?? 0,
      purpose: updated.purpose,
      description: updated.description || undefined,
      specialRequirements: updated.specialRequirements || undefined,
      adminNotes: updated.adminNotes || 'Reverted back to Pending Review by campus administration.',
    }).catch((err) => console.error('Pending status email notification error:', err));

    res.json({
      ...updated,
      message: 'Booking successfully reverted back to Pending Review status.',
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to revert booking to pending review.' });
  }
});

// IQAC Only: Update Admin Notice / Notes for Faculty
router.patch('/:id/notes', authenticate, requireIqacApprover, apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { adminNotes } = req.body;

    const existing = await prisma.booking.findUnique({ where: { id }, include: { hall: true } });
    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (isBookingDatePast(existing.bookingDate, existing.endDate)) {
      res.status(400).json({ error: 'Action Blocked: Cannot modify notices for past events. Historical records are permanently frozen.' });
      return;
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: {
        adminNotes: adminNotes !== undefined ? adminNotes : existing.adminNotes,
      },
      include: { hall: true, department: true },
    });

    await logActivity(
      req.user!.id,
      'UPDATE_BOOKING_NOTES',
      'BOOKING',
      id,
      `Updated admin notice on booking ${existing.bookingId}`
    );

    if (adminNotes && existing.userId !== req.user!.id) {
      await createNotification(
        existing.userId,
        'Admin Notice on your Booking',
        `Admin notice for booking ${existing.bookingId} (${existing.hall.name}): "${adminNotes}"`,
        'INFO'
      );
    }

    res.json({
      ...updated,
      specialRequirements: normalizeSpecialRequirements(updated.specialRequirements),
      message: 'Admin notice updated successfully.',
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update admin notes.' });
  }
});

// IQAC Only: Edit Booking details
router.put('/:id', authenticate, requireIqacApprover, apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const {
      hallId,
      eventName,
      description,
      purpose,
      departmentId,
      bookingDate,
      endDate,
      bookingType = 'FULL_DAY',
      startTime = '09:00',
      endTime = '17:00',
      participantCount,
      guestCount,
      stageSeatingCount,
      mementoCount,
      coordinatorName,
      contactNumber,
      email,
      specialRequirements,
      adminNotes,
      status,
    } = req.body;

    const existing = await prisma.booking.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (isBookingDatePast(existing.bookingDate, existing.endDate)) {
      res.status(400).json({ error: 'Action Blocked: This booking event date has already passed. Historical records are permanently frozen.' });
      return;
    }

    const targetDate = bookingDate || existing.bookingDate;
    const targetEnd = endDate !== undefined ? endDate : existing.endDate;
    const effectiveEnd = targetEnd && targetEnd >= targetDate ? targetEnd : targetDate;
    const targetHallId = hallId || existing.hallId;
    const targetStatus = status || existing.status;

    // Strict validation
    if (!isValidStrictIsoDate(targetDate)) {
      res.status(400).json({ error: 'Invalid booking date. Please provide a real calendar date in YYYY-MM-DD format.' });
      return;
    }

    if (targetEnd) {
      if (!isValidStrictIsoDate(targetEnd)) {
        res.status(400).json({ error: 'Invalid end date. Please provide a real calendar date in YYYY-MM-DD format.' });
        return;
      }
      if (targetEnd < targetDate) {
        res.status(400).json({ error: 'End date cannot be earlier than booking date.' });
        return;
      }
    }

    if (!isValidStrictTime(startTime) || !isValidStrictTime(endTime)) {
      res.status(400).json({ error: 'Invalid time format. Expected 24-hour time HH:mm (hours 00-23, minutes 00-59).' });
      return;
    }

    if (startTime >= endTime) {
      res.status(400).json({ error: 'Start time must be strictly before end time.' });
      return;
    }

    let pCount = existing.participantCount;
    if (participantCount !== undefined) {
      const pCountStr = String(participantCount).trim();
      if (!/^\d+$/.test(pCountStr)) {
        res.status(400).json({ error: 'Participant count must be a positive integer.' });
        return;
      }
      pCount = parseInt(pCountStr, 10);
      if (pCount <= 0 || pCount > 2000) {
        res.status(400).json({ error: 'Participant count must be between 1 and 2000.' });
        return;
      }
    }

    let gCount = existing.guestCount;
    if (guestCount !== undefined) {
      gCount = Math.max(0, parseInt(String(guestCount), 10) || 0);
    }

    let sCount = existing.stageSeatingCount;
    if (stageSeatingCount !== undefined) {
      sCount = Math.max(0, parseInt(String(stageSeatingCount), 10) || 0);
    }

    let mCount = existing.mementoCount;
    if (mementoCount !== undefined) {
      mCount = Math.max(0, parseInt(String(mementoCount), 10) || 0);
    }

    const updated = await prisma.$transaction(async (tx) => {
      // Re-evaluate conflict if status is APPROVED or changing to APPROVED
      if (targetStatus === 'APPROVED') {
        const holidaySetting = await tx.systemSetting.findUnique({ where: { key: 'allowHolidayBookings' } });
        const allowHolidays = holidaySetting?.value === 'true';

        const conflict = await checkBookingConflict(
          tx,
          targetHallId,
          targetDate,
          effectiveEnd,
          startTime,
          endTime,
          {
            excludeBookingId: id,
            allowHolidayBookings: allowHolidays,
          }
        );

        if (conflict.hasConflict) {
          throw new Error(`CONFLICT: ${conflict.reason}`);
        }
      }

      return await tx.booking.update({
        where: { id },
        data: {
          hallId: targetHallId,
          eventName: eventName !== undefined ? eventName : existing.eventName,
          description: description !== undefined ? description : existing.description,
          purpose: purpose !== undefined ? purpose : existing.purpose,
          departmentId: departmentId !== undefined ? (departmentId || null) : existing.departmentId,
          bookingDate: targetDate,
          endDate: effectiveEnd !== targetDate ? effectiveEnd : null,
          bookingType,
          startTime,
          endTime,
          participantCount: pCount,
          guestCount: gCount,
          stageSeatingCount: sCount,
          mementoCount: mCount,
          coordinatorName: coordinatorName !== undefined ? coordinatorName : existing.coordinatorName,
          contactNumber: contactNumber !== undefined ? contactNumber : existing.contactNumber,
          email: email !== undefined ? email : existing.email,
          specialRequirements: specialRequirements !== undefined
            ? JSON.stringify(normalizeSpecialRequirements(specialRequirements))
            : existing.specialRequirements,
          adminNotes: adminNotes !== undefined ? adminNotes : existing.adminNotes,
          status: targetStatus,
          approvedById: (targetStatus === 'APPROVED' && !existing.approvedById) ? req.user!.id : existing.approvedById,
          approvedAt: (targetStatus === 'APPROVED' && !existing.approvedAt) ? new Date() : existing.approvedAt,
        },
        include: { hall: true, department: true },
      });
    });

    await logActivity(req.user!.id, 'EDIT_BOOKING', 'BOOKING', id, `Updated booking ${existing.bookingId}`);

    res.json({
      ...updated,
      specialRequirements: normalizeSpecialRequirements(updated.specialRequirements),
    });
  } catch (error: any) {
    if (error.message && error.message.startsWith('CONFLICT:')) {
      res.status(409).json({ error: error.message.replace('CONFLICT:', '').trim() });
      return;
    }
    console.error('Edit booking error:', error);
    res.status(500).json({ error: 'Failed to update booking.' });
  }
});

// IQAC Only: Delete Booking permanently
router.delete('/:id', authenticate, requireIqacApprover, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const existing = await prisma.booking.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (isBookingDatePast(existing.bookingDate, existing.endDate)) {
      res.status(400).json({ error: 'Action Blocked: Cannot delete a past event. Historical records are permanently frozen.' });
      return;
    }

    await prisma.booking.delete({ where: { id } });
    await logActivity(req.user!.id, 'DELETE_BOOKING', 'BOOKING', id, `Deleted booking record ${existing.bookingId}`);

    res.json({ message: `Booking ${existing.bookingId} deleted permanently.` });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete booking.' });
  }
});

export default router;
