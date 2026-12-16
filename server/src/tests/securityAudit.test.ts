import assert from 'node:assert';
import test from 'node:test';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { app } from '../index';
import { prisma } from '../prisma';
import { getJwtSecret } from '../utils/jwt';
import { getLocalIsoDate } from '../utils/dateValidation';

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

test('Security Audit: Vehicle booking route enforces capacity bounds, past-date rejection, and hides other faculty PII', async () => {
  const vehicle = await prisma.vehicle.findFirst({ where: { status: 'ACTIVE' } });
  const facultyA = await prisma.user.findFirst({ where: { role: 'FACULTY' } });
  const facultyB = await prisma.user.findFirst({ where: { role: 'FACULTY', id: { not: facultyA?.id } } });
  if (!vehicle || !facultyA || !facultyB) return;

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

  let createdTripId: string | null = null;

  try {
    // 1. Over-capacity request must return 400
    const overCapRes = await fetch(`${baseUrl}/api/vehicles/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        vehicleId: vehicle.id,
        tripTitle: 'Over Capacity Test',
        pickupLocation: 'Campus Gate',
        dropLocation: 'ISRO Bengaluru',
        passengerCount: vehicle.capacity + 50,
        startDate: getFutureDate(30),
        departureTime: '09:00',
        returnTime: '17:00',
      }),
    });
    assert.strictEqual(overCapRes.status, 400);

    // 2. Past date request must return 400
    const pastRes = await fetch(`${baseUrl}/api/vehicles/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        vehicleId: vehicle.id,
        tripTitle: 'Past Date Test',
        pickupLocation: 'Campus Gate',
        dropLocation: 'ISRO Bengaluru',
        passengerCount: 2,
        startDate: '2020-01-10',
        departureTime: '09:00',
        returnTime: '17:00',
      }),
    });
    assert.strictEqual(pastRes.status, 400);

    // 3. Valid booking succeeds, and GET /api/vehicles/:id hides coordinatorPhone/email from facultyB
    const validRes = await fetch(`${baseUrl}/api/vehicles/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        vehicleId: vehicle.id,
        tripTitle: 'Industrial Visit Security Check',
        pickupLocation: 'Campus Gate 1',
        dropLocation: 'HAL Bengaluru',
        passengerCount: 2,
        coordinatorPhone: '+91 9123456789',
        email: facultyA.email,
        startDate: getFutureDate(31),
        departureTime: '09:00',
        returnTime: '17:00',
      }),
    });
    assert.strictEqual(validRes.status, 201);
    const created = (await validRes.json()) as any;
    createdTripId = created.id;

    const vehRes = await fetch(`${baseUrl}/api/vehicles/${vehicle.id}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.strictEqual(vehRes.status, 200);
    const vehData = (await vehRes.json()) as any;
    const match = vehData.bookings.find((b: any) => b.id === createdTripId);
    assert.ok(match);
    assert.strictEqual(match.coordinatorPhone, undefined);
    assert.strictEqual(match.email, undefined);
  } finally {
    if (createdTripId) {
      await prisma.vehicleBooking.delete({ where: { id: createdTripId } });
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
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
