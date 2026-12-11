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
  Menu,
  ChevronDown,
} from 'lucide-react';
import { StationModal } from './StationModal';
import { MfaModal } from './MfaModal';
import { ChangePasswordModal } from './ChangePasswordModal';
import { ServerUrlModal } from './ServerUrlModal';
import { ThemeToggle } from './ThemeToggle';
import { NetworkStatusWidget } from './NetworkStatusWidget';
import { DropdownMenu, DropdownItem } from './DropdownMenu';
import { apiRequest, getServerOrigin, isNativeAndroid } from '../utils/api';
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
  const [isServerModalOpen, setIsServerModalOpen] = useState(
    () => nativeAndroid && !getServerOrigin()
  );
  const [notif, setNotif] = useState<NotificationFeed>({
    enabled: false,
    pending_count: 0,
    items: [],
  });
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!isAuthenticated || !user) {
      setNotif({ enabled: false, pending_count: 0, items: [] });
      setIsNotifOpen(false);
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
    void loadNotif();
    const timer = window.setInterval(() => void loadNotif(), 45000);
    const onFocus = () => void loadNotif();
    window.addEventListener('focus', onFocus);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [isAuthenticated, user?.id]);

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

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const accountItems = useMemo<DropdownItem[]>(() => {
    if (!user) return [];
    const items: DropdownItem[] = [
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
      {
        id: 'profile',
        label: 'Profil Akun',
        description: user.employee_id ? `NIK: ${user.employee_id}` : `@${user.username}`,
        icon: <UserIcon className="w-4 h-4 text-slate-400" />,
        onClick: () => navigate('/profile'),
      },
      {
        id: 'scanner',
        label: 'Mode Scanner Publik',
        icon: <QrCode className="w-4 h-4 text-slate-400" />,
        onClick: () => navigate('/scan'),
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
        dividerBefore: true,
      },
      {
        id: 'password',
        label: 'Ubah Password',
        icon: <KeyRound className="w-4 h-4 text-slate-400" />,
        onClick: () => setIsPasswordModalOpen(true),
      },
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
  ]);

  return (
    <>
      <header className="sticky top-0 z-40 w-full bg-white/95 dark:bg-[#0d1321]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 pt-safe">
        <div className="w-full px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
          {/* Left: Mobile drawer trigger + Brand */}
          <div className="flex items-center gap-2 min-w-0">
            {isAuthenticated && showMenuButton && onOpenMobileMenu && (
              <button
                type="button"
                onClick={() => {
                  hapticTap();
                  onOpenMobileMenu();
                }}
                aria-label="Buka menu navigasi"
                className="md:hidden p-2 -ml-1 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-90 transition shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>
            )}

            <Link
              to={isAuthenticated ? user?.landing_route || '/profile' : '/scan'}
              className="flex items-center gap-2.5 min-w-0 group"
            >
              <div className="w-8 h-8 rounded-lg bg-teal-600 flex items-center justify-center text-white shrink-0">
                <QrCode className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm sm:text-[15px] tracking-tight text-slate-900 dark:text-white truncate">
                    System-QGate
                  </span>
                  {isAuthenticated && user && (
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border uppercase tracking-wider shrink-0 ${
                        isCustomerOperator
                          ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30'
                          : activePlant === 'GIIC'
                            ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/30'
                            : 'bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-500/30'
                      }`}
                    >
                      {isCustomerOperator ? 'Customer' : activePlant}
                    </span>
                  )}
                </div>
              </div>
            </Link>
          </div>

          {/* Right: Compact, zero-duplication controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Mobile-only quick plant switcher for managers (desktop already has it in Sidebar) */}
            {isAuthenticated && canSwitchPlants && (
              <div
                className="md:hidden inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-semibold"
                role="group"
                aria-label="Pilih area pabrik"
              >
                {(['KIIC', 'GIIC'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      hapticTap();
                      switchPlant(p);
                    }}
                    className={`px-2 py-1 rounded-md active:scale-95 transition ${
                      activePlant === p
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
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
                    setIsNotifOpen((prev) => !prev);
                  }}
                  aria-expanded={isNotifOpen}
                  aria-label={`Notifikasi edit operator (${notif.pending_count} tertunda)`}
                  title="Notifikasi Perubahan Data Operator"
                  className={`relative p-2 rounded-lg border active:scale-95 transition ${
                    notif.pending_count > 0
                      ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/40'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Bell className="w-4 h-4" />
                  {notif.pending_count > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                      {notif.pending_count > 99 ? '99+' : notif.pending_count}
                    </span>
                  )}
                </button>
                {isNotifOpen && (
                  <div className="absolute right-0 mt-1.5 w-80 sm:w-96 max-w-[calc(100vw-1.5rem)] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-xl z-50 overflow-hidden text-left">
                    <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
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

            <ThemeToggle />

            {/* Account Dropdown OR Public Login */}
            {isAuthenticated && user ? (
              <DropdownMenu
                label={user.name}
                ariaLabel="Menu akun dan pengaturan"
                menuWidthClass="w-64"
                items={accountItems}
                buttonClassName="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-2 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 transition"
                customTrigger={
                  <>
                    <span className="w-6 h-6 rounded-md bg-teal-600 text-white text-[11px] font-semibold flex items-center justify-center shrink-0">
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
                  className="px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center gap-1.5 transition"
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
