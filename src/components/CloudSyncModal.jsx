import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Cloud, LogOut, Mail } from 'lucide-react';
import { supabase } from '../services/supabaseClient';

export default function CloudSyncModal({ isOpen, onClose, user }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState('magic');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleMagicLink(e) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError('');
    setMessage('');
    const redirectUrl = new URL('./', window.location.href).href;
    const { error: err } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: redirectUrl },
    });
    setBusy(false);
    if (err) {
      setError(err.message);
    } else {
      setMessage('Magic link sent! Check your email to finish signing in.');
    }
  }

  async function handlePasswordAuth(e, isSignUp = false) {
    e.preventDefault();
    if (!supabase) return;
    if (!email.trim() || password.length < 6) {
      setError('Please enter a valid email and a password of at least 6 characters.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    const redirectUrl = new URL('./', window.location.href).href;
    const fn = isSignUp
      ? supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: redirectUrl },
        })
      : supabase.auth.signInWithPassword({ email: email.trim(), password });
    const { data, error: err } = await fn;
    setBusy(false);
    if (err) {
      setError(err.message);
    } else if (isSignUp) {
      if (data?.session) {
        onClose();
      } else if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        setError('An account with this email already exists. Click Sign In instead.');
      } else {
        setMessage('Account created! Check your email to confirm your account.');
      }
    } else {
      onClose();
    }
  }

  async function handleSignOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    onClose();
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            className="glass-panel relative z-10 w-full max-w-md rounded-2xl p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cloud className="h-5 w-5 text-indigo-500 dark:text-indigo-400" strokeWidth={1.75} />
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Supabase Cloud Sync
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-900/5 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            {user ? (
              <div className="mt-4 space-y-4">
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/15 p-3.5 text-xs text-emerald-800 dark:text-emerald-200">
                  Signed in as <strong>{user.email}</strong>. Your applications and watchlist checks
                  sync automatically across devices.
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="glass-input inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-white/80 dark:text-slate-200 dark:hover:bg-white/10"
                >
                  <LogOut className="h-4 w-4" strokeWidth={1.75} />
                  Sign Out
                </button>
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Sign in to sync your application statuses, notes, and watchlist checks across devices.
                </p>

                <div className="flex gap-1.5 rounded-xl border border-slate-900/10 bg-slate-900/5 p-1 text-xs font-semibold dark:border-white/10 dark:bg-white/[0.04]">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('magic');
                      setError('');
                      setMessage('');
                    }}
                    className={`flex-1 rounded-lg py-1.5 transition ${
                      mode === 'magic'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-white/15 dark:text-white'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Magic Link
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('password');
                      setError('');
                      setMessage('');
                    }}
                    className={`flex-1 rounded-lg py-1.5 transition ${
                      mode === 'password'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-white/15 dark:text-white'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Email &amp; Password
                  </button>
                </div>

                {mode === 'magic' ? (
                  <form onSubmit={handleMagicLink} className="space-y-3">
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="glass-input w-full rounded-xl px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-600 disabled:opacity-50 dark:bg-white dark:text-slate-950 dark:hover:bg-indigo-400"
                    >
                      <Mail className="h-4 w-4" strokeWidth={1.75} />
                      {busy ? 'Sending...' : 'Send Magic Link'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={(e) => handlePasswordAuth(e, false)} className="space-y-3">
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="glass-input w-full rounded-xl px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none dark:text-white"
                    />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password"
                      className="glass-input w-full rounded-xl px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none dark:text-white"
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={busy}
                        className="flex-1 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-600 disabled:opacity-50 dark:bg-white dark:text-slate-950 dark:hover:bg-indigo-400"
                      >
                        Sign In
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={(e) => handlePasswordAuth(e, true)}
                        className="glass-input flex-1 rounded-xl px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-white/80 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-white/10"
                      >
                        Sign Up
                      </button>
                    </div>
                  </form>
                )}

                {error && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>}
                {message && <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">{message}</p>}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
