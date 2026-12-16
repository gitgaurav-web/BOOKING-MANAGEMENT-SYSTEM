import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { DEFAULT_BOOKING_TERMS, DEFAULT_EMAIL_GUIDELINES } from '../routes/settings';

const prisma = new PrismaClient();
const WEAK_DEFAULT_PASSWORDS = new Set(['admin123', 'superadmin123', 'faculty123', 'password', '12345678']);

function resolveSeedPassword(envValue: string | undefined, devFallback: string, label: string): string {
  const isProd = process.env.NODE_ENV === 'production';
  const trimmed = envValue?.trim();
  if (!isProd) {
    return trimmed || devFallback;
  }
  if (!trimmed || trimmed.length < 12 || WEAK_DEFAULT_PASSWORDS.has(trimmed.toLowerCase())) {
    console.warn(`[SECURITY] No strong ${label} provided in production. Generating random high-entropy credential (SSO or admin reset required).`);
    return crypto.randomBytes(32).toString('hex');
  }
  return trimmed;
}

export async function ensureDatabaseInitialized(): Promise<void> {
  try {
    const hallCount = await prisma.hall.count();
    const vehicleCount = await prisma.vehicle.count();
    console.log(`[DATABASE] Checking institutional data (halls=${hallCount}, vehicles=${vehicleCount})...`);

    // 1. Ensure all Departments exist
    const departmentsData = [
      { name: 'Computer Science & Engineering', code: 'CSE', description: 'Department of Computer Science & Engineering' },
      { name: 'Artificial Intelligence & Machine Learning', code: 'AIML', description: 'Department of AI & Data Science' },
      { name: 'Information Science & Engineering', code: 'ISE', description: 'Department of Information Science & Engineering' },
      { name: 'Electronics & Communication Engineering', code: 'ECE', description: 'Department of Electronics & Communication' },
      { name: 'Electrical & Electronics Engineering', code: 'EEE', description: 'Department of Electrical & Electronics' },
      { name: 'Mechanical Engineering', code: 'MECH', description: 'Department of Mechanical Engineering' },
      { name: 'CSE (IoT & CyberSecurity with Blockchain)', code: 'CSE-CY', description: 'Department of Cyber Security and IoT' },
      { name: 'Department of Science & Humanities', code: 'S&H', description: 'Department of Science & Humanities' },
      { name: 'Department of Physical Education', code: 'PED', description: 'Department of Physical Education & Sports' },
    ];

    const departments: Record<string, any> = {};
    for (const dept of departmentsData) {
      const created = await prisma.department.upsert({
        where: { code: dept.code },
        update: {},
        create: dept,
      });
      departments[dept.code] = created;
    }

    // 2. Ensure Default Institutional Accounts exist (never overwrites existing custom passwords)
    const adminPassword = resolveSeedPassword(process.env.SEED_ADMIN_PASSWORD, 'admin123', 'SEED_ADMIN_PASSWORD');
    const superAdminPassword = resolveSeedPassword(process.env.SEED_SUPERADMIN_PASSWORD, 'superadmin123', 'SEED_SUPERADMIN_PASSWORD');
    const facultyPassword = resolveSeedPassword(process.env.SEED_FACULTY_PASSWORD, 'faculty123', 'SEED_FACULTY_PASSWORD');

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(adminPassword, salt);
    const superPasswordHash = await bcrypt.hash(superAdminPassword, salt);
    const facultyPasswordHash = await bcrypt.hash(facultyPassword, salt);

    const officialAccounts = [
      {
        name: 'Dr. B. Shadaksharappa',
        email: 'coo@sairamce.edu.in',
        passwordHash: superPasswordHash,
        phone: '+91 98765 00010',
        role: 'SUPER_ADMIN',
        departmentId: null,
      },
      {
        name: 'IQAC Cell',
        email: 'iqac@sairamce.edu.in',
        passwordHash: superPasswordHash,
        phone: '+91 78451 25999',
        role: 'SUPER_ADMIN',
        departmentId: null,
      },
      {
        name: 'Campus Estate Manager',
        email: 'estate.admin@sairamce.edu.in',
        passwordHash,
        phone: '+91 98765 00011',
        role: 'ADMIN',
        departmentId: null,
      },
      {
        name: 'Dr. C. Valarmathi',
        email: 'hod.cse@sairamce.edu.in',
        passwordHash: facultyPasswordHash,
        phone: '+91 98765 00012',
        role: 'FACULTY',
        departmentId: departments['CSE']?.id || null,
      },
      {
        name: 'Dr. C. Sivaprakash',
        email: 'aiml.hod@sairamce.edu.in',
        passwordHash: facultyPasswordHash,
        phone: '+91 98765 00014',
        role: 'FACULTY',
        departmentId: departments['AIML']?.id || null,
      },
      {
        name: 'Dr. Hari Krishna S',
        email: 'hod.hs@sairamce.edu.in',
        passwordHash: facultyPasswordHash,
        phone: '+91 98453 73762',
        role: 'FACULTY',
        departmentId: departments['S&H']?.id || null,
      },
      {
        name: 'Prof. R. Anand',
        email: 'faculty.ece@sairamce.edu.in',
        passwordHash: facultyPasswordHash,
        phone: '+91 98765 00013',
        role: 'FACULTY',
        departmentId: departments['ECE']?.id || null,
      },
    ];

    for (const acc of officialAccounts) {
      await prisma.user.upsert({
        where: { email: acc.email },
        update: {},
        create: {
          name: acc.name,
          email: acc.email,
          passwordHash: acc.passwordHash,
          phone: acc.phone,
          role: acc.role,
          departmentId: acc.departmentId,
          status: 'ACTIVE',
        },
      });
    }

    if (hallCount === 0) {
    // 3. Featured Campus Halls
    await prisma.hall.upsert({
      where: { code: 'SEMINAR-HALL-01' },
      update: {},
      create: {
        name: 'Leo Muthu Central Seminar Hall',
        code: 'SEMINAR-HALL-01',
        location: 'Administrative & Academic Block, 2nd Floor',
        description: 'Well-acoustic premier auditorium named in honor of Founder Chairman MJF. Ln. Leo Muthu. Outfitted for state and national conferences, convocations, project expos, and academic symposiums.',
        capacity: 350,
        image: '/images/seminar-hall-stage.jpg',
        facilities: JSON.stringify([
          'Acoustic Audio System',
          'Dual Laser HD Projectors',
          'Central Air Conditioning (HVAC)',
          'Stage Lighting & Podium',
          'Motorized Drop-down Screens',
          'Dedicated Green Room',
          'High-Speed Wi-Fi',
          'Audio-Visual Control Booth',
          'Wireless Handheld & Collar Mics',
          'DG Generator Backup',
        ]),
        status: 'ACTIVE',
      },
    });

    await prisma.hall.upsert({
      where: { code: 'AV-HALL-02' },
      update: {},
      create: {
        name: 'Sir M. Visvesvaraya AV Hall',
        code: 'AV-HALL-02',
        location: 'Engineering Media Center, Ground Floor',
        description: 'Advanced multimedia presentation and interactive lecture theatre equipped with smart displays, acoustic baffling, and hybrid video conferencing infrastructure.',
        capacity: 150,
        image: 'https://images.unsplash.com/photo-1517457373958-b7bdd4587205?auto=format&fit=crop&w=1200&q=80',
        facilities: JSON.stringify([
          'Interactive Smart Display / 4K Screen',
          'Dolby Digital Surround Speakers',
          'Full Split Climate Control',
          'Video Conferencing Rig',
          'Hybrid Classroom Webcams',
          'Smart Presentation Podium',
          'High-Speed Wi-Fi',
          'Wireless Presentation Clicker',
          'Uninterrupted UPS Power',
        ]),
        status: 'ACTIVE',
      },
    });
    } // end if (hallCount === 0)

    if (vehicleCount === 0) {
    // 3b. Sairam Campus Transport Fleet (CTVRP)
    await prisma.vehicle.upsert({
      where: { registrationNo: 'KA-51-E-7707' },
      update: {},
      create: {
        name: 'Leo Muthu Deluxe Campus Bus (Bus 07)',
        registrationNo: 'KA-51-E-7707',
        vehicleType: 'BUS',
        capacity: 55,
        fuelType: 'DIESEL',
        acAvailable: true,
        image: 'https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&w=1200&q=80',
        features: JSON.stringify([
          'High-Back Pushback Seats',
          'Central HVAC Air Conditioning',
          'Dual Front & Cabin Dashcams',
          'First Aid Emergency Kit',
          'PA Announcement Audio System',
          'Speed Governor 60 km/h',
          'Fire Extinguisher',
        ]),
        status: 'ACTIVE',
        driverName: 'Mr. Murugan R',
        driverPhone: '+91 98451 22301',
      },
    });

    await prisma.vehicle.upsert({
      where: { registrationNo: 'KA-51-M-2026' },
      update: {},
      create: {
        name: 'Executive Official Staff Car (Innova Crysta)',
        registrationNo: 'KA-51-M-2026',
        vehicleType: 'CAR',
        capacity: 7,
        fuelType: 'DIESEL',
        acAvailable: true,
        image: 'https://images.unsplash.com/photo-1549399542-7e3f8b79c341?auto=format&fit=crop&w=1200&q=80',
        features: JSON.stringify([
          'Captain Leather Seats',
          'Automatic Climate Control',
          'Fastag Enabled',
          'Dash Camera & Reverse Sensor',
          'Spacious Luggage Boot',
          'GPS Real-Time Tracking',
        ]),
        status: 'ACTIVE',
        driverName: 'Mr. Venkatesh K',
        driverPhone: '+91 98451 22302',
      },
    });

    await prisma.vehicle.upsert({
      where: { registrationNo: 'KA-51-T-1414' },
      update: {},
      create: {
        name: 'Department Field & Project Van (Force Traveller)',
        registrationNo: 'KA-51-T-1414',
        vehicleType: 'VAN',
        capacity: 14,
        fuelType: 'DIESEL',
        acAvailable: true,
        image: 'https://images.unsplash.com/photo-1570125909232-eb263c188f7e?auto=format&fit=crop&w=1200&q=80',
        features: JSON.stringify([
          'Individual Reclining Seats',
          'First Aid Kit',
          'Roof Luggage Carrier',
          'Emergency Glass Breaker',
          'Dual AC Blowers',
        ]),
        status: 'ACTIVE',
        driverName: 'Mr. Shankar G',
        driverPhone: '+91 98451 22303',
      },
    });
    } // end if (vehicleCount === 0)

    // 4. Default Institutional Settings, Rules & Regulations (creates missing keys without overwriting admin edits)
    const defaultSettings: Record<string, string> = {
      siteName: 'Sri Sairam College Facility Booking Portal',
      institutionName: 'Sri Sairam College of Engineering',
      contactEmail: 'iqac@sairamce.edu.in',
      contactPhone: '080-27830221',
      address: 'Sai Leo Nagar, Guddanahalli Village, Samandur Post, Anekal, Bengaluru, Karnataka - 562106',
      academicSession: 'Academic Session 2026-27',
      accreditationText: 'Approved by AICTE · Affiliated to VTU Belagavi · NAAC Accredited',
      allowedEmailDomain: 'sairamce.edu.in',
      requireAdminApproval: 'true',
      requireUserApproval: 'true',
      allowWeekendBookings: 'true',
      allowHolidayBookings: 'false',
      emailNotificationsEnabled: 'true',
      publicUpcomingDisplay: 'EVENT_TITLE',
      minAdvanceNoticeDays: '0',
      maxAdvanceNoticeDays: '60',
      iqacNotificationEmail: 'iqac@sairamce.edu.in',
      storeNotificationEmail: 'store@sairamce.edu.in',
      bookingTermsAndConditions: JSON.stringify(DEFAULT_BOOKING_TERMS),
      emailHeaderTitle: 'SRI SAIRAM COLLEGE OF ENGINEERING',
      emailHeaderSubtitle: 'Central Facilities Office • Official Campus Reservation Service',
      emailApprovedHeadline: 'Your Facility Reservation is Confirmed!',
      emailApprovedMessage: 'Great news! Your booking request for {hallName} has been approved by the administration. Your official Event Gate Pass & Entry Ticket is attached to this email as a PDF.',
      emailPendingHeadline: 'Booking Request Received & Under Review',
      emailPendingMessage: 'Thank you for submitting your booking request. Your reservation for {hallName} has been received and is currently under review by the Central Facilities Office. You will receive a confirmation once it is approved.',
      emailRejectedHeadline: 'Booking Request Could Not Be Approved',
      emailRejectedMessage: 'We regret to inform you that your reservation request for {hallName} on {bookingDate} could not be approved at this time.',
      emailCancelledHeadline: 'Facility Reservation Cancelled',
      emailCancelledMessage: 'This is to inform you that your reservation for {hallName} on {bookingDate} has been cancelled. The facility has been released and is open for other campus events.',
      emailGuidelinesTitle: 'Important Guidelines for Faculty Coordinator:',
      emailFacultyGuidelines: JSON.stringify(DEFAULT_EMAIL_GUIDELINES),
      emailFooterLine1: 'Central Facilities Office • Sri Sairam College of Engineering',
      emailFooterLine2: 'Sai Leo Nagar, Guddanahalli Village, Anekal, Bengaluru, Karnataka • Helpdesk: facilities@sairamce.edu.in',
    };

    for (const [key, value] of Object.entries(defaultSettings)) {
      await prisma.systemSetting.upsert({
        where: { key },
        update: {},
        create: { key, value },
      });
    }

    console.log('[DATABASE] Campus halls, fleet vehicles, departments, rules & regulations, and institutional accounts verified.');
  } catch (error) {
    console.error('[DATABASE INIT WARNING]: Could not auto-seed database:', error);
  }
}
