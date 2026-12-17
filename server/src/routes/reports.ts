import { Router, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { prisma } from '../prisma';
import { authenticate, requireRole, AuthRequest } from '../middleware/auth';
import { getLocalIsoDate, isValidStrictIsoDate } from '../utils/dateValidation';
import { logActivity } from '../utils/helpers';
import { apiMutationRateLimiter } from '../middleware/rateLimiter';

import {
  archiveBookingsToGoogleDrive,
  buildBookingsArchiveCsv,
  collectStorageInventory,
  estimateBookingsAttachmentBytes,
  formatBytes,
  isDriveArchiveConfigured,
  NEON_FREE_QUOTA_BYTES,
  pingDriveArchiveBridge,
  purgeBookingsAndFiles,
  sanitizeCsvCell,
} from '../services/driveArchiveService';
import { getUploadDirectory } from './upload';

const router = Router();

// GET /api/reports/summary
router.get('/summary', authenticate, requireRole('COO', 'ADMIN', 'SUPER_ADMIN'), async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const today = getLocalIsoDate();

    // Counts
    const totalHalls = await prisma.hall.count();
    const pendingBookings = await prisma.booking.count({ where: { status: 'PENDING' } });
    const approvedBookings = await prisma.booking.count({ where: { status: 'APPROVED' } });
    const rejectedBookings = await prisma.booking.count({ where: { status: 'REJECTED' } });
    const cancelledBookings = await prisma.booking.count({ where: { status: 'CANCELLED' } });
    const blockedDatesCount = await prisma.blockedDate.count();
    const maintenanceCount = await prisma.maintenance.count();

    // Today status (accounting for multi-day ranges)
    const activeTodayBookings = await prisma.booking.findMany({
      where: {
        status: 'APPROVED',
        bookingDate: { lte: today },
      },
      select: { hallId: true, bookingDate: true, endDate: true },
    });

    const activeHallsToday = new Set<string>();
    for (const b of activeTodayBookings) {
      const bEnd = b.endDate || b.bookingDate;
      if (bEnd >= today) {
        activeHallsToday.add(b.hallId);
      }
    }

    const bookedToday = activeHallsToday.size;
    const availableToday = Math.max(0, totalHalls - bookedToday);

    // Upcoming bookings (including multi-day bookings ongoing or future)
    const allApprovedBookings = await prisma.booking.findMany({
      where: { status: 'APPROVED' },
      select: { bookingDate: true, endDate: true },
    });
    const upcomingBookings = allApprovedBookings.filter(b => (b.endDate || b.bookingDate) >= today).length;

    // Hall usage stats with actual utilized hours
    const halls = await prisma.hall.findMany();
    const hallUsage = await Promise.all(
      halls.map(async (h) => {
        const bookings = await prisma.booking.findMany({
          where: { hallId: h.id, status: 'APPROVED' },
          select: { bookingDate: true, endDate: true, startTime: true, endTime: true, bookingType: true },
        });

        let totalHours = 0;
        for (const b of bookings) {
          const bEnd = b.endDate || b.bookingDate;
          if (b.bookingDate !== bEnd) {
            const startD = new Date(b.bookingDate).getTime();
            const endD = new Date(bEnd).getTime();
            const days = Math.max(1, Math.round((endD - startD) / (1000 * 3600 * 24)) + 1);
            totalHours += days * 8;
          } else if (b.bookingType === 'FULL_DAY') {
            totalHours += 8;
          } else {
            const [sh, sm] = b.startTime.split(':').map(Number);
            const [eh, em] = b.endTime.split(':').map(Number);
            const duration = (eh * 60 + em - (sh * 60 + sm)) / 60;
            totalHours += Math.max(0, duration);
          }
        }

        return {
          id: h.id,
          name: h.name,
          bookingsCount: bookings.length,
          totalHours: Math.round(totalHours * 10) / 10,
        };
      })
    );

    // Department-wise bookings
    const departments = await prisma.department.findMany();
    const deptUsage = await Promise.all(
      departments.map(async (d) => {
        const count = await prisma.booking.count({
          where: { departmentId: d.id, status: 'APPROVED' },
        });
        return {
          id: d.id,
          name: d.name,
          code: d.code,
          bookingsCount: count,
        };
      })
    );

    // Monthly bookings distribution (Sample / Aggregate)
    const allApproved = await prisma.booking.findMany({
      where: { status: 'APPROVED' },
      select: { bookingDate: true, hall: { select: { name: true } } },
    });

    const monthlyMap: Record<string, { month: string; seminarHall: number; avHall: number; total: number }> = {};
    for (const b of allApproved) {
      const monthKey = b.bookingDate.substring(0, 7); // YYYY-MM
      if (!monthlyMap[monthKey]) {
        monthlyMap[monthKey] = { month: monthKey, seminarHall: 0, avHall: 0, total: 0 };
      }
      monthlyMap[monthKey].total += 1;
      if (b.hall.name.toLowerCase().includes('seminar')) {
        monthlyMap[monthKey].seminarHall += 1;
      } else {
        monthlyMap[monthKey].avHall += 1;
      }
    }

    const monthlyTrends = Object.values(monthlyMap).sort((a, b) => a.month.localeCompare(b.month));

    res.json({
      metrics: {
        totalHalls,
        availableToday,
        bookedToday,
        pendingBookings,
        upcomingBookings,
        blockedDatesCount,
        cancelledBookings,
        rejectedBookings,
        approvedBookings,
        maintenanceCount,
      },
      hallUsage,
      deptUsage: deptUsage.filter(d => d.bookingsCount > 0),
      monthlyTrends,
      statusDistribution: [
        { name: 'Approved', count: approvedBookings, color: '#10B981' },
        { name: 'Pending', count: pendingBookings, color: '#F59E0B' },
        { name: 'Cancelled', count: cancelledBookings, color: '#EF4444' },
        { name: 'Rejected', count: rejectedBookings, color: '#6B7280' },
      ],
    });
  } catch (error) {
    console.error('Reports summary error:', error);
    res.status(500).json({ error: 'Failed to generate report summary.' });
  }
});

// GET /api/reports/export-csv
router.get('/export-csv', authenticate, requireRole('COO', 'ADMIN', 'SUPER_ADMIN'), async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const bookings = await prisma.booking.findMany({
      include: { hall: true, department: true },
      orderBy: { bookingDate: 'desc' },
    });

    const headers = [
      'Booking ID',
      'Hall',
      'Event Name',
      'Booking Date',
      'Time Slot',
      'Booking Type',
      'Department',
      'Requested By',
      'Contact',
      'Email',
      'Status',
      'Created At',
    ];

    const rows = bookings.map(b => [
      sanitizeCsvCell(b.bookingId),
      sanitizeCsvCell(b.hall.name),
      sanitizeCsvCell(b.eventName),
      sanitizeCsvCell(b.bookingDate),
      sanitizeCsvCell(`${b.startTime} - ${b.endTime}`),
      sanitizeCsvCell(b.bookingType),
      sanitizeCsvCell(b.department?.name || 'N/A'),
      sanitizeCsvCell(b.requestedBy),
      sanitizeCsvCell(b.contactNumber),
      sanitizeCsvCell(b.email),
      sanitizeCsvCell(b.status),
      sanitizeCsvCell(b.createdAt.toISOString()),
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="facility_bookings_report.csv"');
    res.status(200).send(csvContent);
  } catch (error) {
    res.status(500).json({ error: 'Failed to export CSV.' });
  }
});

// GET /api/reports/storage-metrics (Super Admin Only)
router.get('/storage-metrics', authenticate, requireRole('SUPER_ADMIN'), async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const totalBookings = await prisma.booking.count();
    const oldestBooking = await prisma.booking.findFirst({
      orderBy: { bookingDate: 'asc' },
      select: { bookingDate: true },
    });
    const newestBooking = await prisma.booking.findFirst({
      orderBy: { bookingDate: 'desc' },
      select: { bookingDate: true },
    });

    const [pendingCount, approvedCount, rejectedCount, cancelledCount] = await Promise.all([
      prisma.booking.count({ where: { status: 'PENDING' } }),
      prisma.booking.count({ where: { status: 'APPROVED' } }),
      prisma.booking.count({ where: { status: 'REJECTED' } }),
      prisma.booking.count({ where: { status: 'CANCELLED' } }),
    ]);

    // Inspect combined Neon DB + disk upload storage accurately
    const inventory = await collectStorageInventory();
    const usagePercent = Math.min(
      100,
      Math.round((inventory.totalBytes / NEON_FREE_QUOTA_BYTES) * 1000) / 10
    );

    res.json({
      totalBookings,
      oldestBookingDate: oldestBooking?.bookingDate || null,
      newestBookingDate: newestBooking?.bookingDate || null,
      statusBreakdown: {
        pending: pendingCount,
        approved: approvedCount,
        rejected: rejectedCount,
        cancelled: cancelledCount,
      },
      storage: {
        totalFiles: inventory.totalFiles,
        totalBytes: inventory.totalBytes,
        formattedSize: formatBytes(inventory.totalBytes),
        orphanFilesCount: inventory.orphanFilesCount,
        orphanBytes: inventory.orphanBytes,
        formattedOrphanSize: formatBytes(inventory.orphanBytes),
        quotaBytes: NEON_FREE_QUOTA_BYTES,
        formattedQuota: formatBytes(NEON_FREE_QUOTA_BYTES),
        usagePercent,
      },
      driveConfigured: isDriveArchiveConfigured(),
    });
  } catch (error) {
    console.error('Storage metrics error:', error);
    res.status(500).json({ error: 'Failed to retrieve storage metrics.' });
  }
});

// GET /api/reports/range-preview (Super Admin Only)
router.get('/range-preview', authenticate, requireRole('SUPER_ADMIN'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { startDate, endDate, status } = req.query as { startDate?: string; endDate?: string; status?: string };

    const filterWhere: any = {};
    if (startDate && isValidStrictIsoDate(startDate)) {
      filterWhere.bookingDate = { ...(filterWhere.bookingDate || {}), gte: startDate };
    }
    if (endDate && isValidStrictIsoDate(endDate)) {
      filterWhere.bookingDate = { ...(filterWhere.bookingDate || {}), lte: endDate };
    }
    if (status && status !== 'ALL') {
      filterWhere.status = status;
    }

    const count = await prisma.booking.count({ where: filterWhere });
    const bookingsWithAttachments = await prisma.booking.findMany({
      where: {
        ...filterWhere,
        attachmentUrl: { not: null },
      },
      select: {
        id: true,
        bookingId: true,
        attachmentUrl: true,
      },
    });

    const estimatedBytes = await estimateBookingsAttachmentBytes(bookingsWithAttachments);

    const samples = await prisma.booking.findMany({
      where: filterWhere,
      take: 5,
      orderBy: { bookingDate: 'desc' },
      select: {
        bookingId: true,
        eventName: true,
        bookingDate: true,
        status: true,
        requestedBy: true,
        attachmentUrl: true,
      },
    });

    res.json({
      matchingCount: count,
      withAttachmentsCount: bookingsWithAttachments.length,
      estimatedBytes,
      formattedEstimatedSize: formatBytes(estimatedBytes),
      samples,
    });
  } catch (error) {
    console.error('Range preview error:', error);
    res.status(500).json({ error: 'Failed to preview range.' });
  }
});

// GET /api/reports/export-range (Super Admin Only)
router.get('/export-range', authenticate, requireRole('SUPER_ADMIN'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { startDate, endDate, status, format = 'csv' } = req.query as {
      startDate?: string;
      endDate?: string;
      status?: string;
      format?: string;
    };

    const filterWhere: any = {};
    if (startDate && isValidStrictIsoDate(startDate)) {
      filterWhere.bookingDate = { ...(filterWhere.bookingDate || {}), gte: startDate };
    }
    if (endDate && isValidStrictIsoDate(endDate)) {
      filterWhere.bookingDate = { ...(filterWhere.bookingDate || {}), lte: endDate };
    }
    if (status && status !== 'ALL') {
      filterWhere.status = status;
    }

    const bookings = await prisma.booking.findMany({
      where: filterWhere,
      include: {
        hall: { select: { name: true, code: true } },
        department: { select: { name: true, code: true } },
        user: { select: { name: true, email: true, phone: true } },
      },
      orderBy: { bookingDate: 'desc' },
    });

    const fileDateSuffix = `${startDate || 'start'}_to_${endDate || 'end'}`;

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="facility_bookings_archive_${fileDateSuffix}.json"`
      );
      res.status(200).send(JSON.stringify(bookings, null, 2));
      return;
    }

    const csvContent = buildBookingsArchiveCsv(bookings);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="facility_bookings_archive_${fileDateSuffix}.csv"`
    );
    res.status(200).send(csvContent);
  } catch (error) {
    console.error('Export range error:', error);
    res.status(500).json({ error: 'Failed to export booking archives.' });
  }
});

// POST /api/reports/purge-range (Super Admin Only - Safe Hard Deletion)
router.post('/purge-range', authenticate, requireRole('SUPER_ADMIN'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { startDate, endDate, status, confirmationKeyword } = req.body || {};

    if (confirmationKeyword !== 'DELETE-CONFIRMED') {
      res.status(400).json({
        error: 'Security verification failed: You must type DELETE-CONFIRMED exactly to execute data purge.',
      });
      return;
    }

    if (!startDate || !isValidStrictIsoDate(startDate) || !endDate || !isValidStrictIsoDate(endDate)) {
      res.status(400).json({
        error: 'Invalid date parameters. Both startDate and endDate must be valid YYYY-MM-DD dates.',
      });
      return;
    }

    if (startDate > endDate) {
      res.status(400).json({
        error: 'Start date cannot be after end date.',
      });
      return;
    }

    const filterWhere: any = {
      bookingDate: {
        gte: startDate,
        lte: endDate,
      },
    };
    if (status && status !== 'ALL') {
      filterWhere.status = status;
    }

    // 1. Fetch matching bookings to identify attachments
    const matchingBookings = await prisma.booking.findMany({
      where: filterWhere,
      select: {
        id: true,
        bookingId: true,
        attachmentUrl: true,
      },
    });

    if (matchingBookings.length === 0) {
      res.status(404).json({
        error: 'No bookings found matching the selected date range and criteria to purge.',
      });
      return;
    }

    // 2. Delete physical/DB files and database records atomically
    const { deletedCount, deletedFilesCount, freedBytes } = await purgeBookingsAndFiles(
      matchingBookings,
      filterWhere
    );

    // 3. Audit Log
    await logActivity(
      req.user?.id || null,
      'DATA_PURGE',
      'BOOKING_ARCHIVE',
      null,
      `Super Admin purged ${deletedCount} bookings (${startDate} to ${endDate}, filter: ${status || 'ALL'}). Cleaned ${deletedFilesCount} documents (${formatBytes(freedBytes)} storage freed).`
    );

    res.json({
      success: true,
      deletedCount,
      deletedFilesCount,
      freedBytes,
      formattedFreedBytes: formatBytes(freedBytes),
      message: `Successfully purged ${deletedCount} bookings and cleaned up ${deletedFilesCount} associated files (${formatBytes(freedBytes)} freed).`,
    });
  } catch (error: any) {
    console.error('Purge range error:', error);
    res.status(500).json({ error: error.message || 'Failed to purge booking archives.' });
  }
});

// GET /api/reports/drive-status (Super Admin Only - Check Google Drive bridge connectivity)
router.get('/drive-status', authenticate, requireRole('SUPER_ADMIN'), async (_req: AuthRequest, res: Response): Promise<void> => {
  const status = await pingDriveArchiveBridge();
  res.json({
    configured: isDriveArchiveConfigured(),
    ...status,
  });
});

// POST /api/reports/archive-to-drive (Super Admin Only - Save CSV, JSON & Letters to Google Drive, then optionally delete from DB)
router.post('/archive-to-drive', authenticate, requireRole('SUPER_ADMIN'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { startDate, endDate, status = 'ALL', deleteAfterArchive = true } = req.body || {};

    if (!startDate || !isValidStrictIsoDate(startDate) || !endDate || !isValidStrictIsoDate(endDate)) {
      res.status(400).json({
        error: 'Invalid date parameters. Both startDate and endDate must be valid YYYY-MM-DD dates.',
      });
      return;
    }

    if (startDate > endDate) {
      res.status(400).json({
        error: 'Start date cannot be after end date.',
      });
      return;
    }

    if (!isDriveArchiveConfigured()) {
      res.status(503).json({
        error:
          'Google Drive archive bridge is not configured on this server (DRIVE_WEBHOOK_URL missing). Please complete the Drive Apps Script setup first.',
      });
      return;
    }

    const filterWhere: Record<string, any> = {
      bookingDate: {
        gte: startDate,
        lte: endDate,
      },
    };
    if (status && status !== 'ALL') {
      filterWhere.status = status;
    }

    const bookings = await prisma.booking.findMany({
      where: filterWhere,
      include: {
        hall: { select: { name: true, code: true } },
        department: { select: { name: true, code: true } },
        user: { select: { name: true, email: true, phone: true } },
      },
      orderBy: { bookingDate: 'desc' },
    });

    if (bookings.length === 0) {
      res.status(404).json({
        error: 'No bookings found in this selected range to archive to Google Drive.',
      });
      return;
    }

    // Step 1: Upload complete CSV, JSON, summary & every attached PDF/JPG to Google Drive first.
    // Throws immediately on any failure so DB records stay 100% untouched if backup fails.
    const driveResult = await archiveBookingsToGoogleDrive({
      bookings,
      startDate,
      endDate,
      statusFilter: status || 'ALL',
      operatorEmail: req.user?.email || 'iqac@sairamce.edu.in',
    });

    // Step 2: ONLY after 100% verified Drive backup, remove archived records & attachments from DB if requested.
    let deletedCount = 0;
    let deletedFilesCount = 0;
    let freedBytes = 0;

    if (deleteAfterArchive !== false) {
      const purgeRes = await purgeBookingsAndFiles(
        bookings.map((b) => ({
          id: b.id,
          bookingId: b.bookingId,
          attachmentUrl: b.attachmentUrl,
        })),
        filterWhere
      );
      deletedCount = purgeRes.deletedCount;
      deletedFilesCount = purgeRes.deletedFilesCount;
      freedBytes = purgeRes.freedBytes;
    }

    await logActivity(
      req.user?.id || null,
      deleteAfterArchive !== false ? 'DRIVE_ARCHIVE_AND_PURGE' : 'DRIVE_ARCHIVE_BACKUP',
      'BOOKING_ARCHIVE',
      null,
      `IQAC archived ${bookings.length} bookings (${startDate} to ${endDate}, filter: ${status || 'ALL'}) and ${driveResult.uploadedDocumentsCount} permission letters to Google Drive folder "${driveResult.folderName}" (${driveResult.folderUrl}).${
        deleteAfterArchive !== false
          ? ` Freed ${formatBytes(freedBytes)} (${deletedCount} bookings, ${deletedFilesCount} stored files removed from database).`
          : ' Database records kept intact.'
      }`
    );

    res.json({
      success: true,
      driveFolderUrl: driveResult.folderUrl,
      driveFolderName: driveResult.folderName,
      archivedBookingsCount: bookings.length,
      uploadedDocumentsCount: driveResult.uploadedDocumentsCount,
      missingAttachmentsCount: driveResult.missingAttachmentsCount,
      deletedCount,
      deletedFilesCount,
      freedBytes,
      formattedFreedBytes: formatBytes(freedBytes),
      message:
        deleteAfterArchive !== false
          ? `Saved ${bookings.length} bookings + ${driveResult.uploadedDocumentsCount} documents safely to Google Drive (${driveResult.folderName}) and freed ${formatBytes(freedBytes)} from database!`
          : `Saved ${bookings.length} bookings + ${driveResult.uploadedDocumentsCount} documents to Google Drive (${driveResult.folderName}).`,
    });
  } catch (error: any) {
    console.error('Archive to Google Drive error:', error);
    res.status(500).json({
      error:
        error?.message ||
        'Google Drive archive failed. No records were deleted from the database.',
    });
  }
});

// POST /api/reports/purge-orphans (Super Admin Only - Clean unreferenced uploads)
router.post('/purge-orphans', authenticate, requireRole('SUPER_ADMIN'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { confirmationKeyword } = req.body || {};

    if (confirmationKeyword !== 'DELETE-CONFIRMED') {
      res.status(400).json({
        error: 'Security verification failed: You must type DELETE-CONFIRMED to clean orphan files.',
      });
      return;
    }

    const inventory = await collectStorageInventory();
    const uploadDir = getUploadDirectory();
    let deletedOrphanCount = 0;
    let freedOrphanBytes = 0;
    const deletedNames = new Set<string>();

    for (const entry of inventory.orphanDiskFilenames) {
      try {
        const fullPath = path.join(uploadDir, entry);
        if (fullPath.startsWith(uploadDir) && fs.existsSync(fullPath)) {
          const stat = fs.statSync(fullPath);
          if (stat.isFile()) {
            freedOrphanBytes += stat.size;
            fs.unlinkSync(fullPath);
            deletedNames.add(entry);
            deletedOrphanCount++;
          }
        }
      } catch {
        // Skip locked file
      }
    }

    if (inventory.orphanDbFilenames.length > 0) {
      const dbOrphans = await prisma.uploadedFile.findMany({
        where: { filename: { in: inventory.orphanDbFilenames } },
        select: { filename: true, size: true },
      });
      for (const row of dbOrphans) {
        if (!deletedNames.has(row.filename)) {
          freedOrphanBytes += row.size;
          deletedOrphanCount++;
        }
      }
      await prisma.uploadedFile.deleteMany({
        where: { filename: { in: inventory.orphanDbFilenames } },
      });
    }

    await logActivity(
      req.user?.id || null,
      'ORPHAN_PURGE',
      'STORAGE',
      null,
      `Super Admin purged ${deletedOrphanCount} orphan files (${formatBytes(freedOrphanBytes)} storage freed).`
    );

    res.json({
      success: true,
      deletedCount: deletedOrphanCount,
      freedBytes: freedOrphanBytes,
      formattedFreedBytes: formatBytes(freedOrphanBytes),
      message: `Cleaned up ${deletedOrphanCount} orphan files, freeing ${formatBytes(freedOrphanBytes)} of server storage.`,
    });
  } catch (error: any) {
    console.error('Purge orphans error:', error);
    res.status(500).json({ error: error.message || 'Failed to clean orphan storage.' });
  }
});

export default router;
