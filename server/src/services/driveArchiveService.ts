import fs from 'fs';
import path from 'path';
import { prisma } from '../prisma';
import { getUploadDirectory } from '../routes/upload';

export const NEON_FREE_QUOTA_BYTES = 1024 * 1024 * 1024; // 1 GB Neon free tier quota

export interface StorageInventory {
  totalFiles: number;
  totalBytes: number;
  orphanFilesCount: number;
  orphanBytes: number;
  orphanDiskFilenames: string[];
  orphanDbFilenames: string[];
  dbFilesCount: number;
  diskFilesCount: number;
}

export interface PurgedBookingRef {
  id: string;
  bookingId: string;
  attachmentUrl: string | null;
}

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const formulaSafe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

export function formatBytes(bytes: number, decimals = 2): string {
  if (!bytes || bytes <= 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

export function buildBookingsArchiveCsv(bookings: any[]): string {
  const headers = [
    'Booking ID',
    'Event Name',
    'Hall Name',
    'Start Date',
    'End Date',
    'Time Slot',
    'Booking Type',
    'Department',
    'Requested By',
    'Contact Email',
    'Contact Number',
    'Status',
    'Purpose',
    'Participants',
    'VIP Guests',
    'Stage VIP Seating',
    'Mementos',
    'Attachment URL',
    'Admin Notes',
    'Rejection Reason',
    'Created At',
  ];

  const rows = bookings.map((b) => [
    sanitizeCsvCell(b.bookingId),
    sanitizeCsvCell(b.eventName || ''),
    sanitizeCsvCell(b.hall?.name || ''),
    sanitizeCsvCell(b.bookingDate),
    sanitizeCsvCell(b.endDate || b.bookingDate),
    sanitizeCsvCell(`${b.startTime} - ${b.endTime}`),
    sanitizeCsvCell(b.bookingType),
    sanitizeCsvCell(b.department?.name || 'N/A'),
    sanitizeCsvCell(b.requestedBy || ''),
    sanitizeCsvCell(b.email || ''),
    sanitizeCsvCell(b.contactNumber || ''),
    sanitizeCsvCell(b.status),
    sanitizeCsvCell(b.purpose || ''),
    sanitizeCsvCell(b.participantCount || 0),
    sanitizeCsvCell(b.guestCount || 0),
    sanitizeCsvCell(b.stageSeatingCount || 0),
    sanitizeCsvCell(b.mementoCount || 0),
    sanitizeCsvCell(b.attachmentUrl || ''),
    sanitizeCsvCell(b.adminNotes || ''),
    sanitizeCsvCell(b.rejectionReason || ''),
    sanitizeCsvCell(b.createdAt instanceof Date ? b.createdAt.toISOString() : String(b.createdAt || '')),
  ]);

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

function extractFilename(attachmentUrl: string | null | undefined): string | null {
  if (!attachmentUrl) return null;
  const clean = path.basename(attachmentUrl.split('?')[0]);
  return clean || null;
}

/**
 * Computes combined file storage inventory across both Neon DB (UploadedFile)
 * and local disk uploads directory without double-counting shared filenames.
 */
export async function collectStorageInventory(): Promise<StorageInventory> {
  const allBookingsWithAttachment = await prisma.booking.findMany({
    where: { attachmentUrl: { not: null } },
    select: { attachmentUrl: true },
  });

  const activeFilenames = new Set(
    allBookingsWithAttachment.map((b) => extractFilename(b.attachmentUrl)).filter(Boolean) as string[]
  );

  const fileSizeByName = new Map<string, number>();
  const orphanDiskFilenames: string[] = [];
  const orphanDbFilenames: string[] = [];

  const dbFiles = await prisma.uploadedFile.findMany({
    select: { filename: true, size: true },
  });

  for (const row of dbFiles) {
    fileSizeByName.set(row.filename, row.size);
    if (!activeFilenames.has(row.filename)) {
      orphanDbFilenames.push(row.filename);
    }
  }

  let diskFilesCount = 0;
  const uploadDir = getUploadDirectory();
  if (fs.existsSync(uploadDir)) {
    const dirEntries = fs.readdirSync(uploadDir);
    for (const entry of dirEntries) {
      try {
        const fullPath = path.join(uploadDir, entry);
        const stat = fs.statSync(fullPath);
        if (stat.isFile()) {
          diskFilesCount++;
          if (!fileSizeByName.has(entry)) {
            fileSizeByName.set(entry, stat.size);
          }
          if (!activeFilenames.has(entry)) {
            orphanDiskFilenames.push(entry);
          }
        }
      } catch {
        // Ignore transient FS race conditions
      }
    }
  }

  let totalBytes = 0;
  let orphanBytes = 0;
  const orphanUnique = new Set([...orphanDbFilenames, ...orphanDiskFilenames]);

  for (const [filename, size] of fileSizeByName.entries()) {
    totalBytes += size;
    if (orphanUnique.has(filename)) {
      orphanBytes += size;
    }
  }

  return {
    totalFiles: fileSizeByName.size,
    totalBytes,
    orphanFilesCount: orphanUnique.size,
    orphanBytes,
    orphanDiskFilenames,
    orphanDbFilenames,
    dbFilesCount: dbFiles.length,
    diskFilesCount,
  };
}

/**
 * Estimates combined attachment byte size for a set of bookings across DB & disk.
 */
export async function estimateBookingsAttachmentBytes(
  bookingsWithAttachments: { attachmentUrl: string | null }[]
): Promise<number> {
  const filenames = Array.from(
    new Set(bookingsWithAttachments.map((b) => extractFilename(b.attachmentUrl)).filter(Boolean) as string[])
  );
  if (filenames.length === 0) return 0;

  const dbRows = await prisma.uploadedFile.findMany({
    where: { filename: { in: filenames } },
    select: { filename: true, size: true },
  });

  const seenSizes = new Map<string, number>();
  for (const row of dbRows) {
    seenSizes.set(row.filename, row.size);
  }

  const uploadDir = getUploadDirectory();
  for (const filename of filenames) {
    if (seenSizes.has(filename)) continue;
    try {
      const fullPath = path.join(uploadDir, filename);
      if (fs.existsSync(fullPath)) {
        const stat = fs.statSync(fullPath);
        if (stat.isFile()) {
          seenSizes.set(filename, stat.size);
        }
      }
    } catch {
      // Skip unreadable file
    }
  }

  let total = 0;
  for (const sz of seenSizes.values()) {
    total += sz;
  }
  return total;
}

/**
 * Deletes matched bookings and cleans both their DB UploadedFile blobs and disk files.
 */
export async function purgeBookingsAndFiles(
  matchingBookings: PurgedBookingRef[],
  filterWhere: Record<string, any>
): Promise<{ deletedCount: number; deletedFilesCount: number; freedBytes: number }> {
  const filenames = Array.from(
    new Set(matchingBookings.map((b) => extractFilename(b.attachmentUrl)).filter(Boolean) as string[])
  );

  let deletedFilesCount = 0;
  let freedBytes = 0;
  const uploadDir = getUploadDirectory();

  const dbFileRows = filenames.length
    ? await prisma.uploadedFile.findMany({
        where: { filename: { in: filenames } },
        select: { filename: true, size: true },
      })
    : [];
  const dbSizeByName = new Map(dbFileRows.map((f) => [f.filename, f.size]));

  for (const cleanFilename of filenames) {
    let removedSomething = false;
    let fileBytes = 0;

    try {
      const filePath = path.join(uploadDir, cleanFilename);
      if (filePath.startsWith(uploadDir) && fs.existsSync(filePath)) {
        const stat = fs.statSync(filePath);
        fileBytes = Math.max(fileBytes, stat.size);
        fs.unlinkSync(filePath);
        removedSomething = true;
      }

      const dbDeleted = await prisma.uploadedFile.deleteMany({ where: { filename: cleanFilename } });
      if (dbDeleted.count > 0) {
        fileBytes = Math.max(fileBytes, dbSizeByName.get(cleanFilename) || 0);
        removedSomething = true;
      }

      if (removedSomething) {
        deletedFilesCount += 1;
        freedBytes += fileBytes;
      }
    } catch (fileErr) {
      console.error(`Failed to delete file ${cleanFilename}:`, fileErr);
    }
  }

  const deleteResult = await prisma.booking.deleteMany({
    where: filterWhere,
  });

  return {
    deletedCount: deleteResult.count,
    deletedFilesCount,
    freedBytes,
  };
}

function getDriveWebhookConfig(): { url: string; secret: string } {
  const url = (process.env.DRIVE_WEBHOOK_URL || '').trim();
  const secret = (process.env.DRIVE_WEBHOOK_SECRET || process.env.EMAIL_WEBHOOK_SECRET || '').trim();
  return { url, secret };
}

export function isDriveArchiveConfigured(): boolean {
  return Boolean(getDriveWebhookConfig().url);
}

async function callDriveBridge<T = any>(payload: Record<string, any>): Promise<T> {
  const { url, secret } = getDriveWebhookConfig();
  if (!url) {
    throw new Error(
      'Google Drive archive bridge is not configured yet (DRIVE_WEBHOOK_URL missing in environment variables).'
    );
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 45000);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...payload,
        secret,
      }),
      signal: controller.signal,
    });

    const rawText = await response.text();
    let parsed: any = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Error(`Drive bridge returned non-JSON response (HTTP ${response.status}): ${rawText.slice(0, 180)}`);
    }

    if (!response.ok || !parsed?.ok) {
      throw new Error(parsed?.error || `Drive bridge failed with HTTP ${response.status}`);
    }

    return parsed as T;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function pingDriveArchiveBridge(): Promise<{
  ok: boolean;
  rootFolderName?: string;
  rootFolderUrl?: string;
  error?: string;
}> {
  if (!isDriveArchiveConfigured()) {
    return { ok: false, error: 'DRIVE_WEBHOOK_URL is not configured.' };
  }
  try {
    const res = await callDriveBridge<{
      ok: boolean;
      rootFolderName: string;
      rootFolderUrl: string;
    }>({ action: 'ping' });
    return {
      ok: true,
      rootFolderName: res.rootFolderName,
      rootFolderUrl: res.rootFolderUrl,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Drive bridge check failed' };
  }
}

async function readStoredFilePayload(filename: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const uploadDir = getUploadDirectory();
  const diskPath = path.join(uploadDir, filename);

  if (diskPath.startsWith(uploadDir) && fs.existsSync(diskPath)) {
    const buffer = fs.readFileSync(diskPath);
    const ext = path.extname(filename).toLowerCase();
    const mimeByExt: Record<string, string> = {
      '.pdf': 'application/pdf',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.doc': 'application/msword',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
    return { buffer, mimeType: mimeByExt[ext] || 'application/octet-stream' };
  }

  const dbRow = await prisma.uploadedFile.findUnique({
    where: { filename },
    select: { data: true, mimeType: true },
  });

  if (dbRow?.data) {
    return { buffer: Buffer.from(dbRow.data), mimeType: dbRow.mimeType || 'application/octet-stream' };
  }

  return null;
}

export interface DriveArchiveResult {
  folderId: string;
  folderName: string;
  folderUrl: string;
  uploadedDocumentsCount: number;
  missingAttachmentsCount: number;
}

/**
 * Safely uploads CSV, JSON, summary manifest, and every attached permission letter
 * one-by-one into Google Drive. Throws immediately if ANY upload fails so callers
 * never delete database records unless Drive backup succeeded completely.
 */
export async function archiveBookingsToGoogleDrive(options: {
  bookings: any[];
  startDate: string;
  endDate: string;
  statusFilter: string;
  operatorEmail: string;
}): Promise<DriveArchiveResult> {
  const { bookings, startDate, endDate, statusFilter, operatorEmail } = options;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const folderName = `SSCE_Archive_${startDate}_to_${endDate}_${statusFilter}_${stamp}`;

  const initRes = await callDriveBridge<{
    ok: boolean;
    folderId: string;
    folderName: string;
    folderUrl: string;
    attachmentsFolderId: string;
  }>({
    action: 'init_archive_folder',
    folderName,
  });

  const csvContent = buildBookingsArchiveCsv(bookings);
  const rangeSuffix = `${startDate}_to_${endDate}`;

  // 1. Upload CSV ledger
  await callDriveBridge({
    action: 'upload_file',
    folderId: initRes.folderId,
    filename: `sairam_bookings_archive_${rangeSuffix}.csv`,
    mimeType: 'text/csv',
    contentText: csvContent,
  });

  // 2. Upload JSON full backup
  await callDriveBridge({
    action: 'upload_file',
    folderId: initRes.folderId,
    filename: `sairam_bookings_backup_${rangeSuffix}.json`,
    mimeType: 'application/json',
    contentText: JSON.stringify(bookings, null, 2),
  });

  // 3. Upload every unique attached permission document one-by-one (keeps RAM & Apps Script heap small)
  const seenFilenames = new Set<string>();
  let uploadedDocumentsCount = 0;
  let missingAttachmentsCount = 0;

  for (const booking of bookings) {
    const cleanFilename = extractFilename(booking.attachmentUrl);
    if (!cleanFilename || seenFilenames.has(cleanFilename)) continue;
    seenFilenames.add(cleanFilename);

    const payload = await readStoredFilePayload(cleanFilename);
    if (!payload) {
      missingAttachmentsCount += 1;
      continue;
    }

    const driveDocName = `${booking.bookingId}__${cleanFilename}`;
    await callDriveBridge({
      action: 'upload_file',
      folderId: initRes.attachmentsFolderId || initRes.folderId,
      filename: driveDocName,
      mimeType: payload.mimeType,
      contentBase64: payload.buffer.toString('base64'),
    });

    uploadedDocumentsCount += 1;
  }

  // 4. Upload Archive Manifest Summary last as completion marker
  const summaryText = [
    'Sri Sairam College of Engineering — Official Portal Archive Manifest',
    `Archived At (UTC): ${new Date().toISOString()}`,
    `Triggered By (IQAC): ${operatorEmail}`,
    `Date Range: ${startDate} to ${endDate}`,
    `Status Filter: ${statusFilter}`,
    `Total Bookings Archived: ${bookings.length}`,
    `Permission Letters Uploaded: ${uploadedDocumentsCount}`,
    `Missing/Already Cleaned Attachments: ${missingAttachmentsCount}`,
    `Google Drive Folder: ${initRes.folderUrl}`,
  ].join('\n');

  await callDriveBridge({
    action: 'upload_file',
    folderId: initRes.folderId,
    filename: 'ARCHIVE_SUMMARY.txt',
    mimeType: 'text/plain',
    contentText: summaryText,
  });

  return {
    folderId: initRes.folderId,
    folderName: initRes.folderName,
    folderUrl: initRes.folderUrl,
    uploadedDocumentsCount,
    missingAttachmentsCount,
  };
}
