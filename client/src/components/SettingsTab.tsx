import React, { useMemo, useState } from 'react';
import {
  Bot,
  Cloud,
  Download,
  ImagePlus,
  KeyRound,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Store,
  Upload,
} from 'lucide-react';
import { AppDatabase, AuthProfile, StoreSettings } from '@shared/types';
import {
  DEMO_STATIC_QRIS,
  generateDynamicQris,
  parseQris,
} from '@shared/qris';
import { downloadTextFile } from '../lib/format';
import { QrCodeCard, decodeQrFromImageFile } from './QrCodeCard';
import {
  AuthSession,
  getSavedServerUrl,
  isPackagedAppOrigin,
  setSavedServerUrl,
  updateAuthCredentialsRemote,
} from '../lib/storage';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { useToast } from './ui/ToastContext';
import { WaBotPanel } from './WaBotPanel';

interface SettingsTabProps {
  db: AppDatabase;
  authUser: AuthProfile;
  online: boolean;
  pendingCount: number;
  onSaveSettings: (partial: Partial<StoreSettings>) => Promise<void>;
  onSyncNow: () => Promise<void>;
  onRefreshData: () => Promise<void>;
  onImportDatabase: (data: AppDatabase) => Promise<void>;
  onResetTransactions: () => Promise<void>;
  onAuthUpdated: (session: AuthSession) => void;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  db,
  authUser,
  online,
  pendingCount,
  onSaveSettings,
  onSyncNow,
  onRefreshData,
  onImportDatabase,
  onResetTransactions,
  onAuthUpdated,
}) => {
  const { showToast } = useToast();
  const [settingsSub, setSettingsSub] = useState<'store' | 'wabot'>('store');
  const [form, setForm] = useState<StoreSettings>({ ...db.settings });
  const [serverUrl, setServerUrl] = useState(getSavedServerUrl());
  const [saving, setSaving] = useState(false);
  const [testAmount, setTestAmount] = useState('15000');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  // Account credentials form
  const [credUsername, setCredUsername] = useState(authUser.username);
  const [credDisplayName, setCredDisplayName] = useState(authUser.displayName);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingAuth, setSavingAuth] = useState(false);

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAuth(true);
    try {
      const updated = await updateAuthCredentialsRemote({
        currentPassword,
        newUsername: credUsername.trim(),
        newDisplayName: credDisplayName.trim(),
        newPassword: newPassword || undefined,
      });
      onAuthUpdated(updated);
      setCurrentPassword('');
      setNewPassword('');
      showToast('Akun login & password berhasil diperbarui!', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal memperbarui akun login',
        'error'
      );
    } finally {
      setSavingAuth(false);
    }
  };

  const qrisInfo = parseQris(form.staticQris || '');

  const testDynamicPayload = useMemo(() => {
    const amt = Number(testAmount.replace(/[^\d]/g, '')) || 0;
    if (!qrisInfo.valid || amt <= 0) return '';
    try {
      return generateDynamicQris(form.staticQris, amt);
    } catch {
      return '';
    }
  }, [form.staticQris, qrisInfo.valid, testAmount]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveSettings(form);
      showToast('Pengaturan toko & QRIS disimpan!', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveServerUrl = async () => {
    setSavedServerUrl(serverUrl);
    await onSyncNow();
    showToast(
      serverUrl ? `Server disetel ke ${serverUrl}` : 'URL server direset ke default',
      'info'
    );
  };

  const handleUploadQrImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const decoded = await decodeQrFromImageFile(file);
      const parsed = parseQris(decoded);
      if (!parsed.valid) {
        throw new Error(parsed.error || 'QR Code bukan format QRIS yang valid');
      }
      setForm((prev) => ({ ...prev, staticQris: decoded }));
      showToast(
        `QRIS "${parsed.merchantName}" terbaca. Klik Simpan Pengaturan.`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal membaca gambar QRIS',
        'error'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleExportJson = () => {
    downloadTextFile(
      `kasirku-backup-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(db, null, 2),
      'application/json'
    );
    showToast('File backup JSON diunduh', 'success');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as AppDatabase;
      await onImportDatabase(parsed);
      showToast('Database backup berhasil direstore!', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'File backup tidak valid',
        'error'
      );
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-4">
      <div className="no-scrollbar flex w-full gap-1 overflow-x-auto rounded-2xl p-1 liquid-glass-pill sm:w-fit">
        <button
          type="button"
          onClick={() => setSettingsSub('store')}
          className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all duration-200 ease-apple ${
            settingsSub === 'store'
              ? 'liquid-btn-primary text-white'
              : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
          }`}
        >
          <Store className="h-3.5 w-3.5" />
          Toko, QRIS & Akun
        </button>
        <button
          type="button"
          onClick={() => setSettingsSub('wabot')}
          className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all duration-200 ease-apple ${
            settingsSub === 'wabot'
              ? 'liquid-btn-primary text-white'
              : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
          }`}
        >
          <Bot className="h-3.5 w-3.5" />
          Bot WA & Voice Note
        </button>
      </div>

      {settingsSub === 'wabot' ? (
        <WaBotPanel onTransactionCreated={onRefreshData} />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Store & QRIS Form */}
      <form
        onSubmit={handleSave}
        className="liquid-glass-card space-y-4 rounded-2xl p-5 lg:col-span-7"
      >
        <h2 className="text-base font-bold text-slate-900">
          Identitas Toko & QRIS Merchant
        </h2>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-slate-600">Nama Toko</label>
            <input
              type="text"
              value={form.storeName}
              onChange={(e) => setForm({ ...form, storeName: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">No. Telepon</label>
            <input
              type="text"
              value={form.storePhone}
              onChange={(e) => setForm({ ...form, storePhone: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs font-semibold text-slate-600">Alamat Toko</label>
            <input
              type="text"
              value={form.storeAddress}
              onChange={(e) => setForm({ ...form, storeAddress: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">Nama Kasir Default</label>
            <input
              type="text"
              value={form.cashierName}
              onChange={(e) => setForm({ ...form, cashierName: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">Pajak PPN (%)</label>
            <input
              type="number"
              min="0"
              max="100"
              step="0.5"
              value={form.taxRate}
              onChange={(e) => setForm({ ...form, taxRate: Number(e.target.value) })}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs font-semibold text-slate-600">Footer Struk</label>
            <input
              type="text"
              value={form.receiptFooter}
              onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-800">
              String QRIS Statis Merchant (EMVCo)
            </label>
            <div className="flex gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                <ImagePlus className="h-3.5 w-3.5 text-emerald-600" />
                Scan Gambar QRIS
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleUploadQrImage}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={() => setForm({ ...form, staticQris: DEMO_STATIC_QRIS })}
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Reset Demo
              </button>
            </div>
          </div>

          <textarea
            rows={3}
            value={form.staticQris}
            onChange={(e) => setForm({ ...form, staticQris: e.target.value })}
            className="mt-2 w-full rounded-xl border border-slate-300 p-2.5 font-mono text-[11px]"
          />

          <div className="mt-1.5 text-xs">
            {qrisInfo.valid ? (
              <span className="font-semibold text-emerald-700">
                ✓ Valid — Merchant: {qrisInfo.merchantName || '-'} ({qrisInfo.merchantCity || '-'})
              </span>
            ) : (
              <span className="font-semibold text-rose-600">
                ✗ {qrisInfo.error || 'Format QRIS tidak valid'}
              </span>
            )}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
        </button>
      </form>

      {/* Right column: QRIS Tester, Sync & Backup */}
      <div className="space-y-4 lg:col-span-5">
        {/* Uji Preview QRIS Merchant */}
        <div className="liquid-glass-card rounded-2xl p-5">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-emerald-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Uji QRIS Toko (Preview Nominal)
              </h3>
              <p className="text-[11px] text-slate-500">
                Tes hasil QRIS dinamis sebelum dipakai di Kasir
              </p>
            </div>
          </div>

          <div className="mt-3 flex items-center gap-2">
            <span className="text-xs font-bold text-slate-500">Rp</span>
            <input
              type="text"
              inputMode="numeric"
              value={testAmount ? Number(testAmount).toLocaleString('id-ID') : ''}
              onChange={(e) => setTestAmount(e.target.value.replace(/[^\d]/g, ''))}
              className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-sm font-extrabold text-slate-900"
            />
          </div>

          {testDynamicPayload && (
            <div className="mt-3">
              <QrCodeCard
                payload={testDynamicPayload}
                amount={Number(testAmount) || 0}
                size={165}
                compact
              />
            </div>
          )}
        </div>

        <div className="liquid-glass-card rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cloud className="h-5 w-5 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Sinkronisasi Server Wasmer
              </h3>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                online
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-700'
              }`}
            >
              {online ? 'Terhubung' : 'Mode Offline'}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            {isPackagedAppOrigin()
              ? 'Kamu sedang memakai aplikasi Android APK. Masukkan URL Wasmer untuk sinkronisasi real-time.'
              : 'Di Web Wasmer, sinkronisasi terhubung otomatis ke server.'}
          </p>

          <div className="mt-3 space-y-2">
            <input
              type="url"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder="https://kasirku.wasmer.app"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleSaveServerUrl}
                className="flex-1 rounded-xl bg-slate-900 py-2 text-xs font-bold text-white hover:bg-slate-800"
              >
                Simpan URL & Test
              </button>
              <button
                type="button"
                onClick={onSyncNow}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync ({pendingCount})
              </button>
            </div>
          </div>
        </div>

        <div className="liquid-glass-card rounded-2xl p-5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-emerald-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Akun & Keamanan Login
              </h3>
              <p className="text-[11px] text-slate-500">
                Ubah username, nama tampilan, atau password/PIN akun
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveCredentials} className="mt-3 space-y-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="text-[11px] font-semibold text-slate-600">
                  Username
                </label>
                <input
                  required
                  type="text"
                  value={credUsername}
                  onChange={(e) => setCredUsername(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600">
                  Nama Tampilan
                </label>
                <input
                  required
                  type="text"
                  value={credDisplayName}
                  onChange={(e) => setCredDisplayName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600">
                Password Saat Ini (Wajib)
              </label>
              <input
                required
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Masukkan password saat ini..."
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600">
                Password / PIN Baru (Kosongkan jika tidak ganti)
              </label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimal 4 karakter..."
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={savingAuth}
              className="min-h-[40px] w-full rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {savingAuth ? 'Menyimpan...' : 'Perbarui Akun Login'}
            </button>
          </form>
        </div>

        <div className="liquid-glass-card rounded-2xl p-5">
          <h3 className="text-sm font-bold text-slate-900">Backup & Restore Data</h3>
          <p className="mt-1 text-xs text-slate-500">
            Simpan seluruh menu, transaksi, stock opname, dan pengaturan ke file JSON.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={handleExportJson}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-4 w-4 text-emerald-600" />
              Export Backup
            </button>
            <label className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 py-2.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100">
              <Upload className="h-4 w-4" />
              Import Backup
              <input
                type="file"
                accept="application/json,.json"
                onChange={handleImportJson}
                className="hidden"
              />
            </label>
          </div>
          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Transaksi & Kas Demo (Simpan Menu)
          </button>
        </div>
      </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmResetOpen}
        title="Reset Riwayat Transaksi & Kas?"
        description="Seluruh riwayat transaksi, mutasi kas laci, tutup shift, kartu stok, dan stock opname akan dibersihkan. Katalog menu dan kategori tetap aman."
        confirmLabel="Ya, Reset Sekarang"
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={async () => {
          await onResetTransactions();
          setConfirmResetOpen(false);
          showToast('Riwayat transaksi & kas dibersihkan', 'info');
        }}
      />
    </div>
  );
};
