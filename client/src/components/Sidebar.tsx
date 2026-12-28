import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStation } from '../context/StationContext';
import { usePlant } from '../context/PlantContext';
import { hapticTap } from '../utils/haptics';
import {
  LayoutDashboard,
  QrCode,
  FileVideo,
  FileSpreadsheet,
  Monitor,
  Users,
  ChevronRight,
  KeyRound,
  Database,
  ClipboardEdit,
  History,
  BarChart3,
  ScrollText,
  Building2,
  MapPin,
  Printer,
  X,
  AlertTriangle,
  AlertOctagon,
  FileCheck2,
  GitBranch,
  PackageX,
  Radio,
  Code2,
  BookOpen,
  Server,
  Compass,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
} from 'lucide-react';

type SectionId = 'ops' | 'plant' | 'admin';

interface FlatNavItem {
  key: string;
  label: string;
  route: string;
  section: SectionId;
}

const OPS_KEYS = new Set([
  'dashboard',
  'scanner',
  'inspection.form',
  'inspection.history',
  'reoccurrence.monitor',
  'trouble.registration',
  'cars.module',
  'qgate_chain.module',
  'scrap.module',
  'inspection.dashboard',
]);
const PLANT_PARENT_KEYS = new Set([
  'videos',
  'scan_logs',
  'workstations',
  'master',
  'import.excel',
  'barcodes',
]);
const ADMIN_KEYS = new Set([
  'user.manage',
  'role.manage',
  'active.users',
  'api.studio',
  'app.server_config',
  'sop.guide',
  'audit.log',
]);

const ICON_BY_ROUTE: Record<string, typeof LayoutDashboard> = {
  '/dashboard': LayoutDashboard,
  '/scan': QrCode,
  '/videos': FileVideo,
  '/videos/kiic': FileVideo,
  '/videos/giic': FileVideo,
  '/logs': FileSpreadsheet,
  '/logs/kiic': FileSpreadsheet,
  '/logs/giic': FileSpreadsheet,
  '/computers': Monitor,
  '/computers/kiic': Monitor,
  '/computers/giic': Monitor,
  '/users': Users,
  '/roles': KeyRound,
  '/master': Database,
  '/master/kiic': Database,
  '/master/giic': Database,
  '/inspections/new': ClipboardEdit,
  '/inspections': History,
  '/reoccurrence': AlertOctagon,
  '/trouble-registration': AlertTriangle,
  '/cars': FileCheck2,
  '/qgate-chain': GitBranch,
  '/scrap': PackageX,
  '/inspection-dashboard': BarChart3,
  '/imports': FileSpreadsheet,
  '/imports/kiic': FileSpreadsheet,
  '/imports/giic': FileSpreadsheet,
  '/barcodes': Printer,
  '/barcodes/kiic': Printer,
  '/barcodes/giic': Printer,
  '/active-users': Radio,
  '/api-studio': Code2,
  '/server-config': Server,
  '/sop': BookOpen,
  '/audit': ScrollText,
};

const SECTION_META: Record<
  SectionId,
  { label: string; shortLabel: string; subtitle: string; icon: typeof Compass }
> = {
  ops: {
    label: 'Operasional',
    shortLabel: 'Ops',
    subtitle: 'Inspeksi harian, riwayat & analitik',
    icon: Compass,
  },
  plant: {
    label: 'Area Pabrik',
    shortLabel: 'Plant',
    subtitle: 'Data master, video SOP & barcode',
    icon: Building2,
  },
  admin: {
    label: 'Administrasi',
    shortLabel: 'Admin',
    subtitle: 'User, role, monitor & server APK',
    icon: ShieldCheck,
  },
};

interface SidebarProps {
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ mobileOpen = false, onCloseMobile }) => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const { activePlant, canSwitchPlants, isCustomerOperator, switchPlant } = usePlant();
  const canSelectStation = Boolean(user && !user.workstation_bound);
  const { computerCode, computerName, setIsModalOpen } = useStation();

  // Level 2 sub-panel always starts hidden and auto-hides whenever a page opens or cursor leaves
  const [panelExpanded, setPanelExpanded] = useState<boolean>(false);
  const [activeSection, setActiveSection] = useState<SectionId>('ops');
  const [transitionKey, setTransitionKey] = useState(0);
  const asideRef = useRef<HTMLElement>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const suppressHoverRef = useRef<boolean>(false);

  const clearHoverTimers = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useEffect(() => () => clearHoverTimers(), []);

  const togglePanelExpanded = () => {
    hapticTap();
    clearHoverTimers();
    setPanelExpanded((prev) => {
      const next = !prev;
      if (!next) suppressHoverRef.current = true;
      return next;
    });
  };

  // Auto-hide Level 2 sub-panel whenever route changes (mobile drawer is closed by AppShell)
  useEffect(() => {
    clearHoverTimers();
    setPanelExpanded(false);
  }, [location.pathname]);

  // Allow closing floating Level 2 sub-panel with Escape key or outside click
  useEffect(() => {
    if (!panelExpanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearHoverTimers();
        setPanelExpanded(false);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (asideRef.current && !asideRef.current.contains(e.target as Node)) {
        clearHoverTimers();
        setPanelExpanded(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [panelExpanded]);

  const handleRailMouseEnterSection = (sec: SectionId) => {
    if (suppressHoverRef.current) return;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (panelExpanded) {
      if (sec !== activeSection) {
        setActiveSection(sec);
        setTransitionKey((k) => k + 1);
      }
      return;
    }
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
    }
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      setActiveSection((prev) => {
        if (prev !== sec) setTransitionKey((k) => k + 1);
        return sec;
      });
      setPanelExpanded(true);
    }, 150);
  };

  const handleAsideMouseEnter = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const handleAsideMouseLeave = () => {
    suppressHoverRef.current = false;
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (!panelExpanded) return;
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setPanelExpanded(false);
    }, 240);
  };

  // Lock body scroll & support Escape while mobile drawer is open
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile?.();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [mobileOpen, onCloseMobile]);

  const assignedStationCode = user?.assigned_computer_code || computerCode;

  const sections = useMemo(() => {
    const raw = user?.menus || [];
    const targetSuffix = activePlant === 'GIIC' ? '.giic' : '.kiic';
    const ops: FlatNavItem[] = [];
    const plant: FlatNavItem[] = [];
    const admin: FlatNavItem[] = [];

    const topLevel = raw.filter((m) => !m.parent_key);
    for (const item of topLevel) {
      const children = raw.filter((c) => c.parent_key === item.key);

      if (PLANT_PARENT_KEYS.has(item.key)) {
        const matchingChild =
          children.find((c) => c.key.endsWith(targetSuffix)) || children[0];
        if (!isCustomerOperator) {
          const route = matchingChild
            ? matchingChild.route
            : `${item.route}/${activePlant.toLowerCase()}`;
          plant.push({
            key: matchingChild ? matchingChild.key : item.key,
            label: item.label,
            route,
            section: 'plant',
          });
        }
        continue;
      }

      if (children.length > 0) {
        for (const child of children) {
          const isAdmin = ADMIN_KEYS.has(item.key);
          (isAdmin ? admin : ops).push({
            key: child.key,
            label: child.label,
            route: child.route,
            section: isAdmin ? 'admin' : 'ops',
          });
        }
        continue;
      }

      const entry: FlatNavItem = {
        key: item.key,
        label: item.label,
        route: item.route,
        section: ADMIN_KEYS.has(item.key) ? 'admin' : OPS_KEYS.has(item.key) ? 'ops' : 'ops',
      };
      if (entry.section === 'admin') admin.push(entry);
      else ops.push(entry);
    }

    return { ops, plant, admin };
  }, [user?.menus, activePlant, isCustomerOperator]);

  const availableSections = useMemo<SectionId[]>(() => {
    const list: SectionId[] = [];
    if (sections.ops.length > 0) list.push('ops');
    if (sections.plant.length > 0) list.push('plant');
    if (sections.admin.length > 0) list.push('admin');
    return list;
  }, [sections]);

  // Automatically sync Level-1 active rail section when route or available sections change
  useEffect(() => {
    const path = location.pathname;
    const matchIn = (items: FlatNavItem[]) =>
      items.some((it) => it.route === path || (it.route !== '/' && path.startsWith(it.route + '/')));
    if (matchIn(sections.admin)) {
      setActiveSection('admin');
    } else if (matchIn(sections.plant)) {
      setActiveSection('plant');
    } else if (matchIn(sections.ops)) {
      setActiveSection('ops');
    } else if (availableSections.length > 0) {
      setActiveSection((prev) =>
        availableSections.includes(prev) ? prev : availableSections[0]
      );
    }
  }, [location.pathname, sections, availableSections]);

  const isGmDashboardOnly =
    sections.plant.length === 0 &&
    sections.admin.length === 0 &&
    sections.ops.length === 1 &&
    sections.ops[0]?.key === 'inspection.dashboard';

  // Lock background page scroll while mobile drawer is open on phones/PWA
  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileOpen]);

  const handleSelectSection = (sec: SectionId) => {
    hapticTap();
    clearHoverTimers();
    suppressHoverRef.current = false;
    if (sec === activeSection && panelExpanded) {
      setPanelExpanded(false);
      suppressHoverRef.current = true;
      return;
    }
    if (sec !== activeSection) {
      setActiveSection(sec);
      setTransitionKey((k) => k + 1);
    }
    setPanelExpanded(true);
  };

  const renderNavLink = (item: FlatNavItem, idx: number) => {
    const Icon = ICON_BY_ROUTE[item.route] || LayoutDashboard;
    return (
      <NavLink
        key={`${item.key}-${transitionKey}`}
        to={item.route}
        end
        onClick={() => {
          hapticTap();
          clearHoverTimers();
          suppressHoverRef.current = true;
          setPanelExpanded(false);
          onCloseMobile?.();
        }}
        style={{ animationDelay: `${Math.min(idx * 24, 180)}ms` }}
        className={({ isActive }) =>
          `animate-sidenav-item group relative flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-all duration-200 ${
            isActive
              ? 'bg-teal-500/15 dark:bg-teal-500/15 text-teal-700 dark:text-teal-200 font-semibold shadow-sm border border-teal-500/25'
              : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800/65 border border-transparent'
          }`
        }
      >
        {({ isActive }) => (
          <>
            {isActive && (
              <span
                aria-hidden="true"
                className="absolute left-0 top-2 bottom-2 w-[3.5px] rounded-r-full bg-teal-500 shadow-[0_0_8px_rgba(20,184,166,0.6)]"
              />
            )}
            <span
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                isActive
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'bg-slate-200/70 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 group-hover:text-teal-600 dark:group-hover:text-teal-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
            </span>
            <span className="flex-1 truncate">{item.label}</span>
          </>
        )}
      </NavLink>
    );
  };

  const activeItems = sections[activeSection] || [];
  const activeMeta = SECTION_META[activeSection];

  const renderPlantSwitcher = () => {
    if (isGmDashboardOnly) return null;
    if (canSwitchPlants) {
      return (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Building2 className="w-3 h-3 text-teal-600 dark:text-teal-400" />
              Area Pabrik
            </span>
            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
              {activePlant === 'KIIC' ? 'Karawang' : 'Cikarang'}
            </span>
          </div>
          <div
            role="group"
            aria-label="Pilih Area Pabrik KIIC atau GIIC"
            className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900/80 border border-slate-300/60 dark:border-slate-800"
          >
            {(['KIIC', 'GIIC'] as const).map((p) => {
              const selected = activePlant === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    hapticTap();
                    switchPlant(p);
                  }}
                  aria-pressed={selected}
                  className={`py-1.5 px-2.5 rounded-lg text-xs font-bold transition-all duration-200 flex items-center justify-center gap-1.5 ${
                    selected
                      ? 'neu-btn text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      p === 'KIIC'
                        ? selected
                          ? 'bg-teal-500'
                          : 'bg-slate-400 dark:bg-slate-600'
                        : selected
                          ? 'bg-indigo-500'
                          : 'bg-slate-400 dark:bg-slate-600'
                    }`}
                  />
                  <span>{p}</span>
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    return (
      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-100/80 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
          Penempatan
        </span>
        <span
          className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${
            isCustomerOperator
              ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
              : activePlant === 'GIIC'
                ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                : 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800'
          }`}
        >
          {isCustomerOperator ? 'Customer' : activePlant}
        </span>
      </div>
    );
  };

  const renderWorkstationFooter = () => (
    <div className="p-3 border-t border-slate-200/70 dark:border-slate-800/80 pb-safe shrink-0">
      <button
        type="button"
        onClick={() => {
          if (canSelectStation) {
            hapticTap();
            onCloseMobile?.();
            setIsModalOpen(true);
          }
        }}
        disabled={!canSelectStation}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left transition ${
          canSelectStation
            ? 'neu-pill cursor-pointer'
            : 'bg-slate-100/70 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800 cursor-default'
        }`}
        title={
          canSelectStation
            ? 'Klik untuk ganti workstation aktif'
            : `Line terkunci: ${assignedStationCode}`
        }
      >
        <div className="min-w-0">
          <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 block leading-tight">
            {canSelectStation ? 'Workstation Aktif' : 'Line Terkunci'}
          </span>
          <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 truncate block mt-0.5 leading-tight">
            {canSelectStation ? computerCode : assignedStationCode}
          </span>
        </div>
        {canSelectStation ? (
          <ChevronRight className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
        ) : (
          <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0 truncate max-w-[85px]">
            {computerName}
          </span>
        )}
      </button>
    </div>
  );

  return (
    <>
      {/* DESKTOP: Hybrid Hover-Intent + Click Auto-Hide Two-Level Glass Sidenav */}
      <aside
        ref={asideRef}
        onMouseEnter={handleAsideMouseEnter}
        onMouseLeave={handleAsideMouseLeave}
        aria-label="Navigasi dua tingkat"
        className="app-sidenav hidden md:flex shrink-0 relative w-[68px] md:sticky md:top-14 md:h-[calc(100vh-3.5rem)] z-40 select-none"
      >
        {/* LEVEL 1: Compact Frosted Glass Icon Rail (always slim 68px) */}
        <div className="w-[68px] glass-rail flex flex-col items-center justify-between py-3 px-2 shrink-0 relative z-20">
          <div className="flex flex-col items-center gap-2.5 w-full">
            {availableSections.map((secId) => {
              const meta = SECTION_META[secId];
              const Icon = meta.icon;
              const isActive = activeSection === secId;
              return (
                <div key={secId} className="relative group w-full flex justify-center">
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-2 bottom-2 w-[3.5px] rounded-r-full bg-teal-500 shadow-[0_0_10px_rgba(20,184,166,0.75)] transition-all duration-300"
                    />
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => handleRailMouseEnterSection(secId)}
                    onClick={() => handleSelectSection(secId)}
                    aria-label={meta.label}
                    aria-expanded={isActive && panelExpanded}
                    aria-current={isActive ? 'true' : undefined}
                    title={meta.label}
                    className={`w-11 h-11 rounded-2xl flex flex-col items-center justify-center gap-0.5 ${
                      isActive && panelExpanded
                        ? 'neu-rail-btn-active'
                        : isActive
                          ? 'neu-pill text-teal-700 dark:text-teal-300 ring-1 ring-teal-500/40'
                          : 'neu-rail-btn text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-[18px] h-[18px]" />
                    <span className="text-[9px] font-bold tracking-tight leading-none">
                      {meta.shortLabel}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>

          {/* Bottom of Level 1 Rail: Compact Plant Badge + Flyout Toggle */}
          <div className="flex flex-col items-center gap-2.5 w-full">
            {canSwitchPlants && !isGmDashboardOnly && (
              <button
                type="button"
                onClick={() => {
                  hapticTap();
                  switchPlant(activePlant === 'KIIC' ? 'GIIC' : 'KIIC');
                }}
                title={`Ganti cepat Plant (Aktif: ${activePlant})`}
                className="w-11 py-1.5 rounded-xl neu-pill text-[10px] font-extrabold tracking-wide text-teal-700 dark:text-teal-300"
              >
                {activePlant}
              </button>
            )}
            <button
              type="button"
              onClick={togglePanelExpanded}
              title={panelExpanded ? 'Sembunyikan panel menu' : 'Buka panel menu'}
              aria-label={panelExpanded ? 'Sembunyikan panel menu' : 'Buka panel menu'}
              aria-expanded={panelExpanded}
              className="w-10 h-10 rounded-xl neu-pill flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-teal-600 dark:hover:text-teal-300"
            >
              {panelExpanded ? (
                <PanelLeftClose className="w-4 h-4" />
              ) : (
                <PanelLeftOpen className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* LEVEL 2: Floating Frosted Glass Flyout Sub-Panel (auto-hides on page open / backdrop click) */}
        <div
          aria-hidden={!panelExpanded}
          className={`absolute left-[68px] top-0 bottom-0 z-10 glass-subpanel rounded-r-2xl flex flex-col overflow-hidden transition-[transform,opacity] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] w-[244px] ${
            panelExpanded
              ? 'translate-x-0 opacity-100 pointer-events-auto shadow-2xl'
              : '-translate-x-4 opacity-0 pointer-events-none'
          }`}
        >
          <div className="w-[244px] flex flex-col h-full">
            {/* Level 2 Header */}
            <div className="px-4 pt-3.5 pb-3 border-b border-slate-200/70 dark:border-slate-800/80 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white truncate">
                      {activeSection === 'plant' ? `Area ${activePlant}` : activeMeta.label}
                    </h2>
                    {activeSection === 'plant' && (
                      <span
                        className={`text-[9px] font-bold px-1.5 py-0.5 rounded uppercase ${
                          activePlant === 'GIIC'
                            ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                            : 'bg-teal-100 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300'
                        }`}
                      >
                        {activePlant === 'GIIC' ? 'Cikarang' : 'Karawang'}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {activeMeta.subtitle}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    hapticTap();
                    clearHoverTimers();
                    suppressHoverRef.current = true;
                    setPanelExpanded(false);
                  }}
                  aria-label="Tutup panel menu"
                  className="p-1.5 rounded-lg neu-pill text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {renderPlantSwitcher()}
            </div>

            {/* Level 2 Nav Items with Staggered Entrance */}
            <nav className="flex-1 overflow-y-auto p-2.5 space-y-1">
              {activeItems.map((item, idx) => renderNavLink(item, idx))}
            </nav>

            {!isGmDashboardOnly && renderWorkstationFooter()}
          </div>
        </div>
      </aside>

      {/* MOBILE & ANDROID APK: Frosted Glass Two-Level Slide-Over Drawer */}
      {mobileOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Menu Navigasi"
        >
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm transition-opacity"
            onClick={() => onCloseMobile?.()}
          />
          <aside className="app-sidenav relative z-10 w-[300px] max-w-[88vw] h-[100dvh] glass-subpanel shadow-2xl pt-safe flex flex-col animate-panel-enter">
            <div className="flex items-center justify-between px-4 h-14 border-b border-slate-200/70 dark:border-slate-800/80 shrink-0">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg neu-btn-primary text-white flex items-center justify-center">
                  <QrCode className="w-4 h-4" />
                </span>
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  Menu Navigasi
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  hapticTap();
                  onCloseMobile?.();
                }}
                aria-label="Tutup menu"
                className="p-2 rounded-xl neu-pill text-slate-600 dark:text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Mobile Level-1 Segmented Neumorphic Category Bar */}
            {!isGmDashboardOnly && availableSections.length > 1 && (
              <div className="px-3 pt-3 pb-2 shrink-0">
                <div
                  className={`grid gap-1.5 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900/80 border border-slate-300/60 dark:border-slate-800 ${
                    availableSections.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
                  }`}
                >
                  {availableSections.map((secId) => {
                    const meta = SECTION_META[secId];
                    const Icon = meta.icon;
                    const active = activeSection === secId;
                    return (
                      <button
                        key={secId}
                        type="button"
                        onClick={() => handleSelectSection(secId)}
                        className={`py-2 px-1.5 rounded-lg text-[11px] font-bold flex flex-col items-center gap-1 transition ${
                          active
                            ? 'neu-btn-primary text-white'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="px-3 py-2 shrink-0">{renderPlantSwitcher()}</div>

            <nav
              className="flex-1 overflow-y-auto overscroll-contain px-3 py-2 space-y-1"
              data-lenis-prevent
            >
              {activeItems.map((item, idx) => renderNavLink(item, idx))}
            </nav>

            {!isGmDashboardOnly && renderWorkstationFooter()}
            <div className="px-3 pb-[max(0.85rem,env(safe-area-inset-bottom,0px))] pt-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  hapticTap();
                  onCloseMobile?.();
                  logout();
                }}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 px-3 py-2.5 text-xs font-bold text-rose-700 dark:text-rose-300 transition"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Keluar</span>
              </button>
            </div>
          </aside>
        </div>
      )}
    </>
  );
};
