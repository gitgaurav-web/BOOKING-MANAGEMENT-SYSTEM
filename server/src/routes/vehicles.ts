import { Router, Response } from 'express';
import crypto from 'crypto';
import { prisma } from '../prisma';
import { authenticate, requireRole, AuthRequest } from '../middleware/auth';
import { logActivity, createNotification } from '../utils/helpers';
import { apiMutationRateLimiter } from '../middleware/rateLimiter';
import { isValidStrictIsoDate, isValidStrictTime, getLocalIsoDate } from '../utils/dateValidation';
import { sendVehicleNotificationEmail } from '../utils/emailService';

const router = Router();
const VALID_VEHICLE_TYPES = new Set(['BUS', 'CAR', 'VAN', 'AMBULANCE']);
const VALID_FUEL_TYPES = new Set(['DIESEL', 'PETROL', 'EV', 'CNG']);

// GET /api/vehicles - List all campus vehicles
router.get('/', authenticate, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const vehicles = await prisma.vehicle.findMany({
      orderBy: { createdAt: 'asc' },
    });
    res.json(vehicles);
  } catch (error) {
    console.error('Error fetching vehicles:', error);
    res.status(500).json({ error: 'Failed to fetch campus transport vehicles.' });
  }
});

// GET /api/vehicles/:id - Vehicle details with PII-safe schedule view
router.get('/:id', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const isAdmin = req.user?.role === 'ADMIN' || req.user?.role === 'SUPER_ADMIN';
    const vehicle = await prisma.vehicle.findUnique({
      where: { id },
      include: {
        bookings: {
          where: {
            status: { in: ['APPROVED', 'PENDING'] },
          },
          select: {
            id: true,
            bookingId: true,
            userId: true,
            tripTitle: true,
            tripPurpose: true,
            startDate: true,
            endDate: true,
            departureTime: true,
            returnTime: true,
            status: true,
            ...(isAdmin ? { coordinatorName: true, coordinatorPhone: true, email: true, passengerCount: true } : {}),
          },
          orderBy: { startDate: 'asc' },
        },
      },
    });
    if (!vehicle) {
      res.status(404).json({ error: 'Vehicle not found.' });
      return;
    }
    res.json(vehicle);
  } catch (error) {
    console.error('Error fetching vehicle details:', error);
    res.status(500).json({ error: 'Failed to fetch vehicle details.' });
  }
});

// POST /api/vehicles - Add new vehicle (Admin only)
router.post('/', authenticate, requireRole('ADMIN', 'SUPER_ADMIN'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { name, registrationNo, vehicleType, capacity, fuelType, acAvailable, image, features, driverName, driverPhone } = req.body;
    if (!name || !registrationNo || !vehicleType || !capacity) {
      res.status(400).json({ error: 'Name, registration number, vehicle type, and capacity are required.' });
      return;
    }

    const cleanType = String(vehicleType).trim().toUpperCase();
    if (!VALID_VEHICLE_TYPES.has(cleanType)) {
      res.status(400).json({ error: 'Invalid vehicle type. Must be BUS, CAR, VAN, or AMBULANCE.' });
      return;
    }

    const cleanFuel = String(fuelType || 'DIESEL').trim().toUpperCase();
    if (!VALID_FUEL_TYPES.has(cleanFuel)) {
      res.status(400).json({ error: 'Invalid fuel type. Must be DIESEL, PETROL, EV, or CNG.' });
      return;
    }

    const numCapacity = Number(capacity);
    if (!Number.isInteger(numCapacity) || numCapacity < 1 || numCapacity > 200) {
      res.status(400).json({ error: 'Vehicle capacity must be an integer between 1 and 200.' });
      return;
    }

    const created = await prisma.vehicle.create({
      data: {
        name: String(name).trim().slice(0, 120),
        registrationNo: String(registrationNo).trim().toUpperCase().slice(0, 30),
        vehicleType: cleanType,
        capacity: numCapacity,
        fuelType: cleanFuel,
        acAvailable: acAvailable === true || acAvailable === 'true',
        image: typeof image === 'string' && image.trim() ? image.trim().slice(0, 500) : null,
        features: typeof features === 'string' ? features : JSON.stringify(Array.isArray(features) ? features : []),
        driverName: typeof driverName === 'string' && driverName.trim() ? driverName.trim().slice(0, 100) : null,
        driverPhone: typeof driverPhone === 'string' && driverPhone.trim() ? driverPhone.trim().slice(0, 30) : null,
      },
    });

    await logActivity(req.user!.id, 'CREATE_VEHICLE', 'VEHICLE', created.id, `Added new vehicle: ${created.name} (${created.registrationNo})`);
    res.status(201).json(created);
  } catch (error: any) {
    console.error('Error creating vehicle:', error);
    res.status(500).json({ error: 'Failed to create vehicle.' });
  }
});

// GET /api/vehicles/bookings/all - List all vehicle bookings (Admin or faculty)
router.get('/bookings/all', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const isAdmin = req.user?.role === 'ADMIN' || req.user?.role === 'SUPER_ADMIN';
    const whereClause: any = {};
    if (!isAdmin) {
      whereClause.userId = req.user!.id;
    }

    const bookings = await prisma.vehicleBooking.findMany({
      where: whereClause,
      include: {
        vehicle: true,
        user: { select: { id: true, name: true, email: true, phone: true } },
        department: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(bookings);
  } catch (error) {
    console.error('Error fetching vehicle bookings:', error);
    res.status(500).json({ error: 'Failed to fetch vehicle bookings.' });
  }
});

// POST /api/vehicles/bookings - Create new vehicle reservation
router.post('/bookings', authenticate, apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!['FACULTY', 'ADMIN', 'SUPER_ADMIN'].includes(req.user!.role)) {
      res.status(403).json({
        error: 'Only verified faculty members and campus administrators are authorized to submit vehicle requisitions.',
      });
      return;
    }

    const {
      vehicleId,
      tripTitle,
      pickupLocation,
      dropLocation,
      passengerCount,
      tripPurpose,
      coordinatorName,
      coordinatorPhone,
      email,
      startDate,
      endDate,
      departureTime,
      returnTime,
      estimatedKilometers,
      tollPaymentRequired,
      specialRequirements,
      attachmentUrl,
      additionalNotes,
    } = req.body;

    if (!vehicleId || !tripTitle || !pickupLocation || !dropLocation || !startDate || !departureTime || !returnTime) {
      res.status(400).json({ error: 'Missing mandatory trip details. Please fill all required fields.' });
      return;
    }

    if (typeof tripTitle !== 'string' || tripTitle.trim().length < 3 || tripTitle.trim().length > 150) {
      res.status(400).json({ error: 'Trip title must be between 3 and 150 characters.' });
      return;
    }

    if (typeof pickupLocation !== 'string' || pickupLocation.trim().length < 2 || pickupLocation.trim().length > 200) {
      res.status(400).json({ error: 'Pickup location must be between 2 and 200 characters.' });
      return;
    }

    if (typeof dropLocation !== 'string' || dropLocation.trim().length < 2 || dropLocation.trim().length > 200) {
      res.status(400).json({ error: 'Drop location must be between 2 and 200 characters.' });
      return;
    }

    if (!isValidStrictIsoDate(startDate)) {
      res.status(400).json({ error: 'Invalid departure date. Must be YYYY-MM-DD.' });
      return;
    }

    const effectiveEnd = endDate ? String(endDate) : String(startDate);
    if (!isValidStrictIsoDate(effectiveEnd) || effectiveEnd < startDate) {
      res.status(400).json({ error: 'Return date must be a valid YYYY-MM-DD date on or after departure date.' });
      return;
    }

    const todayStr = getLocalIsoDate();
    if (startDate < todayStr) {
      res.status(400).json({ error: 'Cannot submit vehicle requisitions for past dates.' });
      return;
    }

    if (!isValidStrictTime(departureTime) || !isValidStrictTime(returnTime)) {
      res.status(400).json({ error: 'Departure and return times must be valid HH:mm values.' });
      return;
    }

    if (effectiveEnd === startDate && departureTime >= returnTime) {
      res.status(400).json({ error: 'For same-day trips, return time must be strictly after departure time.' });
      return;
    }

    const vehicle = await prisma.vehicle.findUnique({ where: { id: vehicleId } });
    if (!vehicle) {
      res.status(404).json({ error: 'Selected vehicle not found.' });
      return;
    }
    if (vehicle.status !== 'ACTIVE') {
      res.status(400).json({ error: `Selected vehicle is currently marked as ${vehicle.status}.` });
      return;
    }

    const paxCount = Number(passengerCount) || 1;
    if (!Number.isInteger(paxCount) || paxCount < 1 || paxCount > vehicle.capacity) {
      res.status(400).json({
        error: `Passenger count must be between 1 and ${vehicle.capacity} for ${vehicle.name}.`,
      });
      return;
    }

    if (additionalNotes && (typeof additionalNotes !== 'string' || additionalNotes.length > 1000)) {
      res.status(400).json({ error: 'Additional notes cannot exceed 1000 characters.' });
      return;
    }

    const cleanEmail = email ? String(email).trim().toLowerCase() : req.user!.email;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Invalid coordinator email format.' });
      return;
    }

    const newBooking = await prisma.$transaction(async (tx) => {
      // Check collision on the same vehicle for approved trips
      const approvedTrips = await tx.vehicleBooking.findMany({
        where: {
          vehicleId,
          status: 'APPROVED',
          startDate: { lte: effectiveEnd },
        },
      });

      for (const existing of approvedTrips) {
        const existingEnd = existing.endDate || existing.startDate;
        if (startDate <= existingEnd && existing.startDate <= effectiveEnd) {
          if (effectiveEnd !== startDate || existingEnd !== existing.startDate) {
            throw Object.assign(
              new Error(`Vehicle is already reserved for "${existing.tripTitle}" during this schedule.`),
              { statusCode: 409 }
            );
          }
          if (departureTime < existing.returnTime && existing.departureTime < returnTime) {
            throw Object.assign(
              new Error(`Time conflict with approved trip "${existing.tripTitle}" (${existing.departureTime} - ${existing.returnTime}).`),
              { statusCode: 409 }
            );
          }
        }
      }

      // Collision-resistant Booking ID: [TYPE]-[MONTH][YY]-[NUM]-[RAND]
      const now = new Date();
      const monthYear = now.toLocaleString('en-US', { month: 'short' }).toUpperCase() + now.getFullYear().toString().slice(-2);
      const prefix = vehicle.vehicleType === 'BUS' ? 'BUS' : vehicle.vehicleType === 'CAR' ? 'CAR' : 'VAN';
      const totalCount = await tx.vehicleBooking.count();
      const sequenceNum = String(totalCount + 1).padStart(3, '0');
      const uniqueCode = crypto.randomBytes(2).toString('hex').toUpperCase();
      const bookingId = `${prefix}-${monthYear}-${sequenceNum}-${uniqueCode}`;

      return tx.vehicleBooking.create({
        data: {
          bookingId,
          userId: req.user!.id,
          vehicleId,
          departmentId: req.user!.departmentId || null,
          tripTitle: tripTitle.trim(),
          pickupLocation: pickupLocation.trim(),
          dropLocation: dropLocation.trim(),
          passengerCount: paxCount,
          tripPurpose: typeof tripPurpose === 'string' && tripPurpose.trim() ? tripPurpose.trim().slice(0, 60) : 'OFFICIAL_VISIT',
          coordinatorName: typeof coordinatorName === 'string' && coordinatorName.trim() ? coordinatorName.trim().slice(0, 100) : req.user!.name,
          coordinatorPhone: typeof coordinatorPhone === 'string' && coordinatorPhone.trim() ? coordinatorPhone.trim().slice(0, 30) : '+91 98450 00000',
          email: cleanEmail,
          startDate,
          endDate: effectiveEnd,
          departureTime,
          returnTime,
          estimatedKilometers: Math.max(0, Math.min(10000, Number(estimatedKilometers) || 0)),
          tollPaymentRequired: tollPaymentRequired === true || tollPaymentRequired === 'true',
          specialRequirements: typeof specialRequirements === 'string' ? specialRequirements : JSON.stringify(Array.isArray(specialRequirements) ? specialRequirements : []),
          attachmentUrl: typeof attachmentUrl === 'string' && attachmentUrl.startsWith('/uploads/') ? attachmentUrl : null,
          additionalNotes: typeof additionalNotes === 'string' && additionalNotes.trim() ? additionalNotes.trim() : null,
          status: 'PENDING',
          assignedDriverName: vehicle.driverName,
          assignedDriverPhone: vehicle.driverPhone,
        },
        include: {
          vehicle: true,
          department: true,
          user: { select: { email: true, name: true } },
        },
      });
    });

    await logActivity(req.user!.id, 'BOOK_VEHICLE', 'VEHICLE_BOOKING', newBooking.id, `Created trip requisition ${newBooking.bookingId} for ${vehicle.name}`);
    await createNotification(
      req.user!.id,
      'Transport Request Submitted',
      `Trip requisition ${newBooking.bookingId} for ${vehicle.name} (${startDate}) has been submitted for approval.`,
      'INFO'
    );
    sendVehicleNotificationEmail({
      to: newBooking.email,
      facultyEmail: newBooking.user?.email,
      recipientName: newBooking.coordinatorName,
      bookingId: newBooking.bookingId,
      tripTitle: newBooking.tripTitle,
      tripPurpose: newBooking.tripPurpose,
      vehicleName: newBooking.vehicle.name,
      registrationNo: newBooking.vehicle.registrationNo,
      vehicleType: newBooking.vehicle.vehicleType,
      pickupLocation: newBooking.pickupLocation,
      dropLocation: newBooking.dropLocation,
      startDate: newBooking.startDate,
      endDate: newBooking.endDate,
      departureTime: newBooking.departureTime,
      returnTime: newBooking.returnTime,
      passengerCount: newBooking.passengerCount,
      departmentName: newBooking.department?.name,
      coordinatorName: newBooking.coordinatorName,
      coordinatorPhone: newBooking.coordinatorPhone,
      driverName: newBooking.assignedDriverName,
      driverPhone: newBooking.assignedDriverPhone,
      status: 'PENDING',
    }).catch((err) => console.error('Vehicle email dispatch error:', err));

    res.status(201).json(newBooking);
  } catch (error: any) {
    if (error.statusCode === 409) {
      res.status(409).json({ error: error.message });
      return;
    }
    console.error('Error booking vehicle:', error);
    res.status(500).json({ error: 'Failed to submit vehicle reservation.' });
  }
});

// PATCH /api/vehicles/bookings/:id/status - Approve or Reject (Admin only)
router.patch('/bookings/:id/status', authenticate, requireRole('ADMIN', 'SUPER_ADMIN'), apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { status, adminNotes, rejectionReason, assignedDriverName, assignedDriverPhone } = req.body;

    if (!['APPROVED', 'REJECTED', 'CANCELLED', 'COMPLETED'].includes(status)) {
      res.status(400).json({ error: 'Invalid status update.' });
      return;
    }

    const existingBooking = await prisma.vehicleBooking.findUnique({ where: { id } });
    if (!existingBooking) {
      res.status(404).json({ error: 'Vehicle booking not found.' });
      return;
    }

    if (status === 'APPROVED') {
      const effectiveEnd = existingBooking.endDate || existingBooking.startDate;
      const otherApproved = await prisma.vehicleBooking.findMany({
        where: {
          vehicleId: existingBooking.vehicleId,
          status: 'APPROVED',
          id: { not: id },
          startDate: { lte: effectiveEnd },
        },
      });
      for (const other of otherApproved) {
        const otherEnd = other.endDate || other.startDate;
        if (existingBooking.startDate <= otherEnd && other.startDate <= effectiveEnd) {
          const overlapsTime =
            effectiveEnd !== existingBooking.startDate ||
            otherEnd !== other.startDate ||
            (existingBooking.departureTime < other.returnTime && other.departureTime < existingBooking.returnTime);
          if (overlapsTime) {
            res.status(409).json({ error: `Cannot approve: conflicts with approved trip "${other.tripTitle}" (${other.bookingId}).` });
            return;
          }
        }
      }
    }

    const updated = await prisma.vehicleBooking.update({
      where: { id },
      data: {
        status,
        adminNotes: typeof adminNotes === 'string' ? adminNotes.trim().slice(0, 1000) : null,
        rejectionReason: typeof rejectionReason === 'string' ? rejectionReason.trim().slice(0, 500) : null,
        assignedDriverName: typeof assignedDriverName === 'string' && assignedDriverName.trim() ? assignedDriverName.trim().slice(0, 100) : undefined,
        assignedDriverPhone: typeof assignedDriverPhone === 'string' && assignedDriverPhone.trim() ? assignedDriverPhone.trim().slice(0, 30) : undefined,
        approvedById: status === 'APPROVED' ? req.user!.id : null,
        approvedAt: status === 'APPROVED' ? new Date() : null,
      },
      include: {
        vehicle: true,
        department: true,
        user: { select: { email: true, name: true } },
      },
    });

    await logActivity(req.user!.id, `TRIP_${status}`, 'VEHICLE_BOOKING', id, `Trip ${updated.bookingId} status changed to ${status}`);
    if (updated.userId) {
      await createNotification(
        updated.userId,
        `Transport Trip ${status}`,
        `Your trip requisition ${updated.bookingId} (${updated.vehicle.name}) has been marked as ${status}.`,
        status === 'APPROVED' ? 'SUCCESS' : status === 'REJECTED' ? 'WARNING' : 'INFO'
      );
    }
    sendVehicleNotificationEmail({
      to: updated.email,
      facultyEmail: updated.user?.email,
      recipientName: updated.coordinatorName,
      bookingId: updated.bookingId,
      tripTitle: updated.tripTitle,
      tripPurpose: updated.tripPurpose,
      vehicleName: updated.vehicle.name,
      registrationNo: updated.vehicle.registrationNo,
      vehicleType: updated.vehicle.vehicleType,
      pickupLocation: updated.pickupLocation,
      dropLocation: updated.dropLocation,
      startDate: updated.startDate,
      endDate: updated.endDate,
      departureTime: updated.departureTime,
      returnTime: updated.returnTime,
      passengerCount: updated.passengerCount,
      departmentName: updated.department?.name,
      coordinatorName: updated.coordinatorName,
      coordinatorPhone: updated.coordinatorPhone,
      driverName: updated.assignedDriverName,
      driverPhone: updated.assignedDriverPhone,
      status: updated.status as any,
      adminNotes: updated.adminNotes,
      rejectionReason: updated.rejectionReason,
    }).catch((err) => console.error('Vehicle status email dispatch error:', err));

    res.json(updated);
  } catch (error: any) {
    console.error('Error updating trip status:', error);
    res.status(500).json({ error: 'Failed to update trip status.' });
  }
});

// PATCH /api/vehicles/bookings/:id/cancel - User or Admin cancel trip
router.patch('/bookings/:id/cancel', authenticate, apiMutationRateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { reason } = req.body;
    const booking = await prisma.vehicleBooking.findUnique({ where: { id } });
    if (!booking) {
      res.status(404).json({ error: 'Trip booking not found.' });
      return;
    }
    const isAdmin = req.user?.role === 'ADMIN' || req.user?.role === 'SUPER_ADMIN';
    if (!isAdmin && booking.userId !== req.user!.id) {
      res.status(403).json({ error: 'You are not authorized to cancel this booking.' });
      return;
    }
    if (['CANCELLED', 'REJECTED', 'COMPLETED'].includes(booking.status)) {
      res.status(400).json({ error: `Cannot cancel a trip that is already ${booking.status}.` });
      return;
    }
    const effectiveEnd = booking.endDate || booking.startDate;
    if (effectiveEnd < getLocalIsoDate()) {
      res.status(400).json({ error: 'Cannot cancel a past vehicle trip.' });
      return;
    }
    const updated = await prisma.vehicleBooking.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        rejectionReason: typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 500) : 'Cancelled by user',
      },
      include: {
        vehicle: true,
        department: true,
        user: { select: { email: true, name: true } },
      },
    });
    await logActivity(req.user!.id, 'CANCEL_VEHICLE_BOOKING', 'VEHICLE_BOOKING', id, `Cancelled trip ${updated.bookingId}`);
    sendVehicleNotificationEmail({
      to: updated.email,
      facultyEmail: updated.user?.email,
      recipientName: updated.coordinatorName,
      bookingId: updated.bookingId,
      tripTitle: updated.tripTitle,
      tripPurpose: updated.tripPurpose,
      vehicleName: updated.vehicle.name,
      registrationNo: updated.vehicle.registrationNo,
      vehicleType: updated.vehicle.vehicleType,
      pickupLocation: updated.pickupLocation,
      dropLocation: updated.dropLocation,
      startDate: updated.startDate,
      endDate: updated.endDate,
      departureTime: updated.departureTime,
      returnTime: updated.returnTime,
      passengerCount: updated.passengerCount,
      departmentName: updated.department?.name,
      coordinatorName: updated.coordinatorName,
      coordinatorPhone: updated.coordinatorPhone,
      driverName: updated.assignedDriverName,
      driverPhone: updated.assignedDriverPhone,
      status: 'CANCELLED',
      rejectionReason: updated.rejectionReason,
    }).catch((err) => console.error('Vehicle cancel email dispatch error:', err));

    res.json(updated);
  } catch (error: any) {
    console.error('Error cancelling trip:', error);
    res.status(500).json({ error: 'Failed to cancel trip.' });
  }
});

export default router;
