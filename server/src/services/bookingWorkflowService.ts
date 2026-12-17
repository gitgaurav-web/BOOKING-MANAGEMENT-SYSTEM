import { prisma } from '../prisma';
import { logActivity, createNotification } from '../utils/helpers';
import { isBookingDatePast } from '../routes/bookings';
import { checkBookingConflict } from '../routes/bookings';
import { sendBookingNotificationEmail } from '../utils/emailService';

export class WorkflowError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export async function resolveIqacActorUserId(preferredEmail?: string): Promise<string> {
  const cleanEmail = (preferredEmail || 'iqac@sairamce.edu.in').trim().toLowerCase();
  const preferred = await prisma.user.findUnique({
    where: { email: cleanEmail },
    select: { id: true, role: true, status: true },
  });
  if (preferred && preferred.role === 'SUPER_ADMIN' && preferred.status === 'ACTIVE') {
    return preferred.id;
  }

  const iqacUser = await prisma.user.findFirst({
    where: { role: 'SUPER_ADMIN', status: 'ACTIVE' },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });
  if (!iqacUser) {
    throw new WorkflowError(403, 'No active IQAC Super Admin account found to authorize action.');
  }
  return iqacUser.id;
}

export async function executeApproveBooking(params: {
  bookingId: string;
  actorUserId: string;
  adminNotes?: string;
  requirePending?: boolean;
}) {
  const { bookingId, actorUserId, adminNotes, requirePending = false } = params;

  const existing = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { hall: true },
  });

  if (!existing) {
    throw new WorkflowError(404, 'Booking not found.');
  }

  if (requirePending && existing.status !== 'PENDING') {
    throw new WorkflowError(409, `This booking request has already been ${existing.status}.`);
  }

  if (isBookingDatePast(existing.bookingDate, existing.endDate)) {
    throw new WorkflowError(
      400,
      'Action Blocked: This booking event date has already passed. Historical records are permanently frozen.'
    );
  }

  let updated;
  try {
    updated = await prisma.$transaction(async (tx) => {
      const holidaySetting = await tx.systemSetting.findUnique({ where: { key: 'allowHolidayBookings' } });
      const allowHolidays = holidaySetting?.value === 'true';

      const conflict = await checkBookingConflict(
        tx,
        existing.hallId,
        existing.bookingDate,
        existing.endDate || existing.bookingDate,
        existing.startTime,
        existing.endTime,
        {
          excludeBookingId: existing.id,
          allowHolidayBookings: allowHolidays,
        }
      );

      if (conflict.hasConflict) {
        throw new Error(`CONFLICT: ${conflict.reason}`);
      }

      return await tx.booking.update({
        where: { id: bookingId },
        data: {
          status: 'APPROVED',
          approvedById: actorUserId,
          approvedAt: new Date(),
          adminNotes: adminNotes || existing.adminNotes,
        },
        include: { hall: true, department: true, user: true },
      });
    });
  } catch (err: any) {
    if (err?.message && err.message.startsWith('CONFLICT:')) {
      throw new WorkflowError(409, err.message.replace('CONFLICT:', '').trim());
    }
    throw err;
  }

  await logActivity(
    actorUserId,
    'APPROVE_BOOKING',
    'BOOKING',
    bookingId,
    `Approved booking ${existing.bookingId} for ${existing.hall.name} on ${existing.bookingDate}.`
  );

  await createNotification(
    existing.userId,
    'Booking Request Approved!',
    `Great news! Your booking request ${existing.bookingId} for ${existing.hall.name} on ${existing.bookingDate} has been confirmed.`,
    'SUCCESS'
  );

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
    status: 'APPROVED',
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
  }).catch((err) => console.error('Approval email error:', err));

  return updated;
}

export async function executeRejectBooking(params: {
  bookingId: string;
  actorUserId: string;
  rejectionReason?: string;
  adminNotes?: string;
  requirePending?: boolean;
}) {
  const { bookingId, actorUserId, rejectionReason, adminNotes, requirePending = false } = params;

  const existing = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { hall: true },
  });

  if (!existing) {
    throw new WorkflowError(404, 'Booking not found.');
  }

  if (requirePending && existing.status !== 'PENDING') {
    throw new WorkflowError(409, `This booking request has already been ${existing.status}.`);
  }

  if (isBookingDatePast(existing.bookingDate, existing.endDate)) {
    throw new WorkflowError(
      400,
      'Action Blocked: This booking event date has already passed. Historical records are permanently frozen.'
    );
  }

  const finalReason = (rejectionReason || '').trim() || 'Request rejected by IQAC administration.';

  const updated = await prisma.booking.update({
    where: { id: bookingId },
    data: {
      status: 'REJECTED',
      rejectionReason: finalReason,
      adminNotes: adminNotes || existing.adminNotes,
    },
    include: { hall: true, department: true, user: true },
  });

  await logActivity(
    actorUserId,
    'REJECT_BOOKING',
    'BOOKING',
    bookingId,
    `Rejected booking ${existing.bookingId}: ${finalReason}`
  );

  await createNotification(
    existing.userId,
    'Booking Request Rejected',
    `Your booking request ${existing.bookingId} for ${existing.hall.name} on ${existing.bookingDate} was not approved. Reason: ${finalReason}`,
    'ALERT'
  );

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
    status: 'REJECTED',
    rejectionReason: finalReason,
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
  }).catch((err) => console.error('Rejection email error:', err));

  return updated;
}
