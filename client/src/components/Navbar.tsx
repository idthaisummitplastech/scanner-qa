import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStation } from '../context/StationContext';
import { usePlant } from '../context/PlantContext';
import { motion, useReducedMotion } from 'motion/react';
import {
  QrCode,
  Monitor,
  Shield,
  LogOut,
  User as UserIcon,
  Lock,
  KeyRound,
  Server,
  Smartphone,
  Bell,
  BookOpen,
  ClipboardEdit,
  AlertTriangle,
  AlertOctagon,
  PackagePlus,
  Menu,
  ChevronDown,
  Sun,
  Moon,
  ArrowLeftRight,
  Search,
} from 'lucide-react';
import { openCommandPalette } from './CommandPalette';
import { StationModal } from './StationModal';
import { MfaModal } from './MfaModal';
import { ChangePasswordModal } from './ChangePasswordModal';
import { ServerUrlModal } from './ServerUrlModal';
import { ThemeToggle } from './ThemeToggle';
import { NetworkStatusWidget } from './NetworkStatusWidget';
import { DropdownMenu, DropdownItem } from './DropdownMenu';
import { useTheme } from '../context/ThemeContext';
import { apiRequest, getServerOrigin, isNativeAndroid } from '../utils/api';
import { NOTIFICATIONS_UPDATED_EVENT } from '../utils/notifications';
import { App as CapacitorApp } from '@capacitor/app';
import { hapticTap } from '../utils/haptics';

interface EditNotificationItem {
  id: number;
  batch_id: number;
  receipt_code: string;
  plant: 'KIIC' | 'GIIC' | 'CUSTOMER';
  working_date: string;
  working_area_name: string;
  requester_name: string;
  reason: string;
  created_at: string;
}

interface ReoccurrenceNotificationItem {
  plant: 'KIIC' | 'GIIC' | 'CUSTOMER' | string;
  working_date: string;
  part_number: string;
  part_name: string;
  model: string;
  ng_type_id: number;
  ng_type_name: string;
  spesifik_part_ng: string;
  occurrence_count: number;
  total_ng_qty: number;
  total_repair_ok: number;
  last_occurred_at: string;
  prev_occurred_date: string | null;
}

interface ReplacementNotificationItem {
  line_id: number;
  batch_id: number;
  receipt_code: string;
  plant: 'KIIC' | 'GIIC' | 'CUSTOMER' | string;
  working_date: string;
  working_area_name: string;
  inspector_name: string;
  part_number: string;
  part_name: string;
  total_ng: number;
  total_instant_repair: number;
  replacement_qty: number;
  decision: 'yes' | 'irreparable' | string;
  specific_ng_part?: string | null;
  items?: Array<{
    ng_type_name: string;
    target: 'part' | 'subpart';
    specific_ng_part?: string | null;
    qty: number;
  }>;
  types: string[];
  created_at: string;
}

interface NotificationFeed {
  enabled: boolean;
  can_approve?: boolean;
  pending_count: number;
  items: EditNotificationItem[];
  reoccurrence_count?: number;
  reoccurrence_working_date?: string;
  reoccurrence_items?: ReoccurrenceNotificationItem[];
  replacement_count?: number;
  replacement_items?: ReplacementNotificationItem[];
  total_badge_count?: number;
}

interface NavbarProps {
  onOpenMobileMenu?: () => void;
  showMenuButton?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({ onOpenMobileMenu, showMenuButton = false }) => {
  const { user, isAuthenticated, logout } = useAuth();
  const { activePlant, canSwitchPlants, isCustomerOperator, switchPlant } = usePlant();
  const { isDark, toggleTheme } = useTheme();
  const {
    computerCode,
    clientIp,
    isLockedByIp,
    setIsModalOpen: openStationModal,
    detectStationByIp,
    fetchStations,
  } = useStation();

  const [isMfaModalOpen, setIsMfaModalOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const nativeAndroid = isNativeAndroid();
  const [isServerModalOpen, setIsServerModalOpen] = useState(false);
  const isSuperAdmin = Boolean(
    isAuthenticated &&
      user &&
      user.role_name?.trim().toLowerCase() === 'super admin'
  );
  const [notif, setNotif] = useState<NotificationFeed>({
    enabled: false,
    can_approve: false,
    pending_count: 0,
    items: [],
    reoccurrence_count: 0,
    reoccurrence_items: [],
    replacement_count: 0,
    replacement_items: [],
    total_badge_count: 0,
  });
  const [notifTab, setNotifTab] = useState<'reoccurrence' | 'replacements' | 'approvals'>('reoccurrence');
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const isNotifOpenRef = useRef(false);
  isNotifOpenRef.current = isNotifOpen;
  const [pageVisible, setPageVisible] = useState(true);
  const prefersReduced = useReducedMotion();
  const notifContainerRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const loadNotifRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    if (!isAuthenticated || !user) {
      setNotif({
        enabled: false,
        can_approve: false,
        pending_count: 0,
        items: [],
        reoccurrence_count: 0,
        reoccurrence_items: [],
        replacement_count: 0,
        replacement_items: [],
        total_badge_count: 0,
      });
      setIsNotifOpen(false);
      loadNotifRef.current = null;
      return;
    }
    let alive = true;
    const loadNotif = async () => {
      try {
        const res = await apiRequest<NotificationFeed>('/inspections/notifications');
        if (alive && res) {
          const pendingCount = res.pending_count || 0;
          const reoccCount = res.reoccurrence_count || 0;
          const replCount = res.replacement_count || 0;
          setNotif({
            enabled: Boolean(res.enabled),
            can_approve: Boolean(res.can_approve ?? res.pending_count !== undefined),
            pending_count: pendingCount,
            items: res.items || [],
            reoccurrence_count: reoccCount,
            reoccurrence_working_date: res.reoccurrence_working_date,
            reoccurrence_items: res.reoccurrence_items || [],
            replacement_count: replCount,
            replacement_items: res.replacement_items || [],
            total_badge_count: res.total_badge_count ?? pendingCount + reoccCount + replCount,
          });
          if (!isNotifOpenRef.current) {
            if (replCount > 0 && reoccCount === 0) {
              setNotifTab('replacements');
            } else if (reoccCount === 0 && pendingCount > 0) {
              setNotifTab('approvals');
            } else if (reoccCount > 0) {
              setNotifTab('reoccurrence');
            }
          }
        }
      } catch {
        /* ignore transient poll error */
      }
    };
    let inFlight = false;
    let lastFetchAt = 0;
    const loadNotifGuarded = async (force = false) => {
      if (!alive || inFlight) return;
      if (!force && typeof document !== 'undefined' && document.hidden) return;
      const now = Date.now();
      if (!force && now - lastFetchAt < 2500) return;
      inFlight = true;
      lastFetchAt = now;
      try {
        await loadNotif();
      } finally {
        inFlight = false;
      }
    };
    loadNotifRef.current = () => loadNotifGuarded(true);
    void loadNotifGuarded(true);
    // Jittered 18-24s polling prevents thundering-herd spikes when many tabs are open; paused in background tabs
    const pollMs = 18000 + Math.floor(Math.random() * 6000);
    const timer = window.setInterval(() => void loadNotifGuarded(false), pollMs);
    const onFocus = () => void loadNotifGuarded(false);
    const onVisibility = () => {
      setPageVisible(!document.hidden);
      if (!document.hidden) void loadNotifGuarded(false);
    };
    const onUpdated = () => void loadNotifGuarded(true);
    window.addEventListener('focus', onFocus);
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, onUpdated);
    document.addEventListener('visibilitychange', onVisibility);
    let appListenerPromise: Promise<{ remove: () => Promise<void> }> | null = null;
    if (nativeAndroid) {
      appListenerPromise = CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) void loadNotif();
      });
    }
    return () => {
      alive = false;
      loadNotifRef.current = null;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, onUpdated);
      document.removeEventListener('visibilitychange', onVisibility);
      if (appListenerPromise) {
        void appListenerPromise.then((h) => h.remove()).catch(() => {});
      }
    };
  }, [isAuthenticated, user?.id, nativeAndroid]);

  useEffect(() => {
    if (!isSuperAdmin) {
      setIsServerModalOpen(false);
      return;
    }
    const onOpenServerModal = () => setIsServerModalOpen(true);
    window.addEventListener('qgate:open-server-url-modal', onOpenServerModal);
    return () => window.removeEventListener('qgate:open-server-url-modal', onOpenServerModal);
  }, [isSuperAdmin]);

  useEffect(() => {
    if (!isNotifOpen) return;
    const onDown = (e: MouseEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setIsNotifOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsNotifOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [isNotifOpen]);

  const canSelectStation = Boolean(user && !user.workstation_bound);
  const assignedStationCode = user?.assigned_computer_code || computerCode;
  const userMenuKeys = useMemo(() => new Set((user?.menus || []).map((m) => m.key)), [user?.menus]);
  const hasInspectionForm = userMenuKeys.has('inspection.form');
  const brandTarget = !isAuthenticated
    ? '/scan'
    : user?.must_change_password
      ? '/profile'
      : hasInspectionForm && !userMenuKeys.has('dashboard')
        ? '/inspections/new'
        : user?.landing_route || '/profile';

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const accountItems = useMemo<DropdownItem[]>(() => {
    if (!user) return [];
    const menuKeys = new Set((user.menus || []).map((m) => m.key));
    const isGmOnly = menuKeys.size === 1 && menuKeys.has('inspection.dashboard');
    const items: DropdownItem[] = [
      ...(!isGmOnly
        ? [
            {
              id: 'station',
              label: `Workstation: ${canSelectStation ? computerCode : assignedStationCode}`,
              description: canSelectStation
                ? isLockedByIp
                  ? `Terkunci IP ${clientIp || ''}`
                  : 'Klik untuk ganti workstation'
                : 'Terkunci ke line ini',
              icon: canSelectStation ? (
                <Monitor className="w-4 h-4 text-slate-400" />
              ) : (
                <Lock className="w-4 h-4 text-slate-400" />
              ),
              disabled: !canSelectStation,
              onClick: () => {
                if (canSelectStation) openStationModal(true);
              },
            },
          ]
        : []),
      {
        id: 'profile',
        label: 'Profil Akun',
        description: user.employee_id ? `NIK: ${user.employee_id}` : `@${user.username}`,
        icon: <UserIcon className="w-4 h-4 text-slate-400" />,
        onClick: () => navigate('/profile'),
      },
      ...(isSuperAdmin && menuKeys.has('sop.guide')
        ? [
            {
              id: 'sop',
              label: 'Panduan & Unduh SOP',
              description: 'SOP resmi Web & APK (PDF · Super Admin)',
              icon: <BookOpen className="w-4 h-4 text-teal-500" />,
              onClick: () => navigate('/sop'),
            },
          ]
        : []),
      ...(!isGmOnly
        ? [
            {
              id: 'scanner',
              label: 'Mode Scanner Publik',
              icon: <QrCode className="w-4 h-4 text-slate-400" />,
              onClick: () => navigate('/scan'),
            },
          ]
        : []),
      {
        id: 'theme-switch',
        label: isDark ? 'Ganti ke Mode Terang' : 'Ganti ke Mode Gelap',
        description: isDark ? 'Tampilan cerah untuk siang hari' : 'Tampilan gelap nyaman di mata',
        icon: isDark ? (
          <Sun className="w-4 h-4 text-amber-400" />
        ) : (
          <Moon className="w-4 h-4 text-indigo-500" />
        ),
        onClick: () => {
          hapticTap();
          toggleTheme();
        },
        dividerBefore: true,
      },
      {
        id: 'mfa',
        label: user.mfa_enabled ? 'Keamanan MFA (Aktif)' : 'Aktifkan MFA',
        description: user.mfa_enabled ? 'Google Authenticator aktif' : 'Tambah proteksi 2 langkah',
        icon: (
          <Shield
            className={`w-4 h-4 ${user.mfa_enabled ? 'text-emerald-500' : 'text-amber-500'}`}
          />
        ),
        onClick: () => setIsMfaModalOpen(true),
      },
      {
        id: 'password',
        label: 'Ubah Password',
        icon: <KeyRound className="w-4 h-4 text-slate-400" />,
        onClick: () => setIsPasswordModalOpen(true),
      },
      ...(isSuperAdmin && menuKeys.has('app.server_config')
        ? [
            {
              id: 'server-config-page',
              label: 'Server & APK Config',
              description: 'Atur URL LAN / Internet untuk seluruh APK',
              icon: <Server className="w-4 h-4 text-teal-500" />,
              onClick: () => navigate('/server-config'),
            },
          ]
        : []),
      ...(nativeAndroid && isSuperAdmin
        ? [
            {
              id: 'server',
              label: 'Atur URL Server Perangkat',
              description: getServerOrigin() || 'Wi-Fi / Cloudflare',
              icon: <Server className="w-4 h-4 text-slate-400" />,
              onClick: () => setIsServerModalOpen(true),
            },
          ]
        : !nativeAndroid
          ? [
              {
                id: 'download',
                label: 'Unduh Aplikasi Android',
                description: 'APK Honeywell EDA52 / PWA',
                icon: <Smartphone className="w-4 h-4 text-slate-400" />,
                onClick: () => navigate('/download-app'),
              },
            ]
          : []),
      {
        id: 'logout',
        label: 'Keluar',
        icon: <LogOut className="w-4 h-4" />,
        tone: 'danger',
        dividerBefore: true,
        onClick: handleLogout,
      },
    ];
    return items;
  }, [
    user,
    canSelectStation,
    computerCode,
    assignedStationCode,
    isLockedByIp,
    clientIp,
    nativeAndroid,
    isSuperAdmin,
    isDark,
    toggleTheme,
    navigate,
  ]);

  return (
    <>
      <header className="sticky top-0 z-[45] w-full glass-navbar border-b border-slate-200/80 dark:border-slate-800/80 pt-safe">
        <div className="w-full px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
          {/* Left: Clean Brand + Single Smart Plant Badge (zero crowding on 360px APK screens) */}
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {!isAuthenticated && showMenuButton && onOpenMobileMenu && (
              <button
                type="button"
                onClick={() => {
                  hapticTap();
                  onOpenMobileMenu();
                }}
                aria-label="Buka menu navigasi"
                className="md:hidden p-2 -ml-1 rounded-xl neu-pill text-slate-600 dark:text-slate-300 shrink-0"
              >
                <Menu className="w-4 h-4" />
              </button>
            )}

            <Link
              to={brandTarget}
              onClick={() => hapticTap()}
              className="flex items-center gap-2 min-w-0 group shrink"
            >
              <div className="w-8 h-8 rounded-xl neu-btn-primary flex items-center justify-center text-white shrink-0">
                <QrCode className="w-4 h-4" />
              </div>
              <span className="font-extrabold text-sm sm:text-[15px] tracking-tight text-slate-900 dark:text-white truncate">
                <span className="sm:hidden">QGate</span>
                <span className="hidden sm:inline">System-QGate</span>
              </span>
            </Link>

            {isAuthenticated && user && (
              canSwitchPlants ? (
                <button
                  type="button"
                  onClick={() => {
                    hapticTap();
                    switchPlant(activePlant === 'KIIC' ? 'GIIC' : 'KIIC');
                  }}
                  title={`Plant aktif: ${activePlant} — ketuk untuk pindah ${activePlant === 'KIIC' ? 'GIIC' : 'KIIC'}`}
                  aria-label={`Plant aktif ${activePlant}, ketuk untuk ganti`}
                  className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-lg border uppercase tracking-wider shrink-0 active:scale-95 transition ${
                    activePlant === 'GIIC'
                      ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/35'
                      : 'bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-500/35'
                  }`}
                >
                  <span>{activePlant}</span>
                  <ArrowLeftRight className="w-2.5 h-2.5 opacity-75 md:hidden" />
                </button>
              ) : (
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border uppercase tracking-wider shrink-0 ${
                    isCustomerOperator
                      ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30'
                      : activePlant === 'GIIC'
                        ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/30'
                        : 'bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-500/30'
                  }`}
                >
                  {isCustomerOperator ? 'Customer' : activePlant}
                </span>
              )
            )}
          </div>

          {/* Right: Balanced, spacious controls (max 3 compact items on mobile/APK) */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Desktop quick Input Inspeksi CTA (mobile/APK already has Input as Tab #1 in Bottom Dock) */}
            {isAuthenticated && hasInspectionForm && (
              <Link
                to="/inspections/new"
                onClick={() => hapticTap()}
                className="hidden md:inline-flex neu-btn-primary items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold text-white shrink-0"
                title="Buka Form Input Inspeksi"
              >
                <ClipboardEdit className="w-3.5 h-3.5" />
                <span>Input Inspeksi</span>
              </Link>
            )}

            {/* Desktop quick Trouble Registration CTA for Leader / Supervisor / Admin QC / Super Admin (hidden for Operator & GM) */}
            {isAuthenticated && userMenuKeys.has('trouble.registration') && (
              <Link
                to="/trouble-registration"
                onClick={() => hapticTap()}
                className="hidden md:inline-flex neu-pill items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold text-amber-800 dark:text-amber-200 border border-amber-300/80 dark:border-amber-500/40 hover:border-amber-400 shrink-0"
                title="Buka Menu Trouble Registration"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="hidden lg:inline">Trouble Registration</span>
                <span className="lg:hidden">Trouble</span>
              </Link>
            )}

            {/* Floating Pill Command Palette trigger (desktop + tablet; keyboard shortcut Ctrl/Cmd+K) */}
            {isAuthenticated && (
              <button
                type="button"
                onClick={() => openCommandPalette()}
                aria-label="Buka pencarian menu cepat (Ctrl+K)"
                title="Cari menu / perintah cepat (Ctrl+K)"
                className="hidden sm:inline-flex neu-pill items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
              >
                <Search className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                <span className="hidden lg:inline">Cari Cepat</span>
                <kbd className="hidden lg:inline-block rounded bg-slate-200/80 dark:bg-slate-800 px-1.5 py-0.5 text-[9px] font-mono text-slate-600 dark:text-slate-300">
                  Ctrl K
                </kbd>
              </button>
            )}

            {/* Interactive Network Speed & Server Telemetry */}
            <NetworkStatusWidget />

            {/* Notification Bell (Admin QC / Supervisor / Super Admin: Re-Occurrence, Form C Replacements & Edit Approvals) */}
            {isAuthenticated && notif.enabled && (
              <div className="relative" ref={notifContainerRef}>
                {(() => {
                  const reoccCount = notif.reoccurrence_count || 0;
                  const replCount = notif.replacement_count || 0;
                  const totalBadge =
                    notif.total_badge_count ?? notif.pending_count + reoccCount + replCount;
                  const hasReocc = reoccCount > 0;
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          hapticTap();
                          setIsNotifOpen((prev) => {
                            const next = !prev;
                            if (next && loadNotifRef.current) void loadNotifRef.current();
                            return next;
                          });
                        }}
                        aria-expanded={isNotifOpen}
                        aria-label={`Notifikasi kualitas (${totalBadge} aktif)`}
                        title="Alert Re-Occurrence, Permintaan Pengganti & Pengajuan Edit"
                        className={`relative w-9 h-9 rounded-xl border flex items-center justify-center active:scale-95 transition cursor-pointer ${
                          hasReocc
                            ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-500/40'
                            : totalBadge > 0
                              ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/40'
                              : 'neu-pill text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <motion.span
                          animate={
                            (hasReocc || replCount > 0) && !prefersReduced && pageVisible
                              ? { rotate: [0, -14, 14, -8, 8, 0] }
                              : { rotate: 0 }
                          }
                          transition={
                            (hasReocc || replCount > 0) && !prefersReduced && pageVisible
                              ? { duration: 0.9, repeat: Infinity, repeatDelay: 5.5, ease: 'easeInOut' }
                              : { duration: 0.2 }
                          }
                          className="inline-flex"
                        >
                          <Bell className="w-4 h-4" />
                        </motion.span>
                        {totalBadge > 0 && (
                          <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center shadow-sm">
                            {hasReocc && !prefersReduced && pageVisible && (
                              <span
                                aria-hidden="true"
                                className="absolute inset-0 rounded-full bg-rose-500 animate-ping opacity-60"
                              />
                            )}
                            <span className="relative z-10">
                              {totalBadge > 99 ? '99+' : totalBadge}
                            </span>
                          </span>
                        )}
                      </button>

                      {isNotifOpen && (
                        <div className="fixed inset-x-3 top-[calc(3.75rem+env(safe-area-inset-top,0px))] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-1.5 sm:w-[430px] max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-5.5rem)] rounded-2xl glass-modal shadow-2xl z-50 overflow-hidden text-left animate-panel-enter">
                          <div className="px-3.5 pt-3 pb-2.5 border-b border-slate-200/70 dark:border-slate-800 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                                Pusat Notifikasi Kualitas
                              </p>
                              <Link
                                to={
                                  notifTab === 'reoccurrence'
                                    ? '/reoccurrence'
                                    : notifTab === 'replacements'
                                      ? '/inspections?tab=replacements'
                                      : '/inspections?tab=approvals'
                                }
                                onClick={() => setIsNotifOpen(false)}
                                className="text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:underline shrink-0"
                              >
                                {notifTab === 'reoccurrence' ? 'Buka Monitor' : 'Lihat Semua'}
                              </Link>
                            </div>
                            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900/80 border border-slate-300/60 dark:border-slate-800">
                              <button
                                type="button"
                                onClick={() => setNotifTab('reoccurrence')}
                                className={`relative py-1.5 px-1.5 rounded-lg text-[10px] sm:text-[11px] font-bold transition cursor-pointer flex items-center justify-center gap-1 ${
                                  notifTab === 'reoccurrence'
                                    ? 'text-white'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                              >
                                {notifTab === 'reoccurrence' && (
                                  <motion.span
                                    layoutId="navbar-notif-tab"
                                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                                    className="absolute inset-0 rounded-lg bg-rose-600 shadow-sm"
                                  />
                                )}
                                <span className="relative z-10 flex items-center gap-1 truncate">
                                  <AlertOctagon className="w-3 h-3 shrink-0" />
                                  <span>Re-Occ ({reoccCount})</span>
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setNotifTab('replacements')}
                                className={`relative py-1.5 px-1.5 rounded-lg text-[10px] sm:text-[11px] font-bold transition cursor-pointer flex items-center justify-center gap-1 ${
                                  notifTab === 'replacements'
                                    ? 'text-white'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                              >
                                {notifTab === 'replacements' && (
                                  <motion.span
                                    layoutId="navbar-notif-tab"
                                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                                    className="absolute inset-0 rounded-lg bg-amber-600 shadow-sm"
                                  />
                                )}
                                <span className="relative z-10 flex items-center gap-1 truncate">
                                  <PackagePlus className="w-3 h-3 shrink-0" />
                                  <span>Pengganti ({replCount})</span>
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setNotifTab('approvals')}
                                className={`relative py-1.5 px-1.5 rounded-lg text-[10px] sm:text-[11px] font-bold transition cursor-pointer flex items-center justify-center gap-1 ${
                                  notifTab === 'approvals'
                                    ? 'text-white'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                              >
                                {notifTab === 'approvals' && (
                                  <motion.span
                                    layoutId="navbar-notif-tab"
                                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                                    className="absolute inset-0 rounded-lg bg-teal-600 shadow-sm"
                                  />
                                )}
                                <span className="relative z-10 truncate">
                                  Edit ({notif.pending_count})
                                </span>
                              </button>
                            </div>
                          </div>

                          <div
                            className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 overscroll-contain"
                            data-lenis-prevent
                          >
                            {notifTab === 'reoccurrence' ? (
                              (notif.reoccurrence_items || []).length === 0 ? (
                                <p className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                                  Tidak ada Re-Occurrence &ge; 2&times; pada hari kerja aktif ({notif.reoccurrence_working_date || 'hari ini'}).
                                </p>
                              ) : (
                                (notif.reoccurrence_items || []).map((item, idx) => (
                                  <button
                                    key={`${item.plant}-${item.part_number}-${item.ng_type_id}-${idx}`}
                                    type="button"
                                    onClick={() => {
                                      setIsNotifOpen(false);
                                      const qs = new URLSearchParams({
                                        plant: item.plant,
                                        part: item.part_number,
                                        date_from: item.working_date,
                                        date_to: item.working_date,
                                      });
                                      navigate(`/reoccurrence?${qs.toString()}`);
                                    }}
                                    className="w-full text-left px-4 py-3 hover:bg-rose-50/60 dark:hover:bg-rose-950/25 transition space-y-1 cursor-pointer"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-800 dark:text-teal-300 font-bold">
                                          {item.plant}
                                        </span>
                                        <span className="text-xs font-extrabold font-mono text-slate-900 dark:text-white truncate">
                                          {item.part_number}
                                        </span>
                                      </div>
                                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-600 text-white font-extrabold shrink-0">
                                        {item.occurrence_count}&times; hari ini
                                      </span>
                                    </div>
                                    <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                                      {item.ng_type_name} · {item.spesifik_part_ng}
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                                      <span className="truncate">{item.part_name}</span>
                                      <span className="shrink-0 font-semibold">
                                        {item.total_ng_qty} NG
                                      </span>
                                    </p>
                                  </button>
                                ))
                              )
                            ) : notifTab === 'replacements' ? (
                              (notif.replacement_items || []).length === 0 ? (
                                <p className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                                  Tidak ada permintaan part pengganti yang menunggu approval.
                                </p>
                              ) : (
                                (notif.replacement_items || []).map((item) => (
                                  <button
                                    key={item.line_id}
                                    type="button"
                                    onClick={() => {
                                      setIsNotifOpen(false);
                                      navigate(
                                        `/inspections?tab=replacements&plant=${encodeURIComponent(item.plant)}&batch_id=${item.batch_id}`
                                      );
                                    }}
                                    className="w-full text-left px-4 py-3 hover:bg-amber-50/70 dark:hover:bg-amber-950/25 transition space-y-1 cursor-pointer"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold">
                                          {item.plant}
                                        </span>
                                        <span className="text-xs font-extrabold font-mono text-slate-900 dark:text-white truncate">
                                          {item.part_number}
                                        </span>
                                      </div>
                                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-600 text-white font-extrabold shrink-0">
                                        Minta {item.replacement_qty} pcs
                                      </span>
                                    </div>
                                    <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                                      {item.inspector_name} · {item.working_area_name}
                                    </p>
                                    {item.items && item.items.length > 0 ? (
                                      <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 truncate">
                                        {item.items
                                          .map((ri) =>
                                            ri.target === 'subpart'
                                              ? `Ganti Spesifik (${ri.specific_ng_part || '-'}) ${ri.qty} pcs`
                                              : `Ganti Part Utama ${ri.qty} pcs`
                                          )
                                          .join(' · ')}
                                      </p>
                                    ) : item.specific_ng_part ? (
                                      <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 truncate">
                                        Spesifik Part NG: {item.specific_ng_part}
                                      </p>
                                    ) : null}
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                                      <span className="truncate font-mono">{item.receipt_code}</span>
                                      <span className="shrink-0">
                                        NG {item.total_ng} · Repair {item.total_instant_repair}
                                        {item.decision === 'irreparable' ? ' · Rusak parah' : ''}
                                      </span>
                                    </p>
                                  </button>
                                ))
                              )
                            ) : notif.items.length === 0 ? (
                              <p className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                                Tidak ada pengajuan edit tertunda.
                              </p>
                            ) : (
                              notif.items.map((item) => (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => {
                                    setIsNotifOpen(false);
                                    navigate(`/inspections?tab=approvals&plant=${item.plant}`);
                                  }}
                                  className="w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition space-y-1 cursor-pointer"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-slate-900 dark:text-white font-mono">
                                      {item.receipt_code}
                                    </span>
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-teal-300 font-semibold border border-slate-200 dark:border-slate-700">
                                      {item.plant}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                    <span className="font-semibold">{item.requester_name}</span> &middot;{' '}
                                    {item.working_area_name}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                                    {item.reason}
                                  </p>
                                </button>
                              ))
                            )}
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

            {/* Theme toggle visible directly on >= sm; on narrow phones it lives cleanly in Account dropdown */}
            <div className="hidden sm:block">
              <ThemeToggle />
            </div>

            {/* Account Dropdown OR Public Login */}
            {isAuthenticated && user ? (
              <DropdownMenu
                label={user.name}
                ariaLabel="Menu akun dan pengaturan"
                menuWidthClass="w-64"
                items={accountItems}
                buttonClassName="neu-pill inline-flex items-center gap-2 rounded-xl p-1 sm:px-2 sm:py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
                customTrigger={
                  <>
                    <span className="w-7 h-7 sm:w-6 sm:h-6 rounded-lg bg-teal-700 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                      {user.name ? user.name[0].toUpperCase() : 'U'}
                    </span>
                    <span className="hidden sm:block max-w-[130px] truncate font-semibold text-slate-900 dark:text-slate-100">
                      {user.name}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden sm:block" />
                  </>
                }
                header={
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {user.name}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {user.role_name}
                      {user.employee_id ? ` · ${user.employee_id}` : ''}
                    </p>
                  </div>
                }
              />
            ) : (
              <div className="flex items-center gap-1.5">
                <Link
                  to="/login"
                  className="neu-btn-primary px-3.5 py-2 rounded-xl text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <UserIcon className="w-3.5 h-3.5" />
                  <span>Masuk</span>
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Global Modals */}
      <StationModal />
      <MfaModal isOpen={isMfaModalOpen} onClose={() => setIsMfaModalOpen(false)} />
      <ChangePasswordModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
      />
      {isSuperAdmin && (
        <ServerUrlModal
          isOpen={isServerModalOpen}
          onClose={() => setIsServerModalOpen(false)}
          requireConfig={false}
          onSaved={() => {
            void detectStationByIp();
            void fetchStations();
          }}
        />
      )}
    </>
  );
};
