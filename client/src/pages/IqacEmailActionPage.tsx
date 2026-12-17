import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../services/api';

interface EmailActionPreview {
  intendedAction: 'APPROVE' | 'REJECT';
  actorEmail: string;
  isPast: boolean;
  booking: {
    id: string;
    bookingId: string;
    eventName: string;
    purpose: string;
    hallName: string;
    hallLocation: string;
    departmentName: string;
    bookingDate: string;
    endDate?: string | null;
    startTime: string;
    endTime: string;
    bookingType: string;
    requestedBy: string;
    contactNumber: string;
    email: string;
    participantCount: number;
    guestCount: number;
    stageSeatingCount: number;
    mementoCount: number;
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  };
}

export const IqacEmailActionPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';

  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<EmailActionPreview | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [adminNotes, setAdminNotes] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [completedResult, setCompletedResult] = useState<{
    action: 'APPROVED' | 'REJECTED';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!token) {
      setErrorMsg('No verification token was provided in the link. Please open the IQAC Pending Queue directly.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    apiRequest<EmailActionPreview>(`/bookings/iqac-email-action/preview?token=${encodeURIComponent(token)}`)
      .then((res) => setPreview(res))
      .catch((err: any) => setErrorMsg(err?.message || 'Unable to verify this email action link.'))
      .finally(() => setLoading(false));
  }, [token]);

  const handleConfirmDecision = async () => {
    if (!preview) return;
    try {
      setSubmitting(true);
      setErrorMsg(null);
      const res = await apiRequest<{
        success: boolean;
        action: 'APPROVED' | 'REJECTED';
        message: string;
      }>('/bookings/iqac-email-action/execute', {
        method: 'POST',
        body: JSON.stringify({
          token,
          adminNotes: adminNotes.trim() || undefined,
          rejectionReason:
            preview.intendedAction === 'REJECT' ? rejectionReason.trim() || undefined : undefined,
        }),
      });
      setCompletedResult({
        action: res.action,
        message: res.message,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to complete IQAC decision.');
    } finally {
      setSubmitting(false);
    }
  };

  const b = preview?.booking;
  const isApprove = preview?.intendedAction === 'APPROVE';

  return (
    <div className="max-w-2xl mx-auto px-4 py-10 space-y-6">
      <div className="text-center space-y-2">
        <img
          src="/images/sairam-seal.png"
          alt="Sri Sairam College of Engineering"
          className="w-16 h-16 rounded-full mx-auto bg-white p-1 border border-slate-200 shadow-sm object-contain"
        />
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-[11px] font-bold uppercase tracking-wider text-blue-800 dark:text-blue-300">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>IQAC Email Quick-Action Desk</span>
        </div>
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
          {completedResult
            ? completedResult.action === 'APPROVED'
              ? 'Booking Approved & Gate Pass Sent'
              : 'Booking Rejected & Applicant Notified'
            : isApprove
            ? 'Confirm Hall Reservation Approval'
            : 'Confirm Hall Reservation Rejection'}
        </h1>
      </div>

      {loading && (
        <div className="p-10 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center text-xs text-slate-500">
          Verifying IQAC secure email token...
        </div>
      )}

      {!loading && errorMsg && (
        <div className="p-6 rounded-3xl border-2 border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 space-y-4 text-center">
          <AlertTriangle className="w-10 h-10 text-rose-600 mx-auto" />
          <p className="text-sm font-bold text-rose-900 dark:text-rose-200">{errorMsg}</p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link
              to="/admin/pending"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs transition"
            >
              <span>Open IQAC Pending Queue</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs hover:bg-white dark:hover:bg-slate-800 transition"
            >
              <span>Go to Portal Home</span>
            </Link>
          </div>
        </div>
      )}

      {!loading && completedResult && (
        <div
          className={`p-6 rounded-3xl border-2 space-y-4 text-center shadow-sm ${
            completedResult.action === 'APPROVED'
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30'
              : 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30'
          }`}
        >
          {completedResult.action === 'APPROVED' ? (
            <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
          ) : (
            <XCircle className="w-12 h-12 text-rose-600 mx-auto" />
          )}
          <div className="space-y-1">
            <p className="text-base font-extrabold text-slate-900 dark:text-white">
              {completedResult.message}
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Audit log updated and notification email dispatched via official campus portal.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link
              to="/admin/pending"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs transition"
            >
              <span>Open IQAC Pending Queue</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/admin/bookings"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-bold text-xs transition"
            >
              <span>View All Bookings</span>
            </Link>
          </div>
        </div>
      )}

      {!loading && !completedResult && preview && b && (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
          <div
            className={`px-6 py-4 text-white flex items-center justify-between gap-2 ${
              b.status !== 'PENDING'
                ? 'bg-slate-800'
                : isApprove
                ? 'bg-emerald-600'
                : 'bg-rose-600'
            }`}
          >
            <div>
              <span className="text-[11px] font-bold uppercase tracking-widest opacity-90 block">
                Booking Reference: {b.bookingId}
              </span>
              <h2 className="text-lg font-extrabold">{b.eventName}</h2>
            </div>
            <span className="px-3 py-1 rounded-full bg-white/20 text-xs font-extrabold uppercase">
              {b.status}
            </span>
          </div>

          <div className="p-6 space-y-5">
            {/* Key Details Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700">
                <span className="text-slate-400 font-bold uppercase text-[10px] flex items-center gap-1">
                  <Building2 className="w-3 h-3" /> Facility &amp; Purpose
                </span>
                <p className="font-bold text-slate-900 dark:text-white mt-1">{b.hallName}</p>
                <p className="text-slate-500 mt-0.5">{b.purpose}</p>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700">
                <span className="text-slate-400 font-bold uppercase text-[10px] flex items-center gap-1">
                  <Calendar className="w-3 h-3" /> Date &amp; Time Slot
                </span>
                <p className="font-bold text-slate-900 dark:text-white mt-1">
                  {b.bookingDate}
                  {b.endDate && b.endDate !== b.bookingDate ? ` to ${b.endDate}` : ''}
                </p>
                <p className="text-slate-500 mt-0.5 flex items-center gap-1">
                  <Clock className="w-3 h-3" /> {b.startTime} – {b.endTime} ({b.bookingType})
                </p>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700">
                <span className="text-slate-400 font-bold uppercase text-[10px] flex items-center gap-1">
                  <Users className="w-3 h-3" /> Coordinator &amp; Dept
                </span>
                <p className="font-bold text-slate-900 dark:text-white mt-1">{b.requestedBy}</p>
                <p className="text-slate-500 mt-0.5">{b.departmentName}</p>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700">
                <span className="text-slate-400 font-bold uppercase text-[10px]">
                  Audience &amp; Stage Protocol
                </span>
                <p className="font-bold text-slate-900 dark:text-white mt-1">
                  Attendees: {b.participantCount} · VIP Guests: {b.guestCount}
                </p>
                <p className="text-slate-500 mt-0.5">
                  Stage Seating: {b.stageSeatingCount} Chairs · Mementos: {b.mementoCount}
                </p>
              </div>
            </div>

            {b.status !== 'PENDING' || preview.isPast ? (
              <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                <p className="font-bold">
                  {b.status !== 'PENDING'
                    ? `No action taken: This booking is already marked ${b.status}.`
                    : 'No action taken: This booking date has already passed.'}
                </p>
                <Link
                  to="/admin/pending"
                  className="inline-flex items-center gap-1.5 font-bold text-blue-700 dark:text-blue-400 underline"
                >
                  <span>Open Portal Pending Queue</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ) : (
              <div className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                {!isApprove && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      Rejection Reason (Visible to Faculty Coordinator)
                    </label>
                    <textarea
                      rows={2}
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      placeholder="e.g. Hall reserved for institutional NAAC inspection / schedule conflict..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    IQAC / Store Instructions (Optional)
                  </label>
                  <input
                    type="text"
                    value={adminNotes}
                    onChange={(e) => setAdminNotes(e.target.value)}
                    placeholder="e.g. Arrange 4 cordless mics and stage podium..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                  />
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleConfirmDecision}
                    disabled={submitting}
                    className={`flex-1 py-3 px-5 rounded-xl text-white font-extrabold text-xs shadow-md transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${
                      isApprove
                        ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/20'
                        : 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/20'
                    }`}
                  >
                    {isApprove ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                    <span>
                      {submitting
                        ? 'Processing...'
                        : isApprove
                        ? 'Confirm & Approve Booking'
                        : 'Confirm & Reject Booking'}
                    </span>
                  </button>

                  <Link
                    to="/admin/pending"
                    className="py-3 px-5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-bold text-xs text-center transition"
                  >
                    Open in Portal &rarr;
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
