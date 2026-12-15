import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Search,
  ClipboardEdit,
  History,
  BarChart3,
  LayoutDashboard,
  Database,
  Printer,
  FileSpreadsheet,
  AlertTriangle,
  QrCode,
  BookOpen,
  Sun,
  Moon,
  ArrowLeftRight,
  Server,
  CornerDownLeft,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePlant } from '../context/PlantContext';
import { useTheme } from '../context/ThemeContext';
import { isNativeAndroid } from '../utils/api';
import { hapticTap } from '../utils/haptics';

interface CommandAction {
  id: string;
  label: string;
  hint: string;
  category: string;
  icon: typeof Search;
  keywords: string;
  run: () => void;
}

export const openCommandPalette = () => {
  window.dispatchEvent(new CustomEvent('qgate:open-command-palette'));
};

export const CommandPalette: React.FC = () => {
  const { user, isAuthenticated } = useAuth();
  const { activePlant, canSwitchPlants, switchPlant } = usePlant();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const prefersReduced = useReducedMotion();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        hapticTap();
        setOpen((prev) => !prev);
      } else if (e.key === 'Escape' && open) {
        e.preventDefault();
        setOpen(false);
      }
    };
    const onCustomOpen = () => {
      hapticTap();
      setOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('qgate:open-command-palette', onCustomOpen);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('qgate:open-command-palette', onCustomOpen);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      const t = window.setTimeout(() => inputRef.current?.focus(), 40);
      return () => window.clearTimeout(t);
    }
  }, [open]);

  const actions = useMemo<CommandAction[]>(() => {
    const menuKeys = new Set((user?.menus || []).map((m) => m.key));
    const list: CommandAction[] = [];

    const addNav = (
      id: string,
      label: string,
      hint: string,
      to: string,
      icon: typeof Search,
      keywords: string,
      requiredMenu?: string
    ) => {
      if (requiredMenu && (!isAuthenticated || !menuKeys.has(requiredMenu))) return;
      list.push({
        id,
        label,
        hint,
        category: 'Navigasi Cepat',
        icon,
        keywords,
        run: () => navigate(to),
      });
    };

    addNav(
      'nav-input',
      'Input Inspeksi Baru',
      'Form pemeriksaan quality dengan scanner Location & Part',
      '/inspections/new',
      ClipboardEdit,
      'input inspeksi form location qgate scan part ng',
      'inspection.form'
    );
    addNav(
      'nav-history',
      'Riwayat Input Inspeksi',
      'Lihat batch, approval edit, ekspor Excel/CSV/PDF',
      '/inspections',
      History,
      'riwayat history batch approval edit export',
      'inspection.history'
    );
    addNav(
      'nav-insp-dash',
      'Dashboard Inspeksi & Repeat NG',
      'Analitik NG Rate, Top Defect & Deteksi NG Berulang',
      '/inspection-dashboard',
      BarChart3,
      'dashboard inspeksi analitik repeat ng grafik pareto',
      'inspection.dashboard'
    );
    addNav(
      'nav-trouble',
      'Trouble Registration',
      'Pantau tiket masalah kualitas & countermeasure',
      '/trouble-registration',
      AlertTriangle,
      'trouble issue problem tiket ng',
      'trouble.registration'
    );
    addNav(
      'nav-home',
      'Dashboard Utama (SOP & Scan)',
      'Ringkasan workstation & folder video KIIC / GIIC',
      '/dashboard',
      LayoutDashboard,
      'beranda home dashboard sop video',
      'dashboard'
    );
    addNav(
      'nav-master',
      `Data Master (${activePlant})`,
      'Kelola Part, Spesifik Part NG, Jenis NG, Location, Area Kerja',
      `/master/${activePlant.toLowerCase()}`,
      Database,
      'master part location qgate subpart jenis ng area kerja',
      `master.${activePlant.toLowerCase()}`
    );
    addNav(
      'nav-barcode',
      'Cetak Barcode & QR Code A4',
      'Generate stiker barcode Part, Location & Area siap cetak',
      `/barcodes/${activePlant.toLowerCase()}`,
      Printer,
      'barcode qr print cetak pdf label location',
      `master.${activePlant.toLowerCase()}`
    );
    addNav(
      'nav-import',
      `Impor Excel Historis (${activePlant})`,
      'Unggah rekap inspeksi atau master part via Excel',
      `/imports/${activePlant.toLowerCase()}`,
      FileSpreadsheet,
      'import excel template upload',
      'import.excel'
    );
    addNav(
      'nav-server',
      'Konfigurasi Server & APK',
      'Kelola URL server internet/LAN dan QR konfigurasi APK',
      '/server-config',
      Server,
      'server url cloudflare apk config',
      'app.server_config'
    );
    addNav(
      'nav-sop',
      'Panduan Pengguna & SOP',
      'Baca dan unduh PDF panduan resmi System-QGate',
      '/sop',
      BookOpen,
      'sop panduan pdf manual guide',
      'sop.guide'
    );

    list.push({
      id: 'nav-scanner',
      label: 'Mode Scanner Video SOP',
      hint: 'Pindai part untuk memutar video instruksi kerja',
      category: 'Navigasi Cepat',
      icon: QrCode,
      keywords: 'scanner sop video kamera',
      run: () => navigate('/scan'),
    });

    list.push({
      id: 'act-theme',
      label: theme === 'dark' ? 'Ganti ke Mode Terang (Light)' : 'Ganti ke Mode Gelap (Dark)',
      hint: 'Sesuaikan kontras tampilan antarmuka',
      category: 'Tindakan Sistem',
      icon: theme === 'dark' ? Sun : Moon,
      keywords: 'tema theme dark light mode terang gelap',
      run: () => toggleTheme(),
    });

    if (isAuthenticated && canSwitchPlants) {
      const target = activePlant === 'KIIC' ? 'GIIC' : 'KIIC';
      list.push({
        id: 'act-plant',
        label: `Pindah Area Aktif ke ${target}`,
        hint: `Saat ini aktif di ${activePlant}`,
        category: 'Tindakan Sistem',
        icon: ArrowLeftRight,
        keywords: 'plant kiic giic pindah karawang cikarang',
        run: () => switchPlant(target),
      });
    }

    const isSuperAdmin = Boolean(
      isAuthenticated &&
        user?.role_name?.trim().toLowerCase() === 'super admin'
    );
    if (isNativeAndroid() && isSuperAdmin) {
      list.push({
        id: 'act-server-modal',
        label: 'Atur Alamat Server Aplikasi',
        hint: 'Buka pengaturan koneksi server lokal/internet APK',
        category: 'Tindakan Sistem',
        icon: Server,
        keywords: 'server url koneksi ip apk',
        run: () => window.dispatchEvent(new CustomEvent('qgate:open-server-url-modal')),
      });
    }

    return list;
  }, [user?.menus, user?.role_name, isAuthenticated, activePlant, canSwitchPlants, switchPlant, navigate, theme, toggleTheme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q) ||
        item.keywords.includes(q)
    );
  }, [actions, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      hapticTap();
      setOpen(false);
      filtered[activeIndex].run();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Command Palette Navigasi Cepat"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReduced ? 0.01 : 0.16 }}
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-[90] bg-slate-950/60 backdrop-blur-sm flex items-start justify-center pt-16 sm:pt-24 px-3.5"
        >
          <motion.div
            data-lenis-prevent
            initial={prefersReduced ? { opacity: 1 } : { opacity: 0, scale: 0.96, y: -12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -8 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl glass-modal overflow-hidden shadow-2xl border border-slate-200/80 dark:border-slate-700/80"
          >
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800">
              <Search className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder="Cari menu, fitur, atau perintah cepat..."
                className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Tutup Command Palette"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto p-2 space-y-1">
              {filtered.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Tidak ada perintah yang cocok untuk "{query}".
                </p>
              ) : (
                filtered.map((item, idx) => {
                  const Icon = item.icon;
                  const active = idx === activeIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        hapticTap();
                        setOpen(false);
                        item.run();
                      }}
                      className="relative w-full text-left px-3 py-2.5 rounded-xl flex items-center gap-3 cursor-pointer"
                    >
                      {active && (
                        <motion.span
                          layoutId="cmd-active-pill"
                          transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                          className="absolute inset-0 rounded-xl bg-teal-500/12 dark:bg-teal-500/20 border border-teal-500/35"
                        />
                      )}
                      <span className="relative z-10 w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800/90 flex items-center justify-center shrink-0 text-teal-600 dark:text-teal-300">
                        <Icon className="w-4 h-4" />
                      </span>
                      <div className="relative z-10 min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {item.label}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {item.hint}
                        </p>
                      </div>
                      {active && (
                        <CornerDownLeft className="relative z-10 w-3.5 h-3.5 text-teal-600 dark:text-teal-300 shrink-0" />
                      )}
                    </button>
                  );
                })
              )}
            </div>

            <div className="px-4 py-2 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
              <span>Gunakan Panah Atas/Bawah + Enter untuk buka cepat</span>
              <span className="font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">Esc</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
