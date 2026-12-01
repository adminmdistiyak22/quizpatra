import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { ArrowLeft, ExternalLink, HelpCircle, Mail, MessageSquare, PlayCircle, Send } from 'lucide-react';
import { createSupportTicket, formatDateTime } from '../firebase';
import { AppConfig, SupportTicket } from '../types';

interface HelpSupportViewProps {
  appConfig: AppConfig;
  user: User | null;
  userTickets: SupportTicket[];
  onSignIn: () => Promise<void>;
  onBack: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

function toSafeHttpUrl(url?: string): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function toYoutubeEmbed(url?: string): string | null {
  if (!url) return null;
  const match = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{6,})/);
  return match ? `https://www.youtube.com/embed/${match[1]}` : null;
}

export const HelpSupportView: React.FC<HelpSupportViewProps> = ({
  appConfig,
  user,
  userTickets,
  onSignIn,
  onBack,
  onNotify,
}) => {
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const embedUrl = toYoutubeEmbed(appConfig.tutorialVideoUrl);

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      await onSignIn();
      return;
    }
    if (subject.trim().length < 2 || message.trim().length < 5) {
      onNotify('error', 'Kripya subject aur apna message saaf-saaf likhein.');
      return;
    }
    setSending(true);
    try {
      await createSupportTicket({ user, subject, message });
      setSubject('');
      setMessage('');
      onNotify('success', 'Aapka support message bhej diya gaya hai! Admin jald reply karenge.');
    } catch {
      onNotify('error', 'Message bhejne me dikkat aayi.');
    } finally {
      setSending(false);
    }
  };

  const socialItems = [
    { label: 'YouTube Channel', url: toSafeHttpUrl(appConfig.youtubeUrl), desc: 'Video tutorials & updates' },
    { label: 'Facebook Page', url: toSafeHttpUrl(appConfig.facebookUrl), desc: 'Community posts & guides' },
    { label: 'Telegram Channel', url: toSafeHttpUrl(appConfig.telegramUrl), desc: 'Quick support & announcements' },
    { label: 'Instagram', url: toSafeHttpUrl(appConfig.instagramUrl), desc: 'Reels & Shorts tips' },
  ].filter((s): s is { label: string; url: string; desc: string } => Boolean(s.url));

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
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

      <div className="border-b border-slate-200 dark:border-slate-800 pb-5 space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100">
          Help, Tutorial &amp; Creator Support
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {(appConfig.siteName || '').trim() || 'QuizPatra'} kaise use karein, social channels par judne ke links, aur login ya payment help ke
          liye seedha support ticket bhejein.
        </p>
      </div>

      {/* How to Use Steps + Optional Embedded Video */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <HelpCircle className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              3 Easy Steps me Quiz Video &amp; PDF Banayein
            </h2>
          </div>

          <ol className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
            <li className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <strong className="text-slate-900 dark:text-slate-100">
                01. Questions Daalein (Manual ya Bulk Paste):
              </strong>{' '}
              Studio me apna Hindi/English question likhein ya 10–50 questions ek saath Bulk Paste
              tab me paste karke 1 click me slides banayein.
            </li>
            <li className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <strong className="text-slate-900 dark:text-slate-100">
                02. Format &amp; Background Page Chunein:
              </strong>{' '}
              YouTube (16:9) ya Shorts/Reels (9:16) select karein, timer set karein, aur apna
              Channel Name / Custom Background Page preview karein.
            </li>
            <li className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <strong className="text-slate-900 dark:text-slate-100">
                03. Video, Live Class ya PDF Download Karein:
              </strong>{' '}
              Auto-Timer Video export karein, Live Teaching Board me Pen &amp; Mic ke saath class
              record karein, ya 1 click me Practice/Solved PDF download karein.
            </li>
          </ol>

          {embedUrl && (
            <div className="pt-2 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <PlayCircle className="w-4 h-4 text-rose-600" />
                Official Tutorial Video
              </div>
              <div className="aspect-video w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-black">
                <iframe
                  src={embedUrl}
                  title={`${(appConfig.siteName || '').trim() || 'QuizPatra'} Tutorial Video`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full"
                />
              </div>
            </div>
          )}
        </div>

        {/* Social Channels & Support Form */}
        <div className="lg:col-span-5 space-y-6">
          {/* Official Social Links */}
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Connect With Us (Official Channels)
            </h2>
            <div className="space-y-2">
              {socialItems.map((item) => (
                <a
                  key={item.label}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-500 transition-colors"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {item.label}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{item.desc}</p>
                  </div>
                  <ExternalLink className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                </a>
              ))}
              {appConfig.supportEmail && (
                <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 pt-1">
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span>Support Email: {appConfig.supportEmail}</span>
                </div>
              )}
            </div>
          </div>

          {/* Support Ticket Form */}
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Ask Support / Report Issue
              </h2>
            </div>

            {!user ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Login ya payment issue puchne ke liye apna Google account sign in karein.
                </p>
                <button
                  type="button"
                  onClick={onSignIn}
                  className="px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg"
                >
                  Sign in with Google
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitTicket} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Subject
                  </label>
                  <input
                    type="text"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g. Paid plan activation or feature help"
                    className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Message
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Apni problem ya sawal detail me likhein..."
                    className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={sending}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg"
                >
                  <Send className="w-3.5 h-3.5" />
                  {sending ? 'Sending...' : 'Send Support Request'}
                </button>
              </form>
            )}

            {user && userTickets.length > 0 && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-700 space-y-2">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Your Support Tickets
                </h3>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {userTickets.map((t) => (
                    <div
                      key={t.id}
                      className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {t.subject}
                        </span>
                        <span
                          className={
                            t.status === 'resolved'
                              ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                              : 'text-amber-600 dark:text-amber-400 font-semibold'
                          }
                        >
                          {t.status === 'resolved' ? 'Resolved' : 'Open'}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">{t.message}</p>
                      {t.adminReply && (
                        <p className="text-indigo-600 dark:text-indigo-400 font-medium pt-1">
                          Admin Reply: {t.adminReply}
                        </p>
                      )}
                      <p className="text-[11px] text-slate-400">{formatDateTime(t.createdAt)}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
