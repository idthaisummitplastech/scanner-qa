import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStation } from '../context/StationContext';
import { usePlant } from '../context/PlantContext';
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

interface NotificationFeed {
  enabled: boolean;
  pending_count: number;
  items: EditNotificationItem[];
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
  const [notif, setNotif] = useState<NotificationFeed>({
    enabled: false,
    pending_count: 0,
    items: [],
  });
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const loadNotifRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    if (!isAuthenticated || !user) {
      setNotif({ enabled: false, pending_count: 0, items: [] });
      setIsNotifOpen(false);
      loadNotifRef.current = null;
      return;
    }
    let alive = true;
    const loadNotif = async () => {
      try {
        const res = await apiRequest<NotificationFeed>('/inspections/notifications');
        if (alive && res) {
          setNotif({
            enabled: Boolean(res.enabled),
            pending_count: res.pending_count || 0,
            items: res.items || [],
          });
        }
      } catch {
        /* ignore transient poll error */
      }
    };
    loadNotifRef.current = loadNotif;
    void loadNotif();
    const timer = window.setInterval(() => void loadNotif(), 15000);
    const onFocus = () => void loadNotif();
    const onVisibility = () => {
      if (!document.hidden) void loadNotif();
    };
    const onUpdated = () => void loadNotif();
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
    const onOpenServerModal = () => setIsServerModalOpen(true);
    window.addEventListener('qgate:open-server-url-modal', onOpenServerModal);
    return () => window.removeEventListener('qgate:open-server-url-modal', onOpenServerModal);
  }, []);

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
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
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
      ...(menuKeys.has('sop.guide')
        ? [
            {
              id: 'sop',
              label: 'Panduan & Unduh SOP',
              description: 'SOP resmi Web & APK (PDF)',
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
      ...(menuKeys.has('app.server_config')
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
      nativeAndroid
        ? {
            id: 'server',
            label: 'Atur URL Server',
            description: getServerOrigin() || 'Wi-Fi / Cloudflare',
            icon: <Server className="w-4 h-4 text-slate-400" />,
            onClick: () => setIsServerModalOpen(true),
          }
        : {
            id: 'download',
            label: 'Unduh Aplikasi Android',
            description: 'APK Honeywell EDA52 / PWA',
            icon: <Smartphone className="w-4 h-4 text-slate-400" />,
            onClick: () => navigate('/download-app'),
          },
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
    isDark,
    toggleTheme,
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

            {/* Notification Bell (Supervisors / Admins) */}
            {isAuthenticated && notif.enabled && (
              <div className="relative" ref={notifContainerRef}>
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
                  aria-label={`Notifikasi edit operator (${notif.pending_count} tertunda)`}
                  title="Notifikasi Perubahan Data Operator"
                  className={`relative w-9 h-9 rounded-xl border flex items-center justify-center active:scale-95 transition ${
                    notif.pending_count > 0
                      ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/40'
                      : 'neu-pill text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Bell className="w-4 h-4" />
                  {notif.pending_count > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center shadow-sm">
                      {notif.pending_count > 99 ? '99+' : notif.pending_count}
                    </span>
                  )}
                </button>
                {isNotifOpen && (
                  <div className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-1.5 sm:w-96 max-w-[calc(100vw-1.5rem)] rounded-2xl glass-modal shadow-2xl z-50 overflow-hidden text-left animate-panel-enter">
                    <div className="px-4 py-3 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-slate-900 dark:text-white">
                          Pengajuan Edit Operator
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {notif.pending_count} menunggu persetujuan
                        </p>
                      </div>
                      <Link
                        to="/inspections?tab=approvals"
                        onClick={() => setIsNotifOpen(false)}
                        className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline shrink-0"
                      >
                        Lihat Semua
                      </Link>
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                      {notif.items.length === 0 ? (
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
                            className="w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition space-y-1"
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
                {nativeAndroid && (
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap();
                      setIsServerModalOpen(true);
                    }}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 active:scale-90 transition"
                    title="Atur URL Server"
                  >
                    <Server className="w-4 h-4" />
                  </button>
                )}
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
      <ServerUrlModal
        isOpen={isServerModalOpen}
        onClose={() => setIsServerModalOpen(false)}
        requireConfig={nativeAndroid && !getServerOrigin()}
        onSaved={() => {
          void detectStationByIp();
          void fetchStations();
        }}
      />
    </>
  );
};
