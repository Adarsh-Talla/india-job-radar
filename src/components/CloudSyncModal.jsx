import React, { useState } from 'react';
import { X, Cloud, LogOut, Mail } from 'lucide-react';
import { supabase } from '../services/supabaseClient';

export default function CloudSyncModal({ isOpen, onClose, user }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState('magic'); // 'magic' | 'password'
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!isOpen) return null;

  async function handleMagicLink(e) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError('');
    setMessage('');
    const { error: err } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.href },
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
    setBusy(true);
    setError('');
    setMessage('');
    const fn = isSignUp
      ? supabase.auth.signUp({ email, password })
      : supabase.auth.signInWithPassword({ email, password });
    const { error: err } = await fn;
    setBusy(false);
    if (err) {
      setError(err.message);
    } else if (isSignUp) {
      setMessage('Account created! Check your email if confirmation is enabled.');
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cloud className="h-5 w-5 text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900">Supabase Cloud Sync</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {user ? (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
              Signed in as <strong>{user.email}</strong>. Your applications and watchlist checks sync
              automatically across devices.
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-4 w-4" />
              Sign Out
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <p className="text-xs text-slate-500">
              Sign in to sync your application statuses, notes, and watchlist checks across devices.
            </p>

            <div className="flex gap-2 rounded-lg bg-slate-100 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setMode('magic')}
                className={`flex-1 rounded-md py-1.5 ${
                  mode === 'magic' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                Magic Link
              </button>
              <button
                type="button"
                onClick={() => setMode('password')}
                className={`flex-1 rounded-md py-1.5 ${
                  mode === 'password' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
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
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-600 disabled:opacity-50"
                >
                  <Mail className="h-4 w-4" />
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
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex-1 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-600 disabled:opacity-50"
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={(e) => handlePasswordAuth(e, true)}
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Sign Up
                  </button>
                </div>
              </form>
            )}

            {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
            {message && <p className="text-xs font-medium text-emerald-700">{message}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
