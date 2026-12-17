import jwt from 'jsonwebtoken';
import { getJwtSecret } from './jwt';

export type IqacEmailActionType = 'APPROVE' | 'REJECT';

export interface IqacEmailActionClaims {
  purpose: 'IQAC_EMAIL_ACTION';
  bookingDbId: string;
  action: IqacEmailActionType;
  actorEmail: string;
}

export function getPublicPortalUrl(): string {
  const explicit = (process.env.APP_PUBLIC_URL || '').trim().replace(/\/$/, '');
  if (explicit && /^https?:\/\//i.test(explicit)) {
    return explicit;
  }

  const clientUrls = (process.env.CLIENT_URL || '')
    .split(',')
    .map((u) => u.trim().replace(/\/$/, ''))
    .filter((u) => u && u !== '*' && /^https:\/\//i.test(u));

  const official = clientUrls.find((u) => u.includes('venues.sairamce.edu.in'));
  if (official) return official;

  return 'https://venues.sairamce.edu.in';
}

export function createIqacEmailActionToken(params: {
  bookingDbId: string;
  action: IqacEmailActionType;
  actorEmail: string;
}): string {
  const payload: IqacEmailActionClaims = {
    purpose: 'IQAC_EMAIL_ACTION',
    bookingDbId: params.bookingDbId,
    action: params.action,
    actorEmail: params.actorEmail.trim().toLowerCase(),
  };
  return jwt.sign(payload, getJwtSecret(), { expiresIn: '14d' });
}

export function verifyIqacEmailActionToken(token: string): IqacEmailActionClaims {
  const decoded = jwt.verify(token, getJwtSecret()) as Partial<IqacEmailActionClaims>;
  if (
    !decoded ||
    decoded.purpose !== 'IQAC_EMAIL_ACTION' ||
    !decoded.bookingDbId ||
    (decoded.action !== 'APPROVE' && decoded.action !== 'REJECT') ||
    !decoded.actorEmail
  ) {
    throw new Error('Invalid or corrupted IQAC email action token.');
  }
  return decoded as IqacEmailActionClaims;
}
