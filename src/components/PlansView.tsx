import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { ArrowLeft, BookOpen, Check, Copy, Crown, QrCode, Send, ShieldCheck, Sparkles } from 'lucide-react';
import {
  getPlanPrice,
  PLAN_META,
  REGULAR_PLAN_IDS,
  VVI_PLAN_CREDITS,
  VVI_PLAN_IDS,
} from '../constants/themes';
import { formatDateTime, getUserVviCredits, isPlanActive, submitPaymentRequest } from '../firebase';
import { useExpiryClock } from '../hooks/useExpiryClock';
import { AppConfig, PaidPlanId, PaymentRequest, UserProfile } from '../types';

interface PlansViewProps {
  appConfig: AppConfig;
  user: User | null;
  profile: UserProfile | null;
  userPayments: PaymentRequest[];
  initialPlanId?: PaidPlanId;
  onSignIn: () => Promise<void>;
  onBack: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const getComparisonRows = (siteName: string, appConfig: AppConfig) => {
  const freeDailyLimit = Math.max(1, Math.min(100, Number(appConfig.aiPhotoFreeDailyLimit) || 5));
  const photoRow =
    appConfig.aiPhotoScanEnabled === false
      ? null
      : {
          feature: 'Copy / Book Photo Scan (AI MCQ & Notes)',
          free: appConfig.aiPhotoProOnly ? 'Pro Only' : `${freeDailyLimit} Scans / Day`,
          pro: 'Unlimited Photo Scans',
        };
  const notesRow =
    appConfig.notesStudioEnabled === false
      ? null
      : {
          feature: 'Notes & Long-Answer Topic Studio (Typed PDF)',
          free: appConfig.notesPdfProOnly ? 'Slides Only (PDF Pro Only)' : 'Included (With Watermark)',
          pro: 'Clean DTP PDF + Video',
        };

  return [
    { feature: 'Unlimited MCQ Quiz Creation & Bulk Paste', free: 'Included', pro: 'Included' },
    {
      feature: 'Board VVI / PYQ (2027 High-Chance Questions)',
      free: 'Locked (VVI Plan Required)',
      pro: `₹${getPlanPrice(appConfig, 'vvi1')} (1 Sub) / ₹${getPlanPrice(appConfig, 'vvi6')} (5+1 Free) · History Saved`,
    },
    ...(photoRow ? [photoRow] : []),
    ...(notesRow ? [notesRow] : []),
    { feature: 'YouTube (16:9) & Shorts (9:16) Video Export', free: 'Included', pro: 'Included' },
    { feature: 'Practice Sheet & Solved Notes PDF', free: 'Included', pro: 'Included' },
    { feature: `${siteName} Watermark on Video & PDF`, free: 'Visible (Anti-Crop)', pro: '100% Removed' },
    { feature: 'Custom Background Page Upload', free: 'Preview Only', pro: 'Full Video & PDF Export' },
    { feature: 'Built-in Exam & Chalkboard Themes', free: '2 Basic Themes', pro: 'All 8+ Pro Themes' },
    { feature: 'Custom Channel Logo Image', free: 'Text Name Only', pro: 'Custom Logo + Footer' },
    { feature: 'Multi-Device Cloud Save & Sync', free: 'Local + Backup', pro: 'Unlimited Cloud Sync' },
  ];
};

export const PlansView: React.FC<PlansViewProps> = ({
  appConfig,
  user,
  profile,
  userPayments,
  initialPlanId,
  onSignIn,
  onBack,
  onNotify,
}) => {
  const [selectedPlan, setSelectedPlan] = useState<PaidPlanId>(initialPlanId || '1month');
  const [utrNumber, setUtrNumber] = useState('');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (initialPlanId) {
      setSelectedPlan(initialPlanId);
    }
  }, [initialPlanId]);

  const siteName = (appConfig.siteName || '').trim() || 'QuizPatra';
  const COMPARISON_ROWS = getComparisonRows(siteName, appConfig);
  const planExpiryList = useMemo(() => [profile?.planExpiryMs], [profile?.planExpiryMs]);
  const nowMs = useExpiryClock(planExpiryList);
  const proActive = isPlanActive(profile, nowMs);
  const vviCredits = getUserVviCredits(profile);

  const selectedAmount = getPlanPrice(appConfig, selectedPlan);
  const selectedMeta = PLAN_META[selectedPlan];

  const handleCopyUpi = () => {
    navigator.clipboard.writeText(appConfig.upiId);
    onNotify('success', `UPI ID (${appConfig.upiId}) copy ho gaya!`);
  };

  const handleSubmitUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      await onSignIn();
      return;
    }
    const cleanUtr = utrNumber.trim().replace(/[^a-zA-Z0-9_-]/g, '');
    if (cleanUtr.length < 6) {
      onNotify('error', 'Kripya sahi 12-digit UTR / Transaction ID darj karein.');
      return;
    }
    setSubmitting(true);
    try {
      await submitPaymentRequest({
        user,
        phone,
        planId: selectedPlan,
        planLabel: selectedMeta.label,
        amount: selectedAmount,
        utrNumber: cleanUtr,
      });
      setUtrNumber('');
      onNotify(
        'success',
        'Payment request submit ho gayi! Admin verification ke turant baad aapke Gmail par plan active ho jayega.'
      );
    } catch {
      onNotify('error', 'Request submit karne me dikkat aayi. Dobara try karein.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-500 rounded-lg transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </button>
      </div>

      {/* Header Summary */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
        <div className="space-y-2 max-w-2xl">
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100">
            Free vs Pro Plans &amp; Watermark Removal
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Shuruat 100% free karein. Bina watermark Video &amp; PDF, Custom Background Page upload, aur
            apna Coaching Logo lagane ke liye apne Gmail ID par Pro Pass chunein — har mobile/laptop me
            valid rahega.
          </p>
        </div>

        {profile && (
          <div className="p-3.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs space-y-1 shrink-0">
            <div className="text-slate-500 dark:text-slate-400">Active Account: {profile.email}</div>
            <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <ShieldCheck className={`w-4 h-4 ${proActive ? 'text-emerald-600' : 'text-slate-400'}`} />
              {proActive
                ? `Pro Active (${profile.planId}) · Valid till ${formatDateTime(profile.planExpiryMs)}`
                : 'Current Plan: Free Plan (₹0)'}
            </div>
            {!proActive && profile.planId !== 'free' && profile.planExpiryMs > 0 && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular">
                Last plan ({profile.planId}) expired on {formatDateTime(profile.planExpiryMs)}
              </div>
            )}
            <div className="pt-1 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3 text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">Board VVI Credits:</span>
              <span
                className={`font-bold font-mono-tabular ${
                  vviCredits > 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {vviCredits} Subject{vviCredits === 1 ? '' : 's'} Left
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Dedicated Board VVI / PYQ Pro Plans */}
      <div className="bg-indigo-50/70 dark:bg-indigo-950/25 border border-indigo-200 dark:border-indigo-800/80 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              Board VVI / PYQ Pro Plans (1 Subject = 1 Baar)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
              Board VVI / PYQ sirf VVI Pro Plan par chalega. Ek baar generate karne ke baad aapka VVI paper hamesha{' '}
              <strong>History</strong> me save rahega jahan se kabhi bhi dekh aur PDF download kar sakte hain.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 text-[11px] font-bold">
            5 Subjects par 1 Subject FREE!
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {VVI_PLAN_IDS.map((pid) => {
            const meta = PLAN_META[pid];
            const price = getPlanPrice(appConfig, pid);
            const credits = VVI_PLAN_CREDITS[pid];
            const active = selectedPlan === pid;
            return (
              <button
                key={pid}
                type="button"
                onClick={() => setSelectedPlan(pid)}
                className={`p-4 sm:p-5 rounded-xl border text-left flex flex-col justify-between transition-all ${
                  active
                    ? 'bg-white dark:bg-slate-900 border-indigo-600 ring-2 ring-indigo-500/25 shadow-sm'
                    : 'bg-white/90 dark:bg-slate-800/90 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                      {meta.label}
                    </span>
                    {meta.tag ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold">
                        <Sparkles className="w-3 h-3" />
                        {meta.tag}
                      </span>
                    ) : (
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Single Subject
                      </span>
                    )}
                  </div>
                  <div className="flex items-baseline gap-2.5">
                    <span className="text-2xl sm:text-3xl font-extrabold font-mono-tabular text-slate-900 dark:text-slate-100">
                      ₹{price}
                    </span>
                    <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                      ({credits === 1 ? '1 Subject · 1 Time Use' : '5 Paid + 1 Free = 6 Subjects'})
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{meta.audience}</p>
                </div>
                <div className="mt-3 pt-3 border-t border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between text-[11px] font-semibold">
                  <span className="text-slate-500 dark:text-slate-400">{meta.durationText}</span>
                  <span className={active ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400'}>
                    {active ? 'Selected ✓' : 'Select Karein →'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 5 Studio Pro Plan Cards (Watermark Removal & Unlimited Video/PDF) */}
      <div className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
          Studio Pro Plans (Watermark Removal, Custom Logo &amp; Video/PDF)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {REGULAR_PLAN_IDS.map((pid) => {
            const meta = PLAN_META[pid];
            const price = getPlanPrice(appConfig, pid);
            const active = selectedPlan === pid;
            return (
              <button
                key={pid}
                type="button"
                onClick={() => setSelectedPlan(pid)}
                className={`p-4 rounded-xl border text-left flex flex-col justify-between transition-colors ${
                  active
                    ? 'bg-indigo-50/70 dark:bg-indigo-950/35 border-indigo-600 ring-2 ring-indigo-500/20'
                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {meta.label}
                    </span>
                    {meta.tag && (
                      <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                        {meta.tag}
                      </span>
                    )}
                  </div>
                  <div className="text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
                    ₹{price}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{meta.durationText}</p>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-4 pt-3 border-t border-slate-200/80 dark:border-slate-700/80">
                  {meta.audience}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* UPI Payment Checkout + Instructions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* UPI QR & ID Box */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Step 1: Pay via UPI ({selectedMeta.label})
            </h2>
            <span className="text-lg font-bold font-mono-tabular text-indigo-600 dark:text-indigo-400">
              ₹{selectedAmount}
            </span>
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl flex flex-col items-center justify-center gap-3">
            {appConfig.upiQrUrl ? (
              <img
                src={appConfig.upiQrUrl}
                alt="UPI Payment QR Scanner"
                referrerPolicy="no-referrer"
                className="w-48 h-48 object-contain rounded-lg bg-white p-2 border border-slate-200"
              />
            ) : (
              <div className="w-44 h-44 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 flex flex-col items-center justify-center text-center p-4 gap-2 text-slate-500 dark:text-slate-400">
                <QrCode className="w-10 h-10 text-indigo-500" />
                <span className="text-xs">Pay directly to the UPI ID below</span>
              </div>
            )}

            <div className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg">
              <div className="min-w-0">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {appConfig.upiMerchantName}
                </p>
                <p className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {appConfig.upiId}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyUpi}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-700 text-slate-800 dark:text-slate-100 rounded-md whitespace-nowrap shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy UPI
              </button>
            </div>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            GPay, PhonePe, Paytm ya kisi bhi UPI app se <strong>₹{selectedAmount}</strong> pay karein
            aur apna 12-digit UTR / Reference number side ke form me submit karein.
          </p>
        </div>

        {/* UTR Verification Submission Form */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-5">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Step 2: Activate on Your Gmail Account
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {user
                ? `Plan will activate on: ${user.email}`
                : 'Activation ke liye pehle apna Google/Gmail account sign in karein.'}
            </p>
          </div>

          {!user ? (
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg"
            >
              <Crown className="w-4 h-4" />
              Sign in with Google to Submit Payment
            </button>
          ) : (
            <form onSubmit={handleSubmitUtr} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Selected Plan &amp; Amount
                  </label>
                  <div className="px-3 py-2 text-sm font-semibold font-mono-tabular bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100">
                    {selectedMeta.label} — ₹{selectedAmount}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    WhatsApp / Phone Number (Optional)
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  12-Digit UPI UTR / Transaction Reference ID *
                </label>
                <input
                  type="text"
                  required
                  value={utrNumber}
                  onChange={(e) => setUtrNumber(e.target.value)}
                  placeholder="e.g. 432918273645"
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg"
              >
                <Send className="w-4 h-4" />
                {submitting ? 'Submitting...' : 'Submit for Activation'}
              </button>
            </form>
          )}

          {/* User's Payment Requests Status */}
          {user && userPayments.length > 0 && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-700 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Your Payment History
              </h3>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {userPayments.map((p) => (
                  <div
                    key={p.id}
                    className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {p.planLabel} (₹{p.amount})
                      </span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className="font-mono text-slate-600 dark:text-slate-300">
                        UTR: {p.utrNumber}
                      </span>
                    </div>
                    <span
                      className={`font-semibold ${
                        p.status === 'approved'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : p.status === 'rejected'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {p.status === 'approved'
                        ? 'Approved & Active'
                        : p.status === 'rejected'
                        ? `Rejected${p.adminNote ? `: ${p.adminNote}` : ''}`
                        : 'Pending Verification'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Free vs Pro Comparison Matrix */}
      <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Free Plan vs Paid Pro Plan Comparison
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
              <tr>
                <th className="py-3 px-5 font-semibold">Feature</th>
                <th className="py-3 px-5 font-semibold">Free Plan (₹0)</th>
                <th className="py-3 px-5 font-semibold text-indigo-600 dark:text-indigo-400">
                  Paid Pro Plan (₹{appConfig.plan1DayPrice}+)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs sm:text-sm">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.feature} className="hover:bg-slate-50/60 dark:hover:bg-slate-900/40">
                  <td className="py-3 px-5 font-medium text-slate-900 dark:text-slate-100">
                    {row.feature}
                  </td>
                  <td className="py-3 px-5 text-slate-600 dark:text-slate-300">{row.free}</td>
                  <td className="py-3 px-5 font-semibold text-emerald-700 dark:text-emerald-400">
                    <span className="inline-flex items-center gap-1.5">
                      <Check className="w-4 h-4 shrink-0" />
                      {row.pro}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
