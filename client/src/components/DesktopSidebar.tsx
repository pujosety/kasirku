import React from 'react';
import {
  ChevronLeft,
  LogOut,
  RefreshCw,
  Store,
  User,
  Wifi,
  WifiOff,
} from 'lucide-react';

export interface SidebarNavItem<T extends string = string> {
  id: T;
  label: string;
  description?: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

interface DesktopSidebarProps<T extends string> {
  storeName: string;
  userName: string;
  userHandle: string;
  items: SidebarNavItem<T>[];
  activeId: T;
  collapsed: boolean;
  online: boolean;
  syncing: boolean;
  pendingCount: number;
  onSelect: (id: T) => void;
  onGoHome: () => void;
  onToggleCollapse: () => void;
  onSync: () => void;
  onLogout: () => void;
}

export function DesktopSidebar<T extends string>({
  storeName,
  userName,
  userHandle,
  items,
  activeId,
  collapsed,
  online,
  syncing,
  pendingCount,
  onSelect,
  onGoHome,
  onToggleCollapse,
  onSync,
  onLogout,
}: DesktopSidebarProps<T>) {
  const morphTextClass = `overflow-hidden whitespace-nowrap transition-[max-width,opacity,transform,filter,margin] duration-300 ease-morph ${
    collapsed
      ? 'pointer-events-none ml-0 max-w-0 -translate-x-2 opacity-0 blur-[2px]'
      : 'ml-2.5 max-w-[164px] translate-x-0 opacity-100 blur-0'
  }`;

  return (
    <aside
      aria-label="Navigasi Utama Desktop"
      className={`sticky top-3 z-40 hidden h-[calc(100dvh-1.5rem)] shrink-0 flex-col justify-between rounded-[28px] p-3 liquid-glass-strong transition-[width] duration-300 ease-morph will-change-[width] md:flex no-print ${
        collapsed ? 'w-[78px]' : 'w-[252px]'
      }`}
    >
      {/* Top: Store Identity & Navigation */}
      <div className="flex min-h-0 flex-col gap-3">
        {/* Brand Button */}
        <button
          type="button"
          onClick={onGoHome}
          title={collapsed ? `${storeName} — Beranda Laporan` : 'Kembali ke Laporan'}
          className="group relative flex w-full items-center rounded-2xl px-2 py-1.5 text-left transition-colors duration-200 hover:bg-white/55"
        >
          <div className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-glass-sm transition-transform duration-200 ease-apple group-active:scale-95">
            <Store className="h-5 w-5" />
          </div>
          <div className={`min-w-0 flex-1 ${morphTextClass}`}>
            <div className="truncate text-sm font-extrabold leading-tight text-slate-900">
              {storeName}
            </div>
            <div className="truncate text-[10px] font-semibold text-emerald-700/90">
              Kasir & Keuangan Pintar
            </div>
          </div>
        </button>

        <div className="mx-1 h-px bg-gradient-to-r from-transparent via-emerald-900/10 to-transparent" />

        {/* Navigation Links */}
        <nav className="space-y-1.5">
          {items.map((item) => {
            const Icon = item.icon;
            const active = activeId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                className={`group relative flex w-full items-center rounded-2xl px-2 py-2 text-left transition-all duration-200 ease-apple active:scale-[0.98] ${
                  active
                    ? 'liquid-nav-active text-emerald-950'
                    : 'border border-transparent text-slate-600 hover:border-white/60 hover:bg-white/45 hover:text-slate-900'
                }`}
              >
                <div
                  className={`relative flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl transition-all duration-200 ease-apple ${
                    active
                      ? 'bg-gradient-to-br from-emerald-600 to-teal-600 text-white shadow-glass-sm'
                      : 'bg-white/55 text-slate-600 group-hover:bg-white/80 group-hover:text-emerald-700'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                  {collapsed && item.badge !== undefined && item.badge > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-extrabold text-white shadow">
                      {item.badge}
                    </span>
                  )}
                </div>

                <div
                  className={`flex min-w-0 flex-1 items-center justify-between ${morphTextClass}`}
                >
                  <div className="min-w-0">
                    <div
                      className={`truncate text-xs font-extrabold ${
                        active ? 'text-emerald-900' : 'text-slate-700'
                      }`}
                    >
                      {item.label}
                    </div>
                    {item.description && (
                      <div className="truncate text-[10px] font-medium text-slate-500">
                        {item.description}
                      </div>
                    )}
                  </div>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="ml-2 shrink-0 rounded-full bg-amber-500/90 px-2 py-0.5 text-[10px] font-extrabold text-white shadow-sm">
                      {item.badge}
                    </span>
                  )}
                </div>

                {/* Floating Glass Tooltip when collapsed */}
                {collapsed && (
                  <span className="pointer-events-none absolute left-[calc(100%+12px)] z-50 translate-x-[-4px] whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 opacity-0 liquid-glass-modal transition-all duration-200 ease-apple group-hover:translate-x-0 group-hover:opacity-100">
                    {item.label}
                    {item.badge !== undefined && item.badge > 0
                      ? ` (${item.badge})`
                      : ''}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom: Sync Status, Account, Logout & Morph Toggle */}
      <div className="flex flex-col gap-1.5 pt-2">
        <div className="mx-1 mb-1 h-px bg-gradient-to-r from-transparent via-emerald-900/10 to-transparent" />

        {/* Sync Status Button */}
        <button
          type="button"
          onClick={onSync}
          className="group relative flex w-full items-center rounded-2xl px-2 py-1.5 text-left transition-all duration-200 ease-apple hover:bg-white/50 active:scale-[0.98]"
        >
          <div
            className={`flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl transition-colors ${
              online
                ? 'bg-emerald-500/15 text-emerald-700'
                : 'bg-amber-500/15 text-amber-700'
            }`}
          >
            {syncing ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : online ? (
              <Wifi className="h-4 w-4" />
            ) : (
              <WifiOff className="h-4 w-4" />
            )}
          </div>
          <div className={`min-w-0 flex-1 ${morphTextClass}`}>
            <div className="truncate text-xs font-bold text-slate-800">
              {online
                ? 'Server Online'
                : pendingCount > 0
                ? `Offline (${pendingCount})`
                : 'Mode Offline'}
            </div>
            <div className="truncate text-[10px] text-slate-500">
              Klik untuk sinkronisasi
            </div>
          </div>
          {collapsed && (
            <span className="pointer-events-none absolute left-[calc(100%+12px)] z-50 translate-x-[-4px] whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 opacity-0 liquid-glass-modal transition-all duration-200 ease-apple group-hover:translate-x-0 group-hover:opacity-100">
              {online ? 'Server Online • Sinkron' : 'Offline • Sinkron'}
            </span>
          )}
        </button>

        {/* Signed-in Admin + Logout */}
        <div className="group relative flex w-full items-center rounded-2xl bg-white/45 px-2 py-1.5">
          <div className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-slate-900/5 text-slate-700">
            <User className="h-4 w-4" />
          </div>
          <div
            className={`flex min-w-0 flex-1 items-center justify-between ${morphTextClass}`}
          >
            <div className="min-w-0">
              <div className="truncate text-xs font-extrabold text-slate-900">
                {userName}
              </div>
              <div className="truncate font-mono text-[10px] text-slate-500">
                @{userHandle}
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Keluar dari akun"
              className="ml-1.5 shrink-0 rounded-xl p-1.5 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-600"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
          {collapsed && (
            <button
              type="button"
              onClick={onLogout}
              title="Keluar dari akun"
              className="pointer-events-auto absolute left-[calc(100%+12px)] z-50 flex translate-x-[-4px] items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-bold text-rose-700 opacity-0 liquid-glass-modal transition-all duration-200 ease-apple before:absolute before:-left-4 before:inset-y-0 before:w-5 before:content-[''] group-hover:translate-x-0 group-hover:opacity-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              Keluar (@{userHandle})
            </button>
          )}
        </div>

        {/* Collapse / Expand Morph Trigger */}
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-expanded={!collapsed}
          title={collapsed ? 'Perluas Sidebar (Ctrl+B)' : 'Kecilkan Sidebar (Ctrl+B)'}
          className="group relative flex w-full items-center rounded-2xl border border-white/60 bg-white/40 px-2 py-1.5 text-left transition-all duration-200 ease-apple hover:bg-white/75 active:scale-[0.98]"
        >
          <div className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl text-emerald-700">
            <ChevronLeft
              className={`h-4 w-4 transition-transform duration-300 ease-morph ${
                collapsed ? 'rotate-180' : 'rotate-0'
              }`}
            />
          </div>
          <div className={`min-w-0 flex-1 ${morphTextClass}`}>
            <span className="text-xs font-bold text-slate-700">
              Kecilkan Menu
            </span>
          </div>
          {collapsed && (
            <span className="pointer-events-none absolute left-[calc(100%+12px)] z-50 translate-x-[-4px] whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 opacity-0 liquid-glass-modal transition-all duration-200 ease-apple group-hover:translate-x-0 group-hover:opacity-100">
              Perluas Menu (⌘/Ctrl+B)
            </span>
          )}
        </button>
      </div>
    </aside>
  );
}
