import assert from 'node:assert';
import test from 'node:test';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { app } from '../index';
import { prisma } from '../prisma';
import { getJwtSecret } from '../utils/jwt';
import { getLocalIsoDate } from '../utils/dateValidation';
import { verifyGoogleAuthToken } from '../routes/auth';

function getFutureDate(daysAhead: number): string {
  const [y, m, d] = getLocalIsoDate().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + daysAhead));
  return dt.toISOString().split('T')[0];
}

test('Security Audit: Availability API never leaks bookedBy or private details for PENDING bookings to public or other faculty', async () => {
  const hall = await prisma.hall.findFirst();
  const facultyA = await prisma.user.findFirst({ where: { role: 'FACULTY' } });
  const facultyB = await prisma.user.findFirst({ where: { role: 'FACULTY', id: { not: facultyA?.id } } });
  if (!hall || !facultyA || !facultyB) return;

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${port}`;

  const testDate = getFutureDate(60);
  const booking = await prisma.booking.create({
    data: {
      bookingId: `SH-SEC-${Date.now()}`,
      userId: facultyA.id,
      hallId: hall.id,
      eventName: 'Confidential Audit Review',
      purpose: 'Internal security testing',
      bookingDate: testDate,
      bookingType: 'MORNING',
      startTime: '09:00',
      endTime: '12:00',
      participantCount: 15,
      requestedBy: 'Secret Coordinator',
      contactNumber: '9876543210',
      email: facultyA.email,
      status: 'PENDING',
    },
  });

  try {
    // 1. Public unauthenticated check
    const pubRes = await fetch(`${baseUrl}/api/availability?startDate=${testDate}&endDate=${testDate}&hallId=${hall.id}`);
    assert.strictEqual(pubRes.status, 200);
    const pubBody = (await pubRes.json()) as any;
    const pubDay = pubBody.availability[testDate]?.[hall.id];
    assert.strictEqual(pubDay.bookedBy, undefined);
    assert.strictEqual(pubDay.eventName, 'Pending Reservation');

    // 2. Different faculty check
    const tokenB = jwt.sign(
      { id: facultyB.id, email: facultyB.email, role: facultyB.role, name: facultyB.name },
      getJwtSecret(),
      { expiresIn: '1h' }
    );
    const facRes = await fetch(`${baseUrl}/api/availability?startDate=${testDate}&endDate=${testDate}&hallId=${hall.id}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.strictEqual(facRes.status, 200);
    const facBody = (await facRes.json()) as any;
    const facDay = facBody.availability[testDate]?.[hall.id];
    assert.strictEqual(facDay.bookedBy, undefined);
    assert.strictEqual(facDay.eventName, 'Pending Reservation');
  } finally {
    await prisma.booking.delete({ where: { id: booking.id } });
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Security Audit: GET /api/bookings/:id masks private contact PII for non-owner non-admin users', async () => {
  const hall = await prisma.hall.findFirst();
  const facultyA = await prisma.user.findFirst({ where: { role: 'FACULTY' } });
  const facultyB = await prisma.user.findFirst({ where: { role: 'FACULTY', id: { not: facultyA?.id } } });
  if (!hall || !facultyA || !facultyB) return;

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${port}`;

  const booking = await prisma.booking.create({
    data: {
      bookingId: `SH-PII-${Date.now()}`,
      userId: facultyA.id,
      hallId: hall.id,
      eventName: 'Approved Public Symposium',
      purpose: 'Academic seminar',
      bookingDate: getFutureDate(65),
      bookingType: 'FULL_DAY',
      startTime: '09:00',
      endTime: '17:00',
      participantCount: 100,
      requestedBy: facultyA.name,
      contactNumber: '+91 9998887776',
      email: 'private.coord@sairamce.edu.in',
      attachmentUrl: '/uploads/secret-letter.pdf',
      adminNotes: 'Internal admin remark',
      status: 'APPROVED',
    },
  });

  try {
    const tokenB = jwt.sign(
      { id: facultyB.id, email: facultyB.email, role: facultyB.role, name: facultyB.name },
      getJwtSecret(),
      { expiresIn: '1h' }
    );
    const res = await fetch(`${baseUrl}/api/bookings/${booking.id}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.strictEqual(res.status, 200);
    const data = (await res.json()) as any;
    assert.strictEqual(data.contactNumber, 'Protected');
    assert.strictEqual(data.email, 'Protected');
    assert.strictEqual(data.attachmentUrl, null);
    assert.strictEqual(data.adminNotes, null);
  } finally {
    await prisma.booking.delete({ where: { id: booking.id } });
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Security Audit: Google OAuth verification rejects untrusted client audience for both ID tokens and access tokens', async () => {
  const prevClientId = process.env.GOOGLE_CLIENT_ID;
  process.env.GOOGLE_CLIENT_ID = 'trusted-ssce-client.apps.googleusercontent.com';

  try {
    // 1. Access token from a different OAuth app must be rejected
    const mockWrongAccessFetch = (async () =>
      new Response(JSON.stringify({ aud: 'attacker-client.apps.googleusercontent.com', email: 'faculty.ece@sairamce.edu.in', email_verified: 'true' }), {
        status: 200,
      })) as typeof fetch;

    await assert.rejects(
      () => verifyGoogleAuthToken('ya29.fake-access-token', mockWrongAccessFetch),
      /audience does not match/i
    );

    // 2. ID token from a different OAuth app must be rejected (must not silently pass or fall back)
    const mockWrongIdFetch = (async () =>
      new Response(
        JSON.stringify({
          iss: 'https://accounts.google.com',
          aud: 'attacker-client.apps.googleusercontent.com',
          email: 'faculty.ece@sairamce.edu.in',
          email_verified: 'true',
        }),
        { status: 200 }
      )) as typeof fetch;

    await assert.rejects(
      () => verifyGoogleAuthToken('header.payload.signature', mockWrongIdFetch),
      /audience does not match/i
    );

    // 3. Matching GOOGLE_CLIENT_ID access token succeeds via tokeninfo + userinfo
    const mockValidAccessFetch = (async (url: any) => {
      const target = String(url);
      if (target.includes('tokeninfo')) {
        return new Response(
          JSON.stringify({ azp: 'trusted-ssce-client.apps.googleusercontent.com', email_verified: 'true' }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({ email: 'Faculty.ECE@sairamce.edu.in', name: 'Prof. R. Anand', email_verified: true }),
        { status: 200 }
      );
    }) as typeof fetch;

    const verified = await verifyGoogleAuthToken('ya29.valid-access-token', mockValidAccessFetch);
    assert.strictEqual(verified.email, 'faculty.ece@sairamce.edu.in');
    assert.strictEqual(verified.name, 'Prof. R. Anand');
  } finally {
    if (prevClientId !== undefined) process.env.GOOGLE_CLIENT_ID = prevClientId;
    else delete process.env.GOOGLE_CLIENT_ID;
  }
});

test('Security Audit: CSV export sanitizes formula injection payloads and user API rejects invalid roles', async () => {
  const admin = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN' } });
  const hall = await prisma.hall.findFirst();
  if (!admin || !hall) return;

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${port}`;

  const adminToken = jwt.sign(
    { id: admin.id, email: admin.email, role: admin.role, name: admin.name },
    getJwtSecret(),
    { expiresIn: '1h' }
  );

  const injBooking = await prisma.booking.create({
    data: {
      bookingId: `SH-CSV-${Date.now()}`,
      userId: admin.id,
      hallId: hall.id,
      eventName: '=CMD("calc")',
      purpose: 'Testing CSV safety',
      bookingDate: getFutureDate(75),
      bookingType: 'MORNING',
      startTime: '09:00',
      endTime: '12:00',
      participantCount: 10,
      requestedBy: '+HYPERLINK("http://evil.com")',
      contactNumber: '9876543210',
      email: admin.email,
      status: 'APPROVED',
    },
  });

  try {
    const csvRes = await fetch(`${baseUrl}/api/reports/export-csv`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.strictEqual(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.strictEqual(csvText.includes('"=CMD(""calc"")"'), false, 'Raw formula must not appear unescaped');
    assert.strictEqual(csvText.includes(`"'=CMD(""calc"")"`), true, 'Formula prefix must be neutralized with quote');

    const badRoleRes = await fetch(`${baseUrl}/api/users/${admin.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ role: 'ROOT_HACKER' }),
    });
    assert.strictEqual(badRoleRes.status, 400);
  } finally {
    await prisma.booking.delete({ where: { id: injBooking.id } });
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Security Audit: Persistent DB file upload stores magic-byte verified PDF and restricts download by ownership', async () => {
  const facultyA = await prisma.user.findFirst({ where: { role: 'FACULTY' } });
  const facultyB = await prisma.user.findFirst({ where: { role: 'FACULTY', id: { not: facultyA?.id } } });
  if (!facultyA || !facultyB) return;

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${port}`;

  const tokenA = jwt.sign(
    { id: facultyA.id, email: facultyA.email, role: facultyA.role, name: facultyA.name },
    getJwtSecret(),
    { expiresIn: '1h' }
  );
  const tokenB = jwt.sign(
    { id: facultyB.id, email: facultyB.email, role: facultyB.role, name: facultyB.name },
    getJwtSecret(),
    { expiresIn: '1h' }
  );

  const prevStorage = process.env.UPLOAD_STORAGE;
  process.env.UPLOAD_STORAGE = 'db';
  let uploadedFilename: string | null = null;

  try {
    const formData = new FormData();
    const pdfBlob = new Blob(['%PDF-1.4\n1 0 obj\n<<>>\nendobj\n'], { type: 'application/pdf' });
    formData.append('file', pdfBlob, 'permission-letter.pdf');

    const uploadRes = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: formData,
    });
    assert.strictEqual(uploadRes.status, 200);
    const uploaded = (await uploadRes.json()) as { url: string };
    uploadedFilename = uploaded.url.split('/').pop() || null;
    assert.ok(uploadedFilename);

    // Owner can retrieve from DB
    const resA = await fetch(`${baseUrl}${uploaded.url}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(resA.status, 200);

    // Different faculty cannot retrieve unattached DB file
    const resB = await fetch(`${baseUrl}${uploaded.url}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.strictEqual(resB.status, 403);
  } finally {
    if (prevStorage !== undefined) process.env.UPLOAD_STORAGE = prevStorage;
    else delete process.env.UPLOAD_STORAGE;
    if (uploadedFilename) {
      await prisma.uploadedFile.deleteMany({ where: { filename: uploadedFilename } });
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Security Audit: Only IQAC approves bookings, COO has read-only + download + book access, and @gmail.com is strictly blocked', async () => {
  const iqacUser = await prisma.user.findUnique({ where: { email: 'iqac@sairamce.edu.in' } });
  const estateAdmin = await prisma.user.findUnique({ where: { email: 'estate.admin@sairamce.edu.in' } });
  const cooUser = await prisma.user.findUnique({ where: { email: 'coo@sairamce.edu.in' } });
  const hall = await prisma.hall.findFirst({ where: { status: 'ACTIVE' } });
  if (!iqacUser || !estateAdmin || !cooUser || !hall) return;

  // Ensure local DB reflects COO role for test consistency (matches initDb production migration)
  const prevCooRole = cooUser.role;
  if (cooUser.role !== 'COO') {
    await prisma.user.update({ where: { id: cooUser.id }, data: { role: 'COO' } });
  }

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${port}`;

  const iqacToken = jwt.sign(
    { id: iqacUser.id, email: iqacUser.email, role: 'SUPER_ADMIN', name: iqacUser.name },
    getJwtSecret(),
    { expiresIn: '1h' }
  );
  const adminToken = jwt.sign(
    { id: estateAdmin.id, email: estateAdmin.email, role: 'ADMIN', name: estateAdmin.name },
    getJwtSecret(),
    { expiresIn: '1h' }
  );
  const cooToken = jwt.sign(
    { id: cooUser.id, email: cooUser.email, role: 'COO', name: cooUser.name },
    getJwtSecret(),
    { expiresIn: '1h' }
  );

  let createdBookingId: string | null = null;

  try {
    // 1. Strict @sairamce.edu.in enforcement (@gmail.com blocked on login, register, and booking email)
    const gmailLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'someone@gmail.com', password: 'Password123' }),
    });
    assert.strictEqual(gmailLogin.status, 403);

    const gmailReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test User', email: 'someone@gmail.com', password: 'Password123' }),
    });
    assert.strictEqual(gmailReg.status, 400);

    const gmailBooking = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cooToken}` },
      body: JSON.stringify({
        hallId: hall.id,
        eventName: 'Gmail Block Check',
        purpose: 'Testing strict domain rule on booking email',
        bookingDate: getFutureDate(45),
        bookingType: 'FULL_DAY',
        startTime: '09:00',
        endTime: '17:00',
        participantCount: 25,
        contactNumber: '9876543210',
        email: 'personal@gmail.com',
      }),
    });
    assert.strictEqual(gmailBooking.status, 400);

    // 2. COO can read summary/CSV/bookings/logs AND submit a booking (always PENDING, never auto-approved)
    const [cooSummary, cooCsv, cooLogs] = await Promise.all([
      fetch(`${baseUrl}/api/reports/summary`, { headers: { Authorization: `Bearer ${cooToken}` } }),
      fetch(`${baseUrl}/api/reports/export-csv`, { headers: { Authorization: `Bearer ${cooToken}` } }),
      fetch(`${baseUrl}/api/activity-logs`, { headers: { Authorization: `Bearer ${cooToken}` } }),
    ]);
    assert.strictEqual(cooSummary.status, 200);
    assert.strictEqual(cooCsv.status, 200);
    assert.strictEqual(cooLogs.status, 200);

    const cooBookRes = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cooToken}` },
      body: JSON.stringify({
        hallId: hall.id,
        eventName: 'Executive Review Briefing',
        purpose: 'Academic quality review meeting',
        bookingDate: getFutureDate(46),
        bookingType: 'FULL_DAY',
        startTime: '09:00',
        endTime: '17:00',
        participantCount: 40,
        contactNumber: '9876543210',
        email: 'coo@sairamce.edu.in',
        autoApprove: true,
      }),
    });
    assert.strictEqual(cooBookRes.status, 201);
    const createdBooking = (await cooBookRes.json()) as any;
    createdBookingId = createdBooking.id;
    assert.strictEqual(createdBooking.status, 'PENDING');

    // 3. COO cannot approve/reject bookings or mutate settings/halls; ADMIN also cannot approve bookings
    const cooApprove = await fetch(`${baseUrl}/api/bookings/${createdBookingId}/approve`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cooToken}` },
      body: JSON.stringify({}),
    });
    assert.strictEqual(cooApprove.status, 403);

    const cooSettingsMutate = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cooToken}` },
      body: JSON.stringify({ siteName: 'Unauthorized' }),
    });
    assert.strictEqual(cooSettingsMutate.status, 403);

    const adminApprove = await fetch(`${baseUrl}/api/bookings/${createdBookingId}/approve`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({}),
    });
    assert.strictEqual(adminApprove.status, 403);

    // 4. ONLY IQAC (iqac@sairamce.edu.in) can approve
    const iqacApprove = await fetch(`${baseUrl}/api/bookings/${createdBookingId}/approve`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${iqacToken}` },
      body: JSON.stringify({ adminNotes: 'Approved by IQAC' }),
    });
    assert.strictEqual(iqacApprove.status, 200);
    const approvedData = (await iqacApprove.json()) as any;
    assert.strictEqual(approvedData.status, 'APPROVED');

    // 5. IQAC Email Quick-Action token verification: forged tokens fail, preview stays read-only, execute updates & prevents replay
    const { createIqacEmailActionToken } = await import('../utils/iqacEmailAction');
    const revertToPending = await fetch(`${baseUrl}/api/bookings/${createdBookingId}/pending`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${iqacToken}` },
      body: JSON.stringify({}),
    });
    assert.strictEqual(revertToPending.status, 200);

    const forgedPreview = await fetch(`${baseUrl}/api/bookings/iqac-email-action/preview?token=tampered.jwt.token`);
    assert.strictEqual(forgedPreview.status, 401);

    const validEmailToken = createIqacEmailActionToken({
      bookingDbId: createdBookingId,
      action: 'APPROVE',
      actorEmail: 'iqac@sairamce.edu.in',
    });

    const previewRes = await fetch(
      `${baseUrl}/api/bookings/iqac-email-action/preview?token=${encodeURIComponent(validEmailToken)}`
    );
    assert.strictEqual(previewRes.status, 200);
    const previewBody = (await previewRes.json()) as any;
    assert.strictEqual(previewBody.booking.status, 'PENDING');
    assert.strictEqual(previewBody.intendedAction, 'APPROVE');

    const execRes = await fetch(`${baseUrl}/api/bookings/iqac-email-action/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: validEmailToken, adminNotes: 'Approved via IQAC Email Button' }),
    });
    assert.strictEqual(execRes.status, 200);
    const execBody = (await execRes.json()) as any;
    assert.strictEqual(execBody.status, 'APPROVED');

    const replayRes = await fetch(`${baseUrl}/api/bookings/iqac-email-action/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: validEmailToken }),
    });
    assert.strictEqual(replayRes.status, 409);
  } finally {
    if (createdBookingId) {
      await prisma.booking.delete({ where: { id: createdBookingId } });
    }
    if (prevCooRole !== 'COO') {
      await prisma.user.update({ where: { id: cooUser.id }, data: { role: prevCooRole } });
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Phone Profile Sync: Google SSO user without phone auto-saves phone on booking and allows editing later', async () => {
  const hall = await prisma.hall.findFirst({ where: { status: 'ACTIVE' } });
  const iqacUser = await prisma.user.findUnique({ where: { email: 'iqac@sairamce.edu.in' } });
  if (!hall || !iqacUser) return;

  const uniqueSuffix = Date.now();
  const ssoUser = await prisma.user.create({
    data: {
      name: 'Google SSO Faculty Test',
      email: `sso.phone.test.${uniqueSuffix}@sairamce.edu.in`,
      passwordHash: 'SSO-HASH-PLACEHOLDER',
      role: 'FACULTY',
      status: 'ACTIVE',
      phone: null,
    },
  });

  // Pick two distinct future weekdays within 25-40 days to stay clear of weekend/notice restrictions
  let firstDay = getFutureDate(25);
  for (let d = 20; d < 40; d++) {
    const candidate = getFutureDate(d);
    const dayOfWeek = new Date(candidate + 'T00:00:00Z').getUTCDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      firstDay = candidate;
      break;
    }
  }
  let secondDay = getFutureDate(35);
  for (let d = 28; d < 48; d++) {
    const candidate = getFutureDate(d);
    const dayOfWeek = new Date(candidate + 'T00:00:00Z').getUTCDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6 && candidate !== firstDay) {
      secondDay = candidate;
      break;
    }
  }

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const ssoToken = jwt.sign(
    { id: ssoUser.id, email: ssoUser.email, role: 'FACULTY', name: ssoUser.name },
    getJwtSecret(),
    { expiresIn: '1h' }
  );
  const iqacToken = jwt.sign(
    { id: iqacUser.id, email: iqacUser.email, role: iqacUser.role, name: iqacUser.name },
    getJwtSecret(),
    { expiresIn: '1h' }
  );

  const createdBookingIds: string[] = [];

  try {
    // 1. User submits first booking with mandatory phone number
    const res1 = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ssoToken}`,
      },
      body: JSON.stringify({
        hallId: hall.id,
        bookingDate: firstDay,
        bookingType: 'MORNING',
        startTime: '09:00',
        endTime: '12:00',
        eventName: 'SSO Auto-Phone Sync Workshop',
        purpose: 'Seminar/Workshop',
        participantCount: 60,
        guestCount: 1,
        stageSeatingCount: 2,
        mementoCount: 0,
        coordinatorName: ssoUser.name,
        contactNumber: '+91 9876501234',
        email: ssoUser.email,
      }),
    });
    assert.strictEqual(res1.status, 201);
    const body1 = (await res1.json()) as any;
    createdBookingIds.push(body1.id);
    assert.strictEqual(body1.updatedUserPhone, '+91 9876501234');

    // 2. /api/auth/me and Admin /api/users immediately reflect saved contact number (never 'Not provided')
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${ssoToken}` },
    });
    assert.strictEqual(meRes.status, 200);
    const meBody = (await meRes.json()) as any;
    assert.strictEqual(meBody.phone, '+91 9876501234');

    const usersRes = await fetch(`${baseUrl}/api/users`, {
      headers: { Authorization: `Bearer ${iqacToken}` },
    });
    assert.strictEqual(usersRes.status, 200);
    const usersList = (await usersRes.json()) as any[];
    const foundUser = usersList.find((u) => u.id === ssoUser.id);
    assert.strictEqual(foundUser?.phone, '+91 9876501234');

    // 3. User edits phone on second booking -> profile updates cleanly to new number
    const res2 = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ssoToken}`,
      },
      body: JSON.stringify({
        hallId: hall.id,
        bookingDate: secondDay,
        bookingType: 'AFTERNOON',
        startTime: '13:30',
        endTime: '16:30',
        eventName: 'SSO Updated Phone Seminar',
        purpose: 'Seminar/Workshop',
        participantCount: 45,
        guestCount: 0,
        stageSeatingCount: 0,
        mementoCount: 0,
        coordinatorName: ssoUser.name,
        contactNumber: '+91 9876509999',
        email: ssoUser.email,
      }),
    });
    assert.strictEqual(res2.status, 201);
    const body2 = (await res2.json()) as any;
    createdBookingIds.push(body2.id);
    assert.strictEqual(body2.updatedUserPhone, '+91 9876509999');
  } finally {
    if (createdBookingIds.length > 0) {
      await prisma.booking.deleteMany({ where: { id: { in: createdBookingIds } } });
    }
    await prisma.notification.deleteMany({ where: { userId: ssoUser.id } });
    await prisma.activityLog.deleteMany({ where: { userId: ssoUser.id } });
    await prisma.user.delete({ where: { id: ssoUser.id } });
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
