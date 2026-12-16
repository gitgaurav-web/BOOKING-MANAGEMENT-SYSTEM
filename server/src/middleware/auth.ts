import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../prisma';
import { getJwtSecret } from '../utils/jwt';

export interface AuthRequest extends Request {
  user?: {
    id: string;
    email: string;
    role: string;
    name: string;
    departmentId?: string | null;
  };
}

export const authenticate = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. No token provided.' });
      return;
    }

    const token = authHeader.split(' ')[1];
    const secret = getJwtSecret();
    const decoded = jwt.verify(token, secret) as { id: string; email: string; role: string; name: string };

    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      select: { id: true, email: true, role: true, name: true, status: true, departmentId: true },
    });

    if (!user || user.status !== 'ACTIVE') {
      res.status(401).json({ error: 'User is inactive or not found.' });
      return;
    }

    req.user = user;
    next();
  } catch (err) {
    res.status(401).json({ error: 'Invalid or expired token.' });
  }
};

export const requireRole = (...roles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Access denied. Insufficient permissions.' });
      return;
    }

    next();
  };
};

export const IQAC_APPROVER_EMAIL = 'iqac@sairamce.edu.in';

export function isIqacApprover(user?: { email?: string; role?: string } | null): boolean {
  return Boolean(
    user &&
      user.role === 'SUPER_ADMIN' &&
      user.email?.trim().toLowerCase() === IQAC_APPROVER_EMAIL
  );
}

export const requireIqacApprover = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  if (!isIqacApprover(req.user)) {
    res.status(403).json({
      error: 'Access denied. Only IQAC Cell (iqac@sairamce.edu.in) is authorized to approve, reject, or modify hall booking requests.',
    });
    return;
  }

  next();
};

export const optionalAuth = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      const secret = getJwtSecret();
      const decoded = jwt.verify(token, secret) as { id: string; email: string; role: string; name: string };
      const user = await prisma.user.findUnique({
        where: { id: decoded.id },
        select: { id: true, email: true, role: true, name: true, status: true, departmentId: true },
      });
      if (user && user.status === 'ACTIVE') {
        req.user = user;
      }
    }
  } catch (e) {
    // Ignore invalid token on optional auth
  }
  next();
};
