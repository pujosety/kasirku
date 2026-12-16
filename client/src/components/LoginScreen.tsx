import React, { useState } from 'react';
import { Eye, EyeOff, Lock, LogIn, Store, User } from 'lucide-react';
import { AuthSession, loginWithServerOrOffline } from '../lib/storage';

interface LoginScreenProps {
  storeName?: string;
  onSuccess: (session: AuthSession) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  storeName = 'KasirKu',
  onSuccess,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const session = await loginWithServerOrOffline(username, password);
      onSuccess(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal login');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="kasirku-ambient-bg flex min-h-[100dvh] items-center justify-center p-4">
      <div className="glass-modal-enter w-full max-w-sm rounded-[28px] p-6 liquid-glass-strong sm:p-7">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-glass-sm">
            <Store className="h-7 w-7" />
          </div>
          <h1 className="mt-3 text-xl font-extrabold text-slate-900">
            {storeName}
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Masuk untuk mengakses Kasir, Stok & Laporan Keuangan
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-3.5">
          <div>
            <label className="text-xs font-bold text-slate-700">Username</label>
            <div className="relative mt-1">
              <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                required
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Masukkan username..."
                className="liquid-glass-input w-full rounded-2xl py-2.5 pl-9 pr-3 text-sm font-semibold text-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700">Password / PIN</label>
            <div className="relative mt-1">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                required
                type={showPass ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password..."
                className="liquid-glass-input w-full rounded-2xl py-2.5 pl-9 pr-10 text-sm font-semibold text-slate-900"
              />
              <button
                type="button"
                onClick={() => setShowPass(!showPass)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-700"
              >
                {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="liquid-btn-primary flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl py-2.5 text-sm font-bold text-white disabled:opacity-50"
          >
            <LogIn className="h-4 w-4" />
            {loading ? 'Memeriksa...' : 'Masuk ke KasirKu'}
          </button>
        </form>
      </div>
    </div>
  );
};
