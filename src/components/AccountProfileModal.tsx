import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { CheckCircle2, UserCheck, X } from 'lucide-react';
import { UserProfile } from '../types';

interface AccountProfileModalProps {
  open: boolean;
  user: User;
  profile: UserProfile | null;
  isFirstSetup: boolean;
  onSave: (details: {
    displayName: string;
    phone: string;
    channelName: string;
    role: string;
  }) => Promise<void>;
  onClose: () => void;
}

const ROLE_OPTIONS = [
  'Teacher / Educator',
  'YouTuber / Creator',
  'Coaching Institute',
  'Student',
];

export const AccountProfileModal: React.FC<AccountProfileModalProps> = ({
  open,
  user,
  profile,
  isFirstSetup,
  onSave,
  onClose,
}) => {
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [channelName, setChannelName] = useState('');
  const [role, setRole] = useState(ROLE_OPTIONS[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setDisplayName(profile?.displayName || user.displayName || '');
    setPhone(profile?.phone || '');
    setChannelName(profile?.channelName || '');
    setRole(profile?.role || ROLE_OPTIONS[0]);
    setError('');
  }, [open, profile, user]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setError('Kripya apna naam darj karein.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({
        displayName: displayName.trim(),
        phone: phone.trim(),
        channelName: channelName.trim(),
        role,
      });
    } catch {
      setError('Details save karne me dikkat aayi. Dobara try karein.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={displayName || user.email || 'Account'}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-full object-cover border border-indigo-200 dark:border-indigo-700 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-full bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <UserCheck className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {isFirstSetup ? 'Apna Account Complete Karein' : 'Account Details Update Karein'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{user.email}</p>
            </div>
          </div>
          {!isFirstSetup && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              aria-label="Close modal"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Aapka Naam *
            </label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Rahul Kumar"
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Mobile / WhatsApp Number (Optional)
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 9876543210"
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Channel / Coaching Name (Optional)
            </label>
            <input
              type="text"
              value={channelName}
              onChange={(e) => setChannelName(e.target.value)}
              placeholder="e.g. Target Topper Academy"
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Aap Kya Karte Hain?
            </label>
            <div className="grid grid-cols-2 gap-2">
              {ROLE_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setRole(opt)}
                  className={`px-2.5 py-2 text-xs font-medium rounded-lg border text-left transition-colors ${
                    role === opt
                      ? 'bg-indigo-600 border-indigo-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          {error && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>}

          <div className="flex items-center justify-end gap-2 pt-2">
            {isFirstSetup && (
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                Skip for now
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg"
            >
              <CheckCircle2 className="w-4 h-4" />
              {saving
                ? 'Saving...'
                : isFirstSetup
                ? 'Account Banayein'
                : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
