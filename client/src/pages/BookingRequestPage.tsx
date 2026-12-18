import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Building2,
  Users,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Send,
  ArrowLeft,
  FileCheck,
  FileText,
  X,
  Award,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { apiRequest, getAuthToken } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useSettings, parseBookingTerms, parseBookingPurposes } from '../contexts/SettingsContext';
import { Hall, Department } from '../types';

export const BookingRequestPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, updateUserPhone } = useAuth();
  const { settings } = useSettings();

  const [halls, setHalls] = useState<Hall[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [successBookingId, setSuccessBookingId] = useState<string | null>(null);

  // Form State
  const todayIso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const initialDateParam = searchParams.get('date');
  const safeInitialDate = initialDateParam && initialDateParam >= todayIso ? initialDateParam : '';

  const [hallId, setHallId] = useState<string>('');
  const [bookingDate, setBookingDate] = useState<string>(safeInitialDate);
  const [isMultiDay, setIsMultiDay] = useState<boolean>(false);
  const [endDate, setEndDate] = useState<string>('');
  const initialSlot = searchParams.get('slot') || 'FULL_DAY';
  const [bookingType, setBookingType] = useState<string>(initialSlot);
  const [startTime, setStartTime] = useState<string>(
    initialSlot === 'MORNING' ? '09:00' : initialSlot === 'AFTERNOON' ? '13:00' : '09:00'
  );
  const [endTime, setEndTime] = useState<string>(
    initialSlot === 'MORNING' ? '13:00' : initialSlot === 'AFTERNOON' ? '17:00' : '17:00'
  );
  const [eventName, setEventName] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [purpose, setPurpose] = useState<string>('');
  const [departmentId, setDepartmentId] = useState<string>('');
  const [participantCount, setParticipantCount] = useState<number>(100);
  const [guestCount, setGuestCount] = useState<number | ''>('');
  const [stageSeatingCount, setStageSeatingCount] = useState<number | ''>('');
  const [mementoCount, setMementoCount] = useState<number | ''>('');
  const [coordinatorName, setCoordinatorName] = useState<string>(user?.name || '');
  const [contactNumber, setContactNumber] = useState<string>(user?.phone || '');
  const [email, setEmail] = useState<string>(user?.email || '');
  const [specialRequirements, setSpecialRequirements] = useState<string[]>([]);
  const [otherCustomReq, setOtherCustomReq] = useState<string>('');
  const [attachmentUrl, setAttachmentUrl] = useState<string>('');
  const [uploadingFile, setUploadingFile] = useState<boolean>(false);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [additionalNotes, setAdditionalNotes] = useState<string>('');
  const [acceptedTerms, setAcceptedTerms] = useState<boolean>(false);

  const clearFieldError = (fieldKey: string) => {
    if (fieldErrors[fieldKey]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[fieldKey];
        return next;
      });
    }
    if (error) {
      setError(null);
    }
  };

  const loadFormData = async () => {
    try {
      setLoading(true);
      const [hallsData, deptsData] = await Promise.all([
        apiRequest<Hall[]>('/halls'),
        apiRequest<Department[]>('/users/departments'),
      ]);
      setHalls(hallsData);
      setDepartments(deptsData);

      const targetHallParam = searchParams.get('hall');
      let chosenHallId = '';
      if (targetHallParam && hallsData.length > 0) {
        const found = hallsData.find(
          (h) =>
            h.name.toLowerCase().includes(targetHallParam.toLowerCase()) ||
            h.id === targetHallParam
        );
        if (found) {
          chosenHallId = found.id;
        }
      }
      if (!chosenHallId && hallsData.length > 0) {
        chosenHallId = hallsData[0].id;
      }
      setHallId(chosenHallId);

      const defaultDept = user?.departmentId || (deptsData.length > 0 ? deptsData[0].id : '');
      setDepartmentId(defaultDept);

      if (user?.name && !coordinatorName) setCoordinatorName(user.name);
      if (user?.phone && !contactNumber) setContactNumber(user.phone);
      if (user?.email && !email) setEmail(user.email);
    } catch (err: any) {
      setError(err.message || 'Failed to load form dependencies');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFormData();
  }, []);

  useEffect(() => {
    if (!user) return;
    setCoordinatorName((prev) => prev || user.name || '');
    setContactNumber((prev) => prev || user.phone || '');
    setEmail((prev) => prev || user.email || '');
  }, [user]);

  // Live availability check to immediately detect & highlight blocked dates, holidays or conflicts in RED
  useEffect(() => {
    if (!hallId || !bookingDate || bookingDate < todayIso) return;

    let isMounted = true;
    const checkAvailabilityLive = async () => {
      try {
        const effEnd = isMultiDay && endDate && endDate >= bookingDate ? endDate : bookingDate;
        const res = await apiRequest<{ availability?: Record<string, Record<string, any>> }>(
          `/availability?hallId=${hallId}&startDate=${bookingDate}&endDate=${effEnd}`
        );

        if (!isMounted) return;

        if (res?.availability) {
          for (const [dStr, hallsOnDate] of Object.entries(res.availability)) {
            const hallAvail = hallsOnDate[hallId];
            if (hallAvail && hallAvail.status !== 'AVAILABLE' && hallAvail.status !== 'PARTIAL') {
              let reasonMsg = '';
              if (hallAvail.status === 'BLOCKED') {
                reasonMsg = `Date is blocked: ${hallAvail.reason || 'EXAMINATION / Institutional reservation'}`;
              } else if (hallAvail.status === 'HOLIDAY') {
                reasonMsg = `Date is an official holiday: ${hallAvail.reason || 'Campus Holiday'}`;
              } else if (hallAvail.status === 'MAINTENANCE') {
                reasonMsg = `Facility under maintenance: ${hallAvail.reason || 'Scheduled maintenance'}`;
              } else if (hallAvail.status === 'BOOKED') {
                reasonMsg = `Facility is already fully booked on ${dStr}`;
              }

              if (reasonMsg) {
                setFieldErrors((prev) => ({ ...prev, bookingDate: reasonMsg }));
                setError(reasonMsg);
                return;
              }
            }
          }
        }
      } catch (e) {
        // Silently ignore during live check
      }
    };

    const timer = setTimeout(checkAvailabilityLive, 300);
    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [hallId, bookingDate, endDate, isMultiDay, todayIso]);

  const handleBookingTypeChange = (type: string) => {
    setBookingType(type);
    clearFieldError('bookingType');
    clearFieldError('startTime');
    clearFieldError('endTime');
    if (type === 'FULL_DAY') {
      setStartTime('09:00');
      setEndTime('17:00');
    } else if (type === 'MORNING') {
      setStartTime('09:00');
      setEndTime('13:00');
    } else if (type === 'AFTERNOON') {
      setStartTime('13:00');
      setEndTime('17:00');
    }
  };

  const REQUIREMENT_CATEGORY_CHILDREN: Record<string, string[]> = {
    Microphone: ['Handheld Cordless Mic', 'Collar / Lapel Mic', 'Podium Gooseneck Mic'],
    'Audio System': ['Still Photography', 'HD Video Recording', 'Live Video Telecast', 'Stage Return Monitors', 'Recording'],
    Projector: ['Stage HDMI Interface', 'Wireless Presentation Clicker', 'Dual Screen Display'],
    'Stage Lighting': ['Stage Focus Lights', 'Dignitary Stage Chairs', 'Podium Stand & Banner Frame'],
  };

  const customCatalogItems = (settings.customEquipmentCatalog || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  const buildCleanSpecialRequirements = (selected: string[], customText: string): string[] => {
    const isOtherActive = selected.includes('Other');
    const customCatalogSet = new Set(customCatalogItems.map((c) => c.toLowerCase()));

    const cleaned: string[] = [];
    const seen = new Set<string>();
    const addUnique = (val: string) => {
      const trimmed = val.trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      cleaned.push(trimmed);
    };

    for (const item of selected) {
      const trimmed = item.trim();
      if (!trimmed) continue;
      const lower = trimmed.toLowerCase();
      // Never leak bare 'Other' category toggle or unchecked custom catalog chips
      if (lower === 'other') continue;
      if (!isOtherActive && customCatalogSet.has(lower)) continue;

      // Replace generic category wrapper if any specific child inside it was chosen
      const children = REQUIREMENT_CATEGORY_CHILDREN[trimmed];
      if (children && children.some((child) => selected.includes(child))) {
        continue;
      }

      addUnique(trimmed);
    }

    if (isOtherActive && customText.trim()) {
      addUnique(`Other: ${customText.trim()}`);
    }

    return cleaned;
  };

  const selectedRequirementsPreview = buildCleanSpecialRequirements(specialRequirements, otherCustomReq);

  const toggleRequirement = (req: string) => {
    if (specialRequirements.includes(req)) {
      let itemsToRemove: string[] = [req];
      if (REQUIREMENT_CATEGORY_CHILDREN[req]) {
        itemsToRemove = [...itemsToRemove, ...REQUIREMENT_CATEGORY_CHILDREN[req]];
      } else if (req === 'Other') {
        itemsToRemove = [...itemsToRemove, ...customCatalogItems];
        setOtherCustomReq('');
      }
      setSpecialRequirements(specialRequirements.filter((r) => !itemsToRemove.includes(r)));
    } else {
      setSpecialRequirements([...specialRequirements, req]);
    }
  };

  const MAX_UPLOAD_BYTES = 1 * 1024 * 1024; // 1 MB strict institutional limit

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_UPLOAD_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
      const msg = `Selected file (${sizeMb} MB) exceeds the 1 MB limit. Please compress the file under 1 MB yourself, preview it to verify readability, and upload again.`;
      setUploadError(msg);
      setError(msg);
      e.target.value = '';
      return;
    }

    try {
      setUploadingFile(true);
      setUploadError(null);
      setError(null);
      const formData = new FormData();
      formData.append('file', file);

      const token = getAuthToken();
      const res = await fetch('/api/upload', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to upload document');
      }

      setAttachmentUrl(data.url);
      setUploadedFileName(data.originalName || file.name);
    } catch (err: any) {
      const msg = err.message || 'File upload failed';
      setUploadError(msg);
      setError(msg);
      e.target.value = '';
    } finally {
      setUploadingFile(false);
    }
  };

  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};

    if (!hallId) {
      errors.hallId = 'Please select a facility hall.';
    }

    if (!bookingDate) {
      errors.bookingDate = 'Reservation date is required.';
    } else if (bookingDate < todayIso) {
      errors.bookingDate = 'Cannot book dates in the past. Please select today or an upcoming future date.';
    }

    if (isMultiDay) {
      if (!endDate) {
        errors.endDate = 'End date is required for multi-day events.';
      } else if (endDate < bookingDate) {
        errors.endDate = 'End date cannot be earlier than start date.';
      }
    }

    if (bookingType === 'CUSTOM') {
      if (!startTime) {
        errors.startTime = 'Start time is required for custom times.';
      }
      if (!endTime) {
        errors.endTime = 'End time is required for custom times.';
      }
      if (startTime && endTime && startTime >= endTime) {
        errors.endTime = 'End time must be after start time.';
      }
    }

    // For today's date: verify that start time has not already passed
    if (bookingDate === todayIso) {
      const now = new Date();
      const currentHours = String(now.getHours()).padStart(2, '0');
      const currentMinutes = String(now.getMinutes()).padStart(2, '0');
      const currentTimeStr = `${currentHours}:${currentMinutes}`;

      const effectiveStart = bookingType === 'CUSTOM' ? startTime : (bookingType === 'AFTERNOON' ? '13:00' : '09:00');
      if (effectiveStart && effectiveStart <= currentTimeStr) {
        if (bookingType === 'CUSTOM') {
          errors.startTime = `Start time must be after the current time (${currentTimeStr}).`;
        } else {
          errors.bookingType = `The selected slot starts at ${effectiveStart}, which has already passed today (current time: ${currentTimeStr}). Please select an upcoming slot or Custom Times.`;
        }
      }
    }

    if (!eventName.trim()) {
      errors.eventName = 'Event Name / Title is required.';
    }

    if (!departmentId) {
      errors.departmentId = 'Host department is required.';
    }

    if (!purpose.trim()) {
      errors.purpose = 'Purpose of reservation is required.';
    }

    const pCountNum = Number(participantCount);
    if (!Number.isInteger(pCountNum) || pCountNum <= 0 || pCountNum > 2000) {
      errors.participantCount = 'Expected attendees must be a whole number between 1 and 2000.';
    }

    if (guestCount === '' || Number(guestCount) < 0 || !Number.isInteger(Number(guestCount))) {
      errors.guestCount = 'Please enter the number of VIP Guests (enter 0 if none).';
    }

    if (stageSeatingCount === '' || Number(stageSeatingCount) < 0 || !Number.isInteger(Number(stageSeatingCount))) {
      errors.stageSeatingCount = 'Please enter Stage & VIP Seating count (enter 0 if none).';
    }

    if (!coordinatorName.trim()) {
      errors.coordinatorName = 'Coordinator name is required.';
    }

    const phoneDigits = contactNumber.replace(/\D/g, '');
    if (!contactNumber.trim()) {
      errors.contactNumber = 'Contact phone number is required.';
    } else if (!/^[0-9+\s()-]{10,20}$/.test(contactNumber.trim()) || phoneDigits.length < 10 || phoneDigits.length > 15) {
      errors.contactNumber = 'Please provide a valid contact number (10 to 15 digits).';
    }

    const cleanEmail = email.trim().toLowerCase();
    const allowedDomain = (settings.allowedEmailDomain || 'sairamce.edu.in').trim().toLowerCase().replace(/^@/, '') || 'sairamce.edu.in';
    if (!cleanEmail) {
      errors.email = 'Official email address is required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      errors.email = 'Please provide a valid institutional email address.';
    } else if (!cleanEmail.endsWith(`@${allowedDomain}`)) {
      errors.email = `Access Denied: Must be an official @${allowedDomain} email (personal @gmail.com addresses are blocked).`;
    }

    if (!acceptedTerms) {
      errors.acceptedTerms = 'You must read and agree to the Facility Usage Terms & Conditions.';
    }

    setFieldErrors(errors);

    if (Object.keys(errors).length > 0) {
      const fieldLabels: Record<string, string> = {
        hallId: 'Facility Hall',
        bookingDate: 'Reservation Date',
        endDate: 'Multi-Day End Date',
        startTime: 'Start Time',
        endTime: 'End Time',
        eventName: 'Event Name / Title',
        departmentId: 'Host Department',
        purpose: 'Purpose of Reservation',
        participantCount: 'Expected Attendees',
        guestCount: 'No. of Guests (VIP Dignitaries)',
        stageSeatingCount: 'No. of Seating on Stage (VIP Dais)',
        coordinatorName: 'Coordinator Name',
        contactNumber: 'Contact Phone Number',
        email: 'Official Email Address',
        acceptedTerms: 'Facility Usage Terms & Conditions Agreement',
      };

      const missingList = Object.keys(errors)
        .map((k) => fieldLabels[k] || k)
        .join(', ');

      setError(`Please complete the following required fields: ${missingList}.`);

      // Automatically scroll to the first invalid field
      const firstFieldKey = Object.keys(errors)[0];
      const element = document.getElementById(`field-${firstFieldKey}`);
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        element.focus();
      }

      return false;
    }

    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!user) {
      navigate('/login?redirect=/book');
      return;
    }

    if (!validateForm()) {
      return;
    }

    try {
      setSubmitting(true);
      const finalSpecialRequirements = buildCleanSpecialRequirements(specialRequirements, otherCustomReq);

      const payload = {
        hallId,
        bookingDate,
        endDate: isMultiDay && endDate ? endDate : null,
        bookingType,
        startTime,
        endTime,
        eventName: eventName.trim(),
        description: description.trim(),
        purpose: purpose.trim(),
        departmentId: departmentId || null,
        participantCount: Number(participantCount) > 0 ? Number(participantCount) : 50,
        guestCount: Number(guestCount) || 0,
        stageSeatingCount: Number(stageSeatingCount) || 0,
        mementoCount: Number(mementoCount) || 0,
        coordinatorName: coordinatorName.trim(),
        contactNumber: contactNumber.trim(),
        email: email.trim(),
        specialRequirements: finalSpecialRequirements,
        attachmentUrl: attachmentUrl || null,
        additionalNotes: additionalNotes.trim(),
      };

      const res = await apiRequest<{ bookingId: string; updatedUserPhone?: string | null }>('/bookings', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (res.updatedUserPhone) {
        updateUserPhone(res.updatedUserPhone);
      }

      setSuccessBookingId(res.bookingId);
      confetti({
        particleCount: 80,
        spread: 60,
        origin: { y: 0.6 },
      });
    } catch (err: any) {
      const msg = err.message || 'Failed to submit booking request.';
      setError(msg);

      // Automatically highlight matching field in RED
      const newErrors: Record<string, string> = { ...fieldErrors };
      const lower = msg.toLowerCase();

      if (
        lower.includes('blocked') ||
        lower.includes('holiday') ||
        lower.includes('weekend') ||
        lower.includes('date') ||
        lower.includes('day') ||
        lower.includes('examination')
      ) {
        newErrors.bookingDate = msg;
        if (isMultiDay) newErrors.endDate = msg;
      }
      if (
        lower.includes('conflict') ||
        lower.includes('already booked') ||
        lower.includes('slot') ||
        lower.includes('occupied') ||
        lower.includes('reserved')
      ) {
        newErrors.bookingDate = msg;
        newErrors.bookingType = msg;
        newErrors.hallId = 'Selected facility schedule conflict.';
      }
      if (lower.includes('facility') || lower.includes('hall')) {
        newErrors.hallId = msg;
      }
      if (lower.includes('time') || lower.includes('24-hour')) {
        newErrors.startTime = msg;
        newErrors.endTime = msg;
      }
      if (lower.includes('event name') || lower.includes('title')) {
        newErrors.eventName = msg;
      }
      if (lower.includes('department')) {
        newErrors.departmentId = msg;
      }
      if (lower.includes('participant') || lower.includes('capacity')) {
        newErrors.participantCount = msg;
      }
      if (lower.includes('email')) {
        newErrors.email = msg;
      }
      if (lower.includes('phone') || lower.includes('contact')) {
        newErrors.contactNumber = msg;
      }
      if (lower.includes('coordinator')) {
        newErrors.coordinatorName = msg;
      }
      if (lower.includes('terms') || lower.includes('condition')) {
        newErrors.acceptedTerms = msg;
      }

      setFieldErrors(newErrors);

      const firstKey = Object.keys(newErrors)[0];
      if (firstKey) {
        const el = document.getElementById(`field-${firstKey}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el.focus();
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (successBookingId) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-6">
        <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto shadow-md">
          <CheckCircle2 className="w-8 h-8" />
        </div>
        <div className="space-y-2">
          <h2 className="text-3xl font-extrabold text-slate-900 dark:text-white">
            Booking Request Submitted!
          </h2>
          <p className="text-slate-600 dark:text-slate-400 text-sm">
            Your reservation request has been registered and is waiting for administrator approval.
          </p>
        </div>

        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm max-w-md mx-auto text-left space-y-3">
          <div className="flex justify-between items-center pb-3 border-b border-slate-100 dark:border-slate-800">
            <span className="text-xs text-slate-400 font-semibold uppercase">Booking ID</span>
            <span className="font-mono text-base font-bold text-blue-600 dark:text-blue-400">
              {successBookingId}
            </span>
          </div>
          <div className="text-xs space-y-1 text-slate-600 dark:text-slate-300">
            <p>
              <strong className="text-slate-800 dark:text-slate-200">Hall:</strong>{' '}
              {halls.find((h) => h.id === hallId)?.name}
            </p>
            <p>
              <strong className="text-slate-800 dark:text-slate-200">Date:</strong> {bookingDate}
            </p>
            <p>
              <strong className="text-slate-800 dark:text-slate-200">Slot:</strong> {startTime} -{' '}
              {endTime} ({bookingType.replace('_', ' ')})
            </p>
            <p>
              <strong className="text-slate-800 dark:text-slate-200">Event:</strong> {eventName}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-4">
          <button
            onClick={() => navigate('/user/bookings')}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition shadow-md"
          >
            Track in My Bookings
          </button>
          <button
            onClick={() => navigate('/availability')}
            className="px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-800 dark:text-slate-200 font-semibold text-xs transition"
          >
            Check Calendar
          </button>
        </div>
      </div>
    );
  }

  const selectedHallObj = halls.find((h) => h.id === hallId);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Page Header */}
      <div>
        <button
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white mb-2"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </button>
        <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white">
          Request Facility Booking
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Reserve Seminar Hall or AV Hall for institutional programs. Capacity is purely informational—the entire facility is booked for your approved date.
        </p>
      </div>

      {error && (
        <div className="p-4 sm:p-5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border-2 border-rose-400 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs shadow-sm space-y-2 animate-fade-in">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 shrink-0 text-rose-600 mt-0.5" />
            <div className="space-y-1">
              <p className="font-extrabold text-sm text-rose-900 dark:text-rose-100">
                {Object.keys(fieldErrors).some((k) =>
                  ['eventName', 'departmentId', 'purpose', 'coordinatorName', 'contactNumber', 'email', 'acceptedTerms'].includes(k)
                )
                  ? 'Action Required: Incomplete Booking Details (Please complete all red fields)'
                  : error && (error.toLowerCase().includes('blocked') || error.toLowerCase().includes('holiday') || error.toLowerCase().includes('weekend') || error.toLowerCase().includes('conflict') || error.toLowerCase().includes('examination'))
                  ? 'Schedule / Date Notice: Selected Date Cannot Be Booked'
                  : 'Notice: Form Submission Issue'}
              </p>
              <p className="text-slate-700 dark:text-slate-300 font-medium">{error}</p>
            </div>
          </div>
          {Object.keys(fieldErrors).length > 0 && (
            <div className="pt-2 border-t border-rose-200 dark:border-rose-900/60 pl-8">
              <span className="font-semibold text-rose-900 dark:text-rose-200 block mb-1">
                Please complete the missing or conflicting fields highlighted in red below:
              </span>
              <div className="flex flex-wrap gap-2">
                {Object.entries(fieldErrors).map(([key, msg]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      const el = document.getElementById(`field-${key}`);
                      if (el) {
                        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        el.focus();
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-100 dark:bg-rose-900/60 hover:bg-rose-200 dark:hover:bg-rose-800 text-rose-900 dark:text-rose-100 font-semibold text-[11px] border border-rose-300 dark:border-rose-700 transition cursor-pointer"
                  >
                    <span>👉 {msg}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Form */}
      <form
        onSubmit={handleSubmit}
        noValidate
        className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-8"
      >
        {/* Step 1: Hall & Date Selection */}
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-blue-600" />
            <span>1. Facility & Schedule</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {/* Hall Selection */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Select Facility <span className="text-rose-500">*</span>
              </label>
              <select
                id="field-hallId"
                value={hallId}
                onChange={(e) => {
                  setHallId(e.target.value);
                  clearFieldError('hallId');
                }}
                className={`w-full px-4 py-2.5 rounded-xl border bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:outline-hidden transition ${
                  fieldErrors.hallId
                    ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50/10'
                    : 'border-slate-300 dark:border-slate-700 focus:ring-blue-500'
                }`}
              >
                {halls.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} (~{h.capacity} seats capacity)
                  </option>
                ))}
              </select>
              {fieldErrors.hallId && (
                <p className="text-xs text-rose-500 font-semibold mt-1.5 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.hallId}</span>
                </p>
              )}
              {selectedHallObj && !fieldErrors.hallId && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Location: {selectedHallObj.location}
                </p>
              )}
            </div>

            {/* Date Selection */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {isMultiDay ? 'Start Date' : 'Reservation Date'} <span className="text-rose-500">*</span>
                </label>
                <label className="flex items-center gap-1.5 text-xs text-blue-600 dark:text-blue-400 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isMultiDay}
                    onChange={(e) => {
                      setIsMultiDay(e.target.checked);
                      if (!e.target.checked) {
                        setEndDate('');
                        clearFieldError('endDate');
                      }
                    }}
                    className="rounded text-blue-600 h-3.5 w-3.5"
                  />
                  <span>Multi-Day Event?</span>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <input
                    id="field-bookingDate"
                    type="date"
                    min={todayIso}
                    value={bookingDate}
                    onChange={(e) => {
                      setBookingDate(e.target.value);
                      clearFieldError('bookingDate');
                    }}
                    className={`w-full px-4 py-2.5 rounded-xl border bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:outline-hidden transition ${
                      fieldErrors.bookingDate
                        ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50/10'
                        : 'border-slate-300 dark:border-slate-700 focus:ring-blue-500'
                    }`}
                  />
                  {fieldErrors.bookingDate && (
                    <p className="text-xs text-rose-500 font-semibold mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{fieldErrors.bookingDate}</span>
                    </p>
                  )}
                </div>

                {isMultiDay && (
                  <div>
                    <input
                      id="field-endDate"
                      type="date"
                      min={bookingDate || todayIso}
                      value={endDate}
                      onChange={(e) => {
                        setEndDate(e.target.value);
                        clearFieldError('endDate');
                      }}
                      placeholder="End Date"
                      className={`w-full px-4 py-2.5 rounded-xl border bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:outline-hidden transition ${
                        fieldErrors.endDate
                          ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50/10'
                          : 'border-blue-400 dark:border-blue-600 focus:ring-blue-500'
                      }`}
                    />
                    {fieldErrors.endDate && (
                      <p className="text-xs text-rose-500 font-semibold mt-1 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{fieldErrors.endDate}</span>
                      </p>
                    )}
                  </div>
                )}
              </div>
              {isMultiDay && !fieldErrors.endDate && (
                <p className="text-[11px] text-blue-600 dark:text-blue-400 mt-1">
                  Full hall will be booked consecutively across all dates in this range.
                </p>
              )}
            </div>
          </div>

          {/* Time Slot Type */}
          <div className="mt-5 space-y-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Booking Duration & Slot
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { id: 'FULL_DAY', label: 'Full Day', sub: '09:00 - 17:00' },
                { id: 'MORNING', label: 'Morning Slot', sub: '09:00 - 13:00' },
                { id: 'AFTERNOON', label: 'Afternoon Slot', sub: '13:00 - 17:00' },
                { id: 'CUSTOM', label: 'Custom Times', sub: 'Specify hours' },
              ].map((slot) => (
                <button
                  type="button"
                  key={slot.id}
                  onClick={() => handleBookingTypeChange(slot.id)}
                  className={`p-3 rounded-xl border text-left transition ${
                    bookingType === slot.id
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-950 dark:text-blue-100 ring-1 ring-blue-600'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <span className="font-bold text-xs block">{slot.label}</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                    {slot.sub}
                  </span>
                </button>
              ))}
            </div>
            {fieldErrors.bookingType && (
              <p className="text-xs text-rose-500 font-semibold mt-1.5 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{fieldErrors.bookingType}</span>
              </p>
            )}

            {bookingType === 'CUSTOM' && (
              <div className="grid grid-cols-2 gap-4 pt-2">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">
                    Start Time <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="field-startTime"
                    type="time"
                    value={startTime}
                    onChange={(e) => {
                      setStartTime(e.target.value);
                      clearFieldError('startTime');
                    }}
                    className={`w-full px-3 py-2 rounded-lg border bg-white dark:bg-slate-800 text-sm ${
                      fieldErrors.startTime
                        ? 'border-rose-500 ring-2 ring-rose-500/20'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  />
                  {fieldErrors.startTime && (
                    <p className="text-xs text-rose-500 font-semibold mt-1">
                      {fieldErrors.startTime}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">
                    End Time <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="field-endTime"
                    type="time"
                    value={endTime}
                    onChange={(e) => {
                      setEndTime(e.target.value);
                      clearFieldError('endTime');
                    }}
                    className={`w-full px-3 py-2 rounded-lg border bg-white dark:bg-slate-800 text-sm ${
                      fieldErrors.endTime
                        ? 'border-rose-500 ring-2 ring-rose-500/20'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  />
                  {fieldErrors.endTime && (
                    <p className="text-xs text-rose-500 font-semibold mt-1">
                      {fieldErrors.endTime}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Step 2: Event Details */}
        <div className="pt-6 border-t border-slate-100 dark:border-slate-800">
          <h3 className="text-base font-bold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-indigo-600" />
            <span>2. Event Particulars</span>
          </h3>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Event Name / Title <span className="text-rose-500">*</span>
              </label>
              <input
                id="field-eventName"
                type="text"
                placeholder="e.g. National Symposium on Deep Learning"
                value={eventName}
                onChange={(e) => {
                  setEventName(e.target.value);
                  clearFieldError('eventName');
                }}
                className={`w-full px-4 py-2.5 rounded-xl border bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:outline-hidden transition ${
                  fieldErrors.eventName
                    ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50/10'
                    : 'border-slate-300 dark:border-slate-700 focus:ring-blue-500'
                }`}
              />
              {fieldErrors.eventName && (
                <p className="text-xs text-rose-500 font-semibold mt-1.5 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.eventName}</span>
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Host Department / Organization <span className="text-rose-500">*</span>
                </label>
                <select
                  id="field-departmentId"
                  value={departmentId}
                  onChange={(e) => {
                    setDepartmentId(e.target.value);
                    clearFieldError('departmentId');
                  }}
                  className={`w-full px-4 py-2.5 rounded-xl border bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:outline-hidden transition ${
                    fieldErrors.departmentId
                      ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50/10'
                      : 'border-slate-300 dark:border-slate-700 focus:ring-blue-500'
                  }`}
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
                {fieldErrors.departmentId && (
                  <p className="text-xs text-rose-500 font-semibold mt-1.5 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{fieldErrors.departmentId}</span>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Expected Attendees (Informational Only)
                </label>
                <input
                  type="number"
                  min="1"
                  max="2000"
                  value={participantCount}
                  onChange={(e) => setParticipantCount(Number(e.target.value))}
                  placeholder="e.g. 100"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
                <span className="text-[11px] text-slate-400 mt-1 block">
                  Used solely for ventilation &amp; security sizing; no seat assignment.
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Purpose of Reservation <span className="text-rose-500">*</span>
              </label>
              <select
                id="field-purpose"
                value={purpose}
                onChange={(e) => {
                  setPurpose(e.target.value);
                  clearFieldError('purpose');
                }}
                className={`w-full px-4 py-2.5 rounded-xl border bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:outline-hidden transition cursor-pointer ${
                  fieldErrors.purpose
                    ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50/10'
                    : 'border-slate-300 dark:border-slate-700 focus:ring-blue-500'
                }`}
              >
                <option value="">-- Select Purpose of Reservation --</option>
                {parseBookingPurposes(settings.bookingPurposesCatalog).map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
              {fieldErrors.purpose && (
                <p className="text-xs text-rose-500 font-semibold mt-1.5 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.purpose}</span>
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Step 3: VIP Guests & Mementos (Protocol & Schedule) */}
        <div className="pt-6 border-t border-slate-100 dark:border-slate-800">
          <h3 className="text-base font-bold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
            <Award className="w-4 h-4 text-amber-500" />
            <span>3. VIP Guests &amp; Mementos (Protocol &amp; Schedule)</span>
          </h3>

          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1">
                  <span>🎖️</span>
                  <span>No. of Guests (VIP Dignitaries)</span>
                  <span className="text-rose-500 font-bold">*</span>
                </label>
                <input
                  id="field-guestCount"
                  type="number"
                  min="0"
                  max="100"
                  required
                  placeholder="e.g. 3 (or 0)"
                  value={guestCount}
                  onChange={(e) => {
                    setGuestCount(e.target.value === '' ? '' : Number(e.target.value));
                    clearFieldError('guestCount');
                  }}
                  className={`w-full px-3.5 py-2 rounded-xl border bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:outline-hidden transition ${
                    fieldErrors.guestCount
                      ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50/10'
                      : 'border-slate-300 dark:border-slate-700 focus:ring-blue-500'
                  }`}
                />
                {fieldErrors.guestCount ? (
                  <p className="text-[11px] text-rose-500 font-semibold mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span>{fieldErrors.guestCount}</span>
                  </p>
                ) : (
                  <span className="text-[11px] text-slate-400 mt-1 block">
                    Total chief guests &amp; VIP dignitaries attending.
                  </span>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1">
                  <span>🪑</span>
                  <span>No. of Seating on Stage (VIP Dais)</span>
                  <span className="text-rose-500 font-bold">*</span>
                </label>
                <input
                  id="field-stageSeatingCount"
                  type="number"
                  min="0"
                  max="100"
                  required
                  placeholder="e.g. 6 (or 0)"
                  value={stageSeatingCount}
                  onChange={(e) => {
                    setStageSeatingCount(e.target.value === '' ? '' : Number(e.target.value));
                    clearFieldError('stageSeatingCount');
                  }}
                  className={`w-full px-3.5 py-2 rounded-xl border bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:outline-hidden transition ${
                    fieldErrors.stageSeatingCount
                      ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50/10'
                      : 'border-slate-300 dark:border-slate-700 focus:ring-blue-500'
                  }`}
                />
                {fieldErrors.stageSeatingCount ? (
                  <p className="text-[11px] text-rose-500 font-semibold mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span>{fieldErrors.stageSeatingCount}</span>
                  </p>
                ) : (
                  <span className="text-[11px] text-slate-400 mt-1 block">
                    No. of VIP chairs/seating required on stage dais.
                  </span>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1">
                  <span>🏆</span>
                  <span>No. of Mementos</span>
                </label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  placeholder="e.g. 5"
                  value={mementoCount}
                  onChange={(e) => setMementoCount(e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
                <span className="text-[11px] text-slate-400 mt-1 block">
                  Mementos, shawls &amp; tokens required for guests.
                </span>
              </div>
            </div>

            {/* Event Description & Detailed Schedule */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                <span>📝</span>
                <span>Event Description &amp; Detailed Schedule / Dignitary Synopsis</span>
              </label>
              <textarea
                rows={4}
                placeholder="Provide a detailed description of the event agenda, chief guest names, designations, and stage protocol requirements..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-blue-500 focus:outline-hidden leading-relaxed"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">
                Full synopsis of the program, dignitaries present, and session flow.
              </span>
            </div>
          </div>
        </div>

        {/* Step 4: Contact & Coordination */}
        <div className="pt-6 border-t border-slate-100 dark:border-slate-800">
          <h3 className="text-base font-bold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-600" />
            <span>4. Coordinator &amp; Contact Info</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Faculty / Coordinator Name <span className="text-rose-500">*</span>
              </label>
              <input
                id="field-coordinatorName"
                type="text"
                value={coordinatorName}
                onChange={(e) => {
                  setCoordinatorName(e.target.value);
                  clearFieldError('coordinatorName');
                }}
                className={`w-full px-4 py-2.5 rounded-xl border bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:outline-hidden transition ${
                  fieldErrors.coordinatorName
                    ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50/10'
                    : 'border-slate-300 dark:border-slate-700 focus:ring-blue-500'
                }`}
              />
              {fieldErrors.coordinatorName && (
                <p className="text-xs text-rose-500 font-semibold mt-1.5 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.coordinatorName}</span>
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Contact Phone Number <span className="text-rose-500">*</span>
              </label>
              <input
                id="field-contactNumber"
                type="tel"
                placeholder="+91 98765 00000"
                value={contactNumber}
                onChange={(e) => {
                  setContactNumber(e.target.value);
                  clearFieldError('contactNumber');
                }}
                className={`w-full px-4 py-2.5 rounded-xl border bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:outline-hidden transition ${
                  fieldErrors.contactNumber
                    ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50/10'
                    : 'border-slate-300 dark:border-slate-700 focus:ring-blue-500'
                }`}
              />
              {fieldErrors.contactNumber && (
                <p className="text-xs text-rose-500 font-semibold mt-1.5 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.contactNumber}</span>
                </p>
              )}
              <span className="text-[11px] text-slate-400 mt-1 block">
                Auto-saved to your profile after booking &amp; pre-filled next time (editable anytime).
              </span>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Official Email Address <span className="text-rose-500">*</span>
              </label>
              <input
                id="field-email"
                type="email"
                placeholder="faculty@college.edu"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  clearFieldError('email');
                }}
                className={`w-full px-4 py-2.5 rounded-xl border bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:outline-hidden transition ${
                  fieldErrors.email
                    ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50/10'
                    : 'border-slate-300 dark:border-slate-700 focus:ring-blue-500'
                }`}
              />
              {fieldErrors.email && (
                <p className="text-xs text-rose-500 font-semibold mt-1.5 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fieldErrors.email}</span>
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Step 5: Special Technical / Facility Requirements with Interactive Sub-options */}
        <div className="pt-6 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
              5. Special Technical, Audio-Visual &amp; Facility Requirements
            </label>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Select primary services to customize equipment types (Handmic, Handsfree, Live Telecast, etc.).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {/* 1. Microphone Card with Sub-options */}
            <div
              className={`p-3.5 rounded-2xl border transition-all ${
                specialRequirements.includes('Microphone')
                  ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20 ring-1 ring-blue-500/50'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60'
              }`}
            >
              <label className="flex items-center justify-between cursor-pointer">
                <span className="flex items-center gap-2 font-bold text-xs text-slate-900 dark:text-white">
                  <span>🎙️</span>
                  <span>Microphone Setup</span>
                </span>
                <input
                  type="checkbox"
                  checked={specialRequirements.includes('Microphone')}
                  onChange={() => toggleRequirement('Microphone')}
                  className="rounded text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer"
                />
              </label>

              {specialRequirements.includes('Microphone') && (
                <div className="mt-3 pt-2.5 border-t border-blue-200/60 dark:border-blue-900/60 space-y-1.5 animate-in fade-in zoom-in-95">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300 block">
                    Choose Mic Types:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'Handheld Cordless Mic', label: 'Handmic (Cordless)' },
                      { id: 'Collar / Lapel Mic', label: 'Collar / Handsfree' },
                      { id: 'Podium Gooseneck Mic', label: 'Podium Mic' },
                    ].map((mic) => {
                      const isChecked = specialRequirements.includes(mic.id);
                      return (
                        <button
                          type="button"
                          key={mic.id}
                          onClick={() => toggleRequirement(mic.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer flex items-center gap-1 ${
                            isChecked
                              ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600 hover:border-blue-400'
                          }`}
                        >
                          <span>{isChecked ? '✓' : '+'}</span>
                          <span>{mic.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 2. Audio & Video Recording Card with Sub-options */}
            <div
              className={`p-3.5 rounded-2xl border transition-all ${
                specialRequirements.includes('Audio System')
                  ? 'border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/20 ring-1 ring-indigo-500/50'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60'
              }`}
            >
              <label className="flex items-center justify-between cursor-pointer">
                <span className="flex items-center gap-2 font-bold text-xs text-slate-900 dark:text-white">
                  <span>🔊</span>
                  <span>Audio &amp; Coverage System</span>
                </span>
                <input
                  type="checkbox"
                  checked={specialRequirements.includes('Audio System')}
                  onChange={() => toggleRequirement('Audio System')}
                  className="rounded text-indigo-600 focus:ring-indigo-500 h-4 w-4 cursor-pointer"
                />
              </label>

              {specialRequirements.includes('Audio System') && (
                <div className="mt-3 pt-2.5 border-t border-indigo-200/60 dark:border-indigo-900/60 space-y-1.5 animate-in fade-in zoom-in-95">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 block">
                    Select Audio/Video Options:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'Still Photography', label: '📸 Photo Coverage' },
                      { id: 'HD Video Recording', label: '🎥 Video Recording' },
                      { id: 'Live Video Telecast', label: '📡 Live Telecast (YouTube/Zoom)' },
                      { id: 'Stage Return Monitors', label: '🔊 Extra Stage Speakers' },
                    ].map((opt) => {
                      const isChecked = specialRequirements.includes(opt.id);
                      return (
                        <button
                          type="button"
                          key={opt.id}
                          onClick={() => toggleRequirement(opt.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer flex items-center gap-1 ${
                            isChecked
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600 hover:border-indigo-400'
                          }`}
                        >
                          <span>{isChecked ? '✓' : '+'}</span>
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 3. Projector & Display Card with Sub-options */}
            <div
              className={`p-3.5 rounded-2xl border transition-all ${
                specialRequirements.includes('Projector')
                  ? 'border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20 ring-1 ring-emerald-500/50'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60'
              }`}
            >
              <label className="flex items-center justify-between cursor-pointer">
                <span className="flex items-center gap-2 font-bold text-xs text-slate-900 dark:text-white">
                  <span>📽️</span>
                  <span>Projector &amp; Presentation</span>
                </span>
                <input
                  type="checkbox"
                  checked={specialRequirements.includes('Projector')}
                  onChange={() => toggleRequirement('Projector')}
                  className="rounded text-emerald-600 focus:ring-emerald-500 h-4 w-4 cursor-pointer"
                />
              </label>

              {specialRequirements.includes('Projector') && (
                <div className="mt-3 pt-2.5 border-t border-emerald-200/60 dark:border-emerald-900/60 space-y-1.5 animate-in fade-in zoom-in-95">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 block">
                    Presentation Tools:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'Stage HDMI Interface', label: 'HDMI Cable Interface' },
                      { id: 'Wireless Presentation Clicker', label: 'Wireless Clicker' },
                      { id: 'Dual Screen Display', label: 'Dual Screens' },
                    ].map((tool) => {
                      const isChecked = specialRequirements.includes(tool.id);
                      return (
                        <button
                          type="button"
                          key={tool.id}
                          onClick={() => toggleRequirement(tool.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer flex items-center gap-1 ${
                            isChecked
                              ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600 hover:border-emerald-400'
                          }`}
                        >
                          <span>{isChecked ? '✓' : '+'}</span>
                          <span>{tool.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 4. Air Conditioning (AC) */}
            <label
              className={`p-3.5 rounded-2xl border flex items-center justify-between cursor-pointer transition-all ${
                specialRequirements.includes('AC')
                  ? 'border-sky-500 bg-sky-50/40 dark:bg-sky-950/20 ring-1 ring-sky-500/50'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60'
              }`}
            >
              <span className="flex items-center gap-2 font-bold text-xs text-slate-900 dark:text-white">
                <span>❄️</span>
                <span>Air Conditioning (Full Hall HVAC)</span>
              </span>
              <input
                type="checkbox"
                checked={specialRequirements.includes('AC')}
                onChange={() => toggleRequirement('AC')}
                className="rounded text-sky-600 focus:ring-sky-500 h-4 w-4 cursor-pointer"
              />
            </label>

            {/* 5. High-Speed Internet / LAN */}
            <label
              className={`p-3.5 rounded-2xl border flex items-center justify-between cursor-pointer transition-all ${
                specialRequirements.includes('Internet')
                  ? 'border-cyan-500 bg-cyan-50/40 dark:bg-cyan-950/20 ring-1 ring-cyan-500/50'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60'
              }`}
            >
              <span className="flex items-center gap-2 font-bold text-xs text-slate-900 dark:text-white">
                <span>🌐</span>
                <span>High-Speed Wi-Fi / Stage LAN Port</span>
              </span>
              <input
                type="checkbox"
                checked={specialRequirements.includes('Internet')}
                onChange={() => toggleRequirement('Internet')}
                className="rounded text-cyan-600 focus:ring-cyan-500 h-4 w-4 cursor-pointer"
              />
            </label>

            {/* 6. Stage Lighting & Seating */}
            <div
              className={`p-3.5 rounded-2xl border transition-all ${
                specialRequirements.includes('Stage Lighting')
                  ? 'border-amber-500 bg-amber-50/40 dark:bg-amber-950/20 ring-1 ring-amber-500/50'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60'
              }`}
            >
              <label className="flex items-center justify-between cursor-pointer">
                <span className="flex items-center gap-2 font-bold text-xs text-slate-900 dark:text-white">
                  <span>💡</span>
                  <span>Stage Lighting &amp; Podiums</span>
                </span>
                <input
                  type="checkbox"
                  checked={specialRequirements.includes('Stage Lighting')}
                  onChange={() => toggleRequirement('Stage Lighting')}
                  className="rounded text-amber-600 focus:ring-amber-500 h-4 w-4 cursor-pointer"
                />
              </label>

              {specialRequirements.includes('Stage Lighting') && (
                <div className="mt-3 pt-2.5 border-t border-amber-200/60 dark:border-amber-900/60 space-y-1.5 animate-in fade-in zoom-in-95">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 block">
                    Stage Requirements:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'Stage Focus Lights', label: 'Spot Focus Lights' },
                      { id: 'Dignitary Stage Chairs', label: 'VIP Chairs on Stage' },
                      { id: 'Podium Stand & Banner Frame', label: 'Podium Banner Frame' },
                    ].map((stg) => {
                      const isChecked = specialRequirements.includes(stg.id);
                      return (
                        <button
                          type="button"
                          key={stg.id}
                          onClick={() => toggleRequirement(stg.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer flex items-center gap-1 ${
                            isChecked
                              ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600 hover:border-amber-400'
                          }`}
                        >
                          <span>{isChecked ? '✓' : '+'}</span>
                          <span>{stg.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 7. Other Custom Requirements Card */}
            <div
              className={`p-3.5 rounded-2xl border transition-all sm:col-span-2 lg:col-span-3 ${
                specialRequirements.includes('Other')
                  ? 'border-purple-500 bg-purple-50/40 dark:bg-purple-950/20 ring-1 ring-purple-500/50'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60'
              }`}
            >
              <label className="flex items-center justify-between cursor-pointer">
                <span className="flex items-center gap-2 font-bold text-xs text-slate-900 dark:text-white">
                  <span>✨</span>
                  <span>Other / Custom Equipment Requirements</span>
                </span>
                <input
                  type="checkbox"
                  checked={specialRequirements.includes('Other')}
                  onChange={() => toggleRequirement('Other')}
                  className="rounded text-purple-600 focus:ring-purple-500 h-4 w-4 cursor-pointer"
                />
              </label>

              {specialRequirements.includes('Other') && (
                <div className="mt-3 pt-2.5 border-t border-purple-200/60 dark:border-purple-900/60 space-y-2.5 animate-in fade-in zoom-in-95">
                  {/* Dynamic Catalog added by Super Admin */}
                  {customCatalogItems.length > 0 && (
                    <div className="space-y-1.5 pb-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300 block">
                        Campus Admin Available Equipment:
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {customCatalogItems.map((customItem) => {
                            const isChecked = specialRequirements.includes(customItem);
                            return (
                              <button
                                type="button"
                                key={customItem}
                                onClick={() => toggleRequirement(customItem)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer flex items-center gap-1 ${
                                  isChecked
                                    ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600 hover:border-purple-400'
                                }`}
                              >
                                <span>{isChecked ? '✓' : '+'}</span>
                                <span>{customItem}</span>
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  <span className="text-[10px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300 block">
                    Or Type Additional Special Facility Requirement:
                  </span>
                  <input
                    type="text"
                    placeholder="e.g. Extra Extension Boards, Whiteboard & Markers, VIP Water Dispenser..."
                    value={otherCustomReq}
                    onChange={(e) => setOtherCustomReq(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-purple-300 dark:border-purple-800 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs focus:ring-2 focus:ring-purple-500 focus:outline-hidden"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="mt-3 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/40 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Selected for Gate Pass PDF ({selectedRequirementsPreview.length}):
            </span>
            {selectedRequirementsPreview.length > 0 ? (
              selectedRequirementsPreview.map((item) => (
                <span
                  key={item}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200 border border-blue-200 dark:border-blue-800"
                >
                  <span>✓</span>
                  <span>{item}</span>
                </span>
              ))
            ) : (
              <span className="text-xs text-slate-500 dark:text-slate-400 italic">
                None selected — no equipment items will be added to the PDF.
              </span>
            )}
          </div>

          <div className="mt-4">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Additional Notes or Logistical Instructions
            </label>
            <input
              type="text"
              placeholder="e.g. VIP guest seating on stage, special podium banner setup"
              value={additionalNotes}
              onChange={(e) => setAdditionalNotes(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
            />
          </div>

          {/* Attachment / Permission Letter (Optional) */}
          <div className="mt-5 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>Attach Official Proposal / Permission Letter</span>
              </label>
              </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-3">
              Upload signed approval letter from HOD, Dean, or Principal if available (Optional — PDF, JPG, PNG, DOC, <strong className="text-slate-700 dark:text-slate-200">strict max 1 MB</strong>). Compress files under 1 MB and verify clarity yourself before uploading.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                onChange={handleFileUpload}
                disabled={uploadingFile}
                className="text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-blue-600 file:text-white hover:file:bg-blue-700 cursor-pointer"
              />
              {uploadingFile && (
                <span className="text-xs text-blue-600 animate-pulse">Uploading file...</span>
              )}
              {uploadedFileName && !uploadingFile && (
                <div className="flex items-center gap-2 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3 py-1.5 rounded-xl">
                  <span className="text-xs text-emerald-700 dark:text-emerald-300 font-semibold flex items-center gap-1.5">
                    <FileCheck className="w-3.5 h-3.5" />
                    <span>✓ {uploadedFileName}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachmentUrl('');
                      setUploadedFileName('');
                      setUploadError(null);
                    }}
                    title="Remove attached document"
                    className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-white dark:hover:bg-slate-800 transition"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
            {uploadError && (
              <p className="mt-2.5 text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-2 rounded-xl">
                {uploadError}
              </p>
            )}
          </div>
        </div>

        {/* Terms and Conditions Section */}
        <div
          id="field-acceptedTerms"
          tabIndex={-1}
          className={`rounded-2xl border transition-all duration-200 p-5 md:p-6 shadow-sm ${
            fieldErrors.acceptedTerms
              ? 'border-rose-400 bg-rose-50/40 dark:bg-rose-950/20 ring-2 ring-rose-400/30'
              : acceptedTerms
              ? 'border-emerald-300 dark:border-emerald-700/60 bg-emerald-50/20 dark:bg-emerald-950/10'
              : 'border-amber-200 dark:border-amber-800/60 bg-amber-50/30 dark:bg-amber-950/10'
          }`}
        >
          <div className="flex items-start gap-3.5 mb-4">
            <div
              className={`p-2.5 rounded-xl ${
                acceptedTerms
                  ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300'
              }`}
            >
              {acceptedTerms ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <ShieldAlert className="w-5 h-5" />
              )}
            </div>
            <div className="flex-1">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                  Terms &amp; Conditions for Facility Booking
                </h3>
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300 border border-amber-200 dark:border-amber-700">
                  Mandatory Compliance
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                All booking applicants, coordinators, and hosting departments must strictly adhere to the following institutional guidelines.
              </p>
            </div>
          </div>

          <div className="bg-white/90 dark:bg-slate-900/90 rounded-xl p-4 md:p-5 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs text-slate-700 dark:text-slate-300 shadow-inner">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {parseBookingTerms(settings.bookingTermsAndConditions).map((term, index) => (
                <div
                  key={index}
                  className="flex items-start gap-2.5 p-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800"
                >
                  <span className="flex-shrink-0 w-5 h-5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-[10px] flex items-center justify-center">
                    {index + 1}
                  </span>
                  <span className="leading-snug">{term}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Interactive Agreement Checkbox */}
          <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <label className="flex items-start gap-3 cursor-pointer group select-none">
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => {
                  setAcceptedTerms(e.target.checked);
                  if (e.target.checked) {
                    clearFieldError('acceptedTerms');
                  }
                }}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-800 cursor-pointer"
              />
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition">
                I have read, understood, and agree to strictly abide by all the Facility Usage Terms &amp; Conditions stated above. On behalf of the hosting department, I accept full responsibility for adherence.
              </span>
            </label>
            {fieldErrors.acceptedTerms && (
              <p className="text-[11px] text-rose-500 font-medium mt-2 flex items-center gap-1 pl-7">
                <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                {fieldErrors.acceptedTerms}
              </p>
            )}
          </div>
        </div>

        {/* Submit Button */}
        <div className="pt-4 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-xs shadow-md shadow-blue-500/20 transition flex items-center gap-2 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{submitting ? 'Submitting Request...' : 'Submit Booking Request'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
