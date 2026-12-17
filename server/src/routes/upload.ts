import { Router, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import jwt from 'jsonwebtoken';
import { authenticate, AuthRequest } from '../middleware/auth';
import { getJwtSecret } from '../utils/jwt';
import { apiMutationRateLimiter } from '../middleware/rateLimiter';
import { prisma } from '../prisma';

const router = Router();

// Ensure uploads folder exists (Configurable via UPLOADS_DIR for local / disk storage)
export const getUploadDirectory = (): string => {
  const dir = process.env.UPLOADS_DIR ? path.resolve(process.env.UPLOADS_DIR) : path.join(process.cwd(), 'uploads');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
};

const shouldStoreInDatabase = (): boolean => {
  const dbUrl = (process.env.DATABASE_URL || '').trim();
  return (
    process.env.UPLOAD_STORAGE === 'db' ||
    dbUrl.startsWith('postgres://') ||
    dbUrl.startsWith('postgresql://') ||
    process.env.NODE_ENV === 'production'
  );
};

export const MAX_UPLOAD_FILE_BYTES = 1 * 1024 * 1024; // Strict 1 MB limit to keep ~1,000+ events/yr inside Neon 1 GB free tier

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_FILE_BYTES },
  fileFilter: (_req, file, cb) => {
    const allowedExts = ['.pdf', '.png', '.jpg', '.jpeg', '.doc', '.docx'];
    const allowedMimes = [
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/jpg',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ];

    const ext = path.extname(file.originalname).toLowerCase();
    const isExtAllowed = allowedExts.includes(ext);
    const isMimeAllowed = allowedMimes.includes(file.mimetype.toLowerCase());

    if (isExtAllowed && isMimeAllowed) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only PDF, JPG, PNG, and DOC files are permitted.'));
    }
  },
});

// Security: Verify file signature (magic bytes) to prevent extension spoofing
function verifyFileSignature(buffer: Buffer, ext: string): boolean {
  try {
    if (!buffer || buffer.length < 4) return false;
    const cleanExt = ext.toLowerCase();

    // PDF: %PDF- (0x25 0x50 0x44 0x46)
    if (cleanExt === '.pdf') {
      return buffer.subarray(0, 4).toString('ascii') === '%PDF';
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (cleanExt === '.png') {
      return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    }

    // JPEG / JPG: FF D8 FF
    if (cleanExt === '.jpg' || cleanExt === '.jpeg') {
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    }

    // DOCX (ZIP container: 50 4B 03 04)
    if (cleanExt === '.docx') {
      return buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
    }

    // Legacy DOC (Compound File Binary Format: D0 CF 11 E0)
    if (cleanExt === '.doc') {
      return buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
    }

    return false;
  } catch (err) {
    console.error('Error verifying file signature:', err);
    return false;
  }
}

const handleSingleFileUpload = (req: AuthRequest, res: Response, next: (err?: any) => void) => {
  upload.single('file')(req as any, res as any, (err: any) => {
    if (!err) {
      return next();
    }
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      res.status(400).json({
        error:
          'File size exceeds the strict 1 MB limit. Please compress your PDF/image under 1 MB and verify its clarity before uploading.',
      });
      return;
    }
    res.status(400).json({
      error: err.message || 'Invalid upload request. Only PDF, JPG, PNG, and DOC files under 1 MB are allowed.',
    });
  });
};

router.post('/', authenticate, apiMutationRateLimiter, handleSingleFileUpload, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No file uploaded.' });
      return;
    }

    const ext = path.extname(req.file.originalname).toLowerCase();
    const isValidSignature = verifyFileSignature(req.file.buffer, ext);

    if (!isValidSignature) {
      res.status(400).json({
        error: 'Invalid file content: The file content does not match its declared document type or signature.',
      });
      return;
    }

    const uploaderId = req.user?.id || 'anon';
    const filename = `u-${uploaderId}-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;

    if (shouldStoreInDatabase()) {
      await prisma.uploadedFile.create({
        data: {
          filename,
          mimeType: req.file.mimetype,
          size: req.file.size,
          data: req.file.buffer,
          userId: uploaderId,
        },
      });
    } else {
      const destPath = path.join(getUploadDirectory(), filename);
      fs.writeFileSync(destPath, req.file.buffer);
    }

    const fileUrl = `/uploads/${filename}`;
    res.json({
      url: fileUrl,
      originalName: req.file.originalname,
      size: req.file.size,
    });
  } catch (error: any) {
    console.error('File upload error:', error);
    res.status(500).json({ error: 'File upload failed.' });
  }
});

export async function handleAuthorizedFileDownload(req: Request, res: Response): Promise<void> {
  const authHeader = req.headers.authorization;
  const token = (authHeader && authHeader.startsWith('Bearer '))
    ? authHeader.split(' ')[1]
    : (req.query.token as string);

  if (!token) {
    res.status(401).json({ error: 'Authentication required to access permission documents.' });
    return;
  }

  let decoded: any;
  try {
    decoded = jwt.verify(token, getJwtSecret());
  } catch {
    res.status(403).json({ error: 'Invalid or expired authentication token.' });
    return;
  }

  // Confirm user account is active in database
  const dbUser = await prisma.user.findUnique({
    where: { id: decoded.id },
    select: { id: true, role: true, status: true, departmentId: true },
  });

  if (!dbUser || dbUser.status !== 'ACTIVE') {
    res.status(403).json({ error: 'User account is inactive or not found.' });
    return;
  }

  const safeFilename = path.basename(req.params.filename);
  const filePath = path.join(getUploadDirectory(), safeFilename);
  const existsOnDisk = fs.existsSync(filePath);
  const dbFile = existsOnDisk
    ? null
    : await prisma.uploadedFile.findUnique({ where: { filename: safeFilename } });

  if (!existsOnDisk && !dbFile) {
    res.status(404).json({ error: 'Requested file not found.' });
    return;
  }

  const sendAuthorizedContent = () => {
    if (existsOnDisk) {
      res.sendFile(filePath);
      return;
    }
    if (dbFile) {
      res.setHeader('Content-Type', dbFile.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `inline; filename="${safeFilename}"`);
      res.send(Buffer.from(dbFile.data));
    }
  };

  // COO, Admins & Super Admin have campus-wide read/download oversight
  if (dbUser.role === 'COO' || dbUser.role === 'ADMIN' || dbUser.role === 'SUPER_ADMIN') {
    sendAuthorizedContent();
    return;
  }

  // Verify ownership via attached booking if already saved
  const attachedBooking = await prisma.booking.findFirst({
    where: { attachmentUrl: { contains: safeFilename } },
  });

  if (attachedBooking) {
    const isOwner = attachedBooking.userId === dbUser.id;
    const isSameDept = Boolean(dbUser.departmentId && attachedBooking.departmentId === dbUser.departmentId);
    if (!isOwner && !isSameDept) {
      res.status(403).json({
        error: 'Access denied: You are not authorized to view permission documents belonging to other faculty or departments.',
      });
      return;
    }
    sendAuthorizedContent();
    return;
  }

  // For unattached files, verify that the requester is the original uploader (encoded in filename prefix)
  if (safeFilename.startsWith(`u-${dbUser.id}-`) || (dbFile && dbFile.userId === dbUser.id)) {
    sendAuthorizedContent();
    return;
  }

  res.status(403).json({
    error: 'Access denied: You are not authorized to access this permission document.',
  });
}

// Authenticated document retrieval route
router.get('/file/:filename', handleAuthorizedFileDownload);

export default router;
