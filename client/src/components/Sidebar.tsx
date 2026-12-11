import React, { useEffect, useMemo, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStation } from '../context/StationContext';
import { usePlant } from '../context/PlantContext';
import {
  LayoutDashboard,
  QrCode,
  FileVideo,
  FileSpreadsheet,
  Monitor,
  Users,
  ChevronRight,
  ChevronDown,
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
} from 'lucide-react';

interface FlatNavItem {
  key: string;
  label: string;
  route: string;
  section: 'ops' | 'plant' | 'admin';
}

const OPS_KEYS = new Set([
  'dashboard',
  'scanner',
  'inspection.form',
  'inspection.history',
  'inspection.dashboard',
]);
const PLANT_PARENT_KEYS = new Set(['videos', 'scan_logs', 'workstations', 'master', 'import.excel', 'barcodes']);
const ADMIN_KEYS = new Set(['user.manage', 'role.manage', 'audit.log']);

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
  '/inspection-dashboard': BarChart3,
  '/imports': FileSpreadsheet,
  '/imports/kiic': FileSpreadsheet,
  '/imports/giic': FileSpreadsheet,
  '/barcodes': Printer,
  '/barcodes/kiic': Printer,
  '/barcodes/giic': Printer,
  '/audit': ScrollText,
};

interface SidebarProps {
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ mobileOpen = false, onCloseMobile }) => {
  const { user } = useAuth();
  const { activePlant, canSwitchPlants, isCustomerOperator, switchPlant } = usePlant();
  const canSelectStation = Boolean(user && !user.workstation_bound);
  const { computerCode, computerName, setIsModalOpen } = useStation();

  // Collapsible sections so sidebar stays tidy
  const [collapsed, setCollapsed] = useState<Record<'ops' | 'plant' | 'admin', boolean>>({
    ops: false,
    plant: false,
    admin: false,
  });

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

  const toggleSection = (key: 'ops' | 'plant' | 'admin') => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderItem = (item: FlatNavItem) => {
    const Icon = ICON_BY_ROUTE[item.route] || LayoutDashboard;
    return (
      <NavLink
        key={item.key}
        to={item.route}
        end
        onClick={() => onCloseMobile?.()}
        className={({ isActive }) =>
          `group relative flex items-center gap-2.5 px-3 py-2.5 md:py-2 rounded-lg text-[13px] font-medium transition-colors ${
            isActive
              ? 'bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 font-semibold'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/60'
          }`
        }
      >
        {({ isActive }) => (
          <>
            {isActive && (
              <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-teal-600 dark:bg-teal-400" />
            )}
            <Icon
              className={`w-4 h-4 shrink-0 transition-colors ${
                isActive
                  ? 'text-teal-600 dark:text-teal-400'
                  : 'text-slate-400 dark:text-slate-500 group-hover:text-slate-700 dark:group-hover:text-slate-300'
              }`}
            />
            <span className="flex-1 truncate">{item.label}</span>
          </>
        )}
      </NavLink>
    );
  };

  const renderSidebarContent = (isDrawer: boolean) => (
    <div className="flex flex-col h-full bg-white dark:bg-[#0d1321]">
      {/* Mobile Drawer Header */}
      {isDrawer && (
        <div className="flex items-center justify-between px-4 h-14 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <span className="text-sm font-bold text-slate-900 dark:text-white">Menu Navigasi</span>
          <button
            type="button"
            onClick={() => onCloseMobile?.()}
            aria-label="Tutup menu"
            className="p-2 -mr-1 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* Workspace Plant Switcher OR Locked Placement Badge */}
      <div className="p-3 border-b border-slate-200 dark:border-slate-800/80 shrink-0">
        {canSwitchPlants ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Building2 className="w-3 h-3" />
                Area Pabrik
              </span>
              <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500">
                {activePlant === 'KIIC' ? 'Karawang' : 'Cikarang'}
              </span>
            </div>
            <div
              role="group"
              aria-label="Pilih Area Pabrik KIIC atau GIIC"
              className="grid grid-cols-2 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800"
            >
              {(['KIIC', 'GIIC'] as const).map((p) => {
                const selected = activePlant === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => switchPlant(p)}
                    aria-pressed={selected}
                    className={`py-1.5 px-2.5 rounded-md text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                      selected
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        p === 'KIIC'
                          ? selected
                            ? 'bg-teal-500'
                            : 'bg-slate-300 dark:bg-slate-600'
                          : selected
                            ? 'bg-indigo-500'
                            : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                    />
                    <span>{p}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              Penempatan
            </span>
            <span
              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                isCustomerOperator
                  ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                  : activePlant === 'GIIC'
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                    : 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800'
              }`}
            >
              {isCustomerOperator ? 'Customer' : activePlant}
            </span>
          </div>
        )}
      </div>

      {/* Collapsible Clean Grouped Navigation */}
      <nav className="flex-1 overflow-y-auto p-2.5 space-y-3">
        {sections.ops.length > 0 && (
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => toggleSection('ops')}
              className="w-full flex items-center justify-between px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition"
            >
              <span>Operasional</span>
              <ChevronDown
                className={`w-3 h-3 transition-transform ${collapsed.ops ? '-rotate-90' : ''}`}
              />
            </button>
            {!collapsed.ops && <div className="space-y-0.5">{sections.ops.map(renderItem)}</div>}
          </div>
        )}

        {sections.plant.length > 0 && (
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => toggleSection('plant')}
              className="w-full flex items-center justify-between px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition"
            >
              <span className="flex items-center gap-1.5">
                <span>Area {activePlant}</span>
                <span
                  className={`text-[9px] font-bold px-1.5 py-0.5 rounded uppercase ${
                    activePlant === 'GIIC'
                      ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                      : 'bg-teal-100 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300'
                  }`}
                >
                  {activePlant === 'GIIC' ? 'Cikarang' : 'Karawang'}
                </span>
              </span>
              <ChevronDown
                className={`w-3 h-3 transition-transform ${collapsed.plant ? '-rotate-90' : ''}`}
              />
            </button>
            {!collapsed.plant && <div className="space-y-0.5">{sections.plant.map(renderItem)}</div>}
          </div>
        )}

        {sections.admin.length > 0 && (
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => toggleSection('admin')}
              className="w-full flex items-center justify-between px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition"
            >
              <span>Administrasi</span>
              <ChevronDown
                className={`w-3 h-3 transition-transform ${collapsed.admin ? '-rotate-90' : ''}`}
              />
            </button>
            {!collapsed.admin && <div className="space-y-0.5">{sections.admin.map(renderItem)}</div>}
          </div>
        )}
      </nav>

      {/* Bottom Compact Station Pill */}
      <div className="p-3 pb-3.5 border-t border-slate-200 dark:border-slate-800/80 pb-safe shrink-0">
        <button
          type="button"
          onClick={() => {
            if (canSelectStation) {
              onCloseMobile?.();
              setIsModalOpen(true);
            }
          }}
          disabled={!canSelectStation}
          className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border text-left transition ${
            canSelectStation
              ? 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 cursor-pointer'
              : 'bg-slate-50/70 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 cursor-default'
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
            <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-100 truncate block mt-0.5 leading-tight">
              {canSelectStation ? computerCode : assignedStationCode}
            </span>
          </div>
          {canSelectStation ? (
            <ChevronRight className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
          ) : (
            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0 truncate max-w-[85px]">
              {computerName}
            </span>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden md:flex md:flex-col w-60 border-r border-slate-200 dark:border-slate-800/90 shrink-0 md:sticky md:top-14 md:h-[calc(100vh-3.5rem)]">
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile & Android APK Slide-Over Drawer */}
      {mobileOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Menu Navigasi"
        >
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px] transition-opacity"
            onClick={() => onCloseMobile?.()}
          />
          <aside className="relative z-10 w-[280px] max-w-[85vw] h-full shadow-2xl border-r border-slate-200 dark:border-slate-800 pt-safe">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}
    </>
  );
};
