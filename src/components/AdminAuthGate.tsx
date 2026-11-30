import React, { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Lock } from 'lucide-react';
import { ADMIN_EMAIL } from '../constants/themes';
import {
  auth,
  hasAdminPasswordConfigured,
  isAdminUser,
  saveAdminPassword,
  signInWithGoogle,
  verifyAdminCredentials,
} from '../firebase';

interface AdminAuthGateProps {
  onUnlock: () => void;
  onBack: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export const AdminAuthGate: React.FC<AdminAuthGateProps> = ({
  onUnlock,
  onBack,
  onNotify,
}) => {
  const [gmailInput, setGmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockedUntilMs, setLockedUntilMs] = useState(0);
  const [cooldownSec, setCooldownSec] = useState(0);

  useEffect(() => {
    if (lockedUntilMs <= Date.now()) {
      setCooldownSec(0);
      return;
    }
    const tick = () => {
      const rem = Math.ceil((lockedUntilMs - Date.now()) / 1000);
      if (rem <= 0) {
        setCooldownSec(0);
        setLockedUntilMs(0);
      } else {
        setCooldownSec(rem);
      }
    };
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [lockedUntilMs]);

  const recordFailure = (msg: string) => {
    const nextFails = failedAttempts + 1;
    setFailedAttempts(nextFails);
    if (nextFails >= 5) {
      setLockedUntilMs(Date.now() + 30000);
      setFailedAttempts(0);
      setErrorMsg('5 galat koshish ke baad 30 second ka security lock laga hai.');
    } else {
      setErrorMsg(msg);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (cooldownSec > 0) {
      setErrorMsg(`Kripya ${cooldownSec}s intezar karein.`);
      return;
    }

    const cleanEmail = gmailInput.trim().toLowerCase();
    if (!cleanEmail || !passwordInput) {
      setErrorMsg('Admin Gmail ID aur Admin Password dono darj karein.');
      return;
    }

    if (cleanEmail !== ADMIN_EMAIL.toLowerCase()) {
      recordFailure('Admin Gmail ID ya Password galat hai.');
      return;
    }

    setSubmitting(true);
    try {
      // Ensure Firebase Google session matches verified Admin Gmail before Firestore secret check
      if (!isAdminUser(auth.currentUser)) {
        try {
          const signedUser = await signInWithGoogle();
          if (
            !signedUser ||
            signedUser.email?.toLowerCase() !== ADMIN_EMAIL.toLowerCase() ||
            !signedUser.emailVerified
          ) {
            recordFailure('Admin Gmail ID ya Password galat hai.');
            return;
          }
        } catch {
          setErrorMsg('Google verification cancel ya fail ho gaya.');
          return;
        }
      }

      const configured = await hasAdminPasswordConfigured();
      if (!configured) {
        if (passwordInput.length < 6) {
          setErrorMsg('Password kam se kam 6 characters ka hona chahiye.');
          return;
        }
        await saveAdminPassword(passwordInput);
      } else {
        const result = await verifyAdminCredentials(cleanEmail, passwordInput);
        if (!result.ok) {
          recordFailure('Admin Gmail ID ya Password galat hai.');
          return;
        }
      }

      setFailedAttempts(0);
      setGmailInput('');
      setPasswordInput('');
      onNotify('success', 'Admin Section unlock ho gaya!');
      onUnlock();
    } catch {
      setErrorMsg('Verification check karne me dikkat aayi.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex flex-col justify-center px-4 py-10">
      <div className="max-w-md w-full mx-auto space-y-4">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#131C2E] border border-slate-800 text-slate-300 hover:text-white hover:border-slate-600 rounded-xl transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>
        </div>

        <div className="bg-[#131C2E] border border-slate-800 rounded-2xl p-6 space-y-5 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-rose-500/15 text-rose-400 shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-white tracking-tight">
                Admin Login
              </h1>
              <p className="text-xs text-slate-400">
                Admin Gmail ID aur Admin Password darj karein.
              </p>
            </div>
          </div>

          <form
            onSubmit={handleSubmit}
            autoComplete="off"
            className="space-y-4 pt-3 border-t border-slate-800"
          >
            <div>
              <label
                htmlFor="admin-gmail-input"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Admin Gmail ID
              </label>
              <input
                id="admin-gmail-input"
                name="qp_admin_id"
                type="email"
                required
                autoComplete="off"
                value={gmailInput}
                onChange={(e) => setGmailInput(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-[#0B1220] border border-slate-800 focus:border-rose-500 outline-none rounded-xl text-white"
              />
            </div>

            <div>
              <label
                htmlFor="admin-password-input"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Admin Password
              </label>
              <div className="relative">
                <input
                  id="admin-password-input"
                  name="qp_admin_key"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-[#0B1220] border border-slate-800 focus:border-rose-500 outline-none rounded-xl text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-3 top-3 text-slate-400 hover:text-white"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {errorMsg && (
              <p className="text-xs font-medium text-rose-400">{errorMsg}</p>
            )}

            <button
              type="submit"
              disabled={submitting || cooldownSec > 0}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 text-white rounded-xl transition-colors"
            >
              <Lock className="w-4 h-4" />
              {cooldownSec > 0
                ? `Locked (${cooldownSec}s)`
                : submitting
                ? 'Verifying...'
                : 'Open Admin Section'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
