import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, Lock, FileText, ArrowLeft } from 'lucide-react';
import { useSettings, parseBookingTerms } from '../contexts/SettingsContext';

export const PrivacyPolicyPage: React.FC = () => {
  const { settings } = useSettings();
  const terms = parseBookingTerms(settings.bookingTermsAndConditions);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
      <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-blue-50 dark:bg-blue-950 px-3 py-1 text-xs font-semibold text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900 mb-3">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Official Institutional Compliance Policy</span>
          </div>
          <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white">
            Privacy Policy &amp; Portal Terms
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            {settings.institutionName || 'Sri Sairam College of Engineering, Bengaluru'} — Central Facility &amp; Transport (CTVRP) Portal
          </p>
        </div>

        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 transition shrink-0"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Portal
        </Link>
      </div>

      {/* Privacy Policy Section */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-4 shadow-xs">
        <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 font-bold text-base">
          <Lock className="h-5 w-5" />
          <h2>1. Institutional Privacy &amp; Google Workspace Data Usage</h2>
        </div>

        <div className="space-y-3 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          <p>
            The <strong>SSCE Venues &amp; Facility Booking Portal</strong> is strictly restricted to verified faculty members, Heads of Departments, and authorized administrators of <strong>{settings.institutionName || 'Sri Sairam College of Engineering'}</strong> holding official <code>@sairamce.edu.in</code> accounts.
          </p>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              <strong>Information Collected:</strong> When signing in via institutional credentials or Google Workspace SSO, we collect only your name, institutional email address, department affiliation, and contact number provided during facility/transport requisitions.
            </li>
            <li>
              <strong>Purpose of Use:</strong> Your profile data is used solely to authenticate portal access, process seminar hall and campus vehicle reservations, send automated approval notifications, and generate institutional gate passes.
            </li>
            <li>
              <strong>Data Security &amp; Non-Disclosure:</strong> We do not sell, rent, or share institutional user data with external commercial third parties. Uploaded permission documents are stored securely and restricted to authorized administrators and the submitting faculty/department.
            </li>
            <li>
              <strong>Contact for Privacy Queries:</strong> For data updates or account removal requests, contact the Central Facilities / IQAC Office at <strong>{settings.contactEmail || 'iqac@sairamce.edu.in'}</strong>.
            </li>
          </ul>
        </div>
      </section>

      {/* Facility Usage Terms & Regulations Section */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-4 shadow-xs">
        <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-bold text-base">
          <FileText className="h-5 w-5" />
          <h2>2. Institutional Facility Usage Rules &amp; Terms of Service</h2>
        </div>

        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
          All applicants, event coordinators, and hosting departments must strictly comply with the following campus regulations:
        </p>

        <ol className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
          {terms.map((rule, idx) => (
            <li
              key={idx}
              className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800"
            >
              <span className="w-5 h-5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-bold text-[11px] flex items-center justify-center shrink-0">
                {idx + 1}
              </span>
              <span>{rule}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
};

export default PrivacyPolicyPage;
