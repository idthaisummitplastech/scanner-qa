import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Shield, Plus, Copy, Edit, Trash2, RefreshCw, ChevronLeft, ChevronRight, Check } from 'lucide-react';
import { apiRequest } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { TableRowsSkeleton } from '../components/Skeleton';

interface Role {
    id: number;
    name: string;
    description: string;
    is_active: boolean;
    is_system: boolean;
    user_count: number;
    workstation_bound: boolean;
    requires_employee_id: boolean;
    permissions: string[];
    menus: string[];
    area_scopes: string[];
}

interface Menu {
    key: string;
    label: string;
    parent_key: string | null;
    required_permission: string | null;
    is_available: boolean;
}

interface PermissionMeta {
    key: string;
    label: string;
    permission_group: string;
}

interface Metadata {
    permissions: PermissionMeta[];
    menus: Menu[];
    area_references: string[];
}

type CrudAction = 'C' | 'R' | 'U' | 'D' | 'E';

const CRUD_META: { code: CrudAction; label: string; short: string; activeCls: string }[] = [
    { code: 'C', label: 'Create', short: 'C', activeCls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
    { code: 'R', label: 'Read', short: 'R', activeCls: 'bg-sky-500/20 text-sky-300 border-sky-500/40' },
    { code: 'U', label: 'Update', short: 'U', activeCls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' },
    { code: 'D', label: 'Delete', short: 'D', activeCls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
    { code: 'E', label: 'Export', short: 'Export', activeCls: 'bg-violet-500/20 text-violet-300 border-violet-500/40' },
];

const blank: Role = {
    id: 0,
    name: '',
    description: '',
    is_active: true,
    is_system: false,
    user_count: 0,
    workstation_bound: false,
    requires_employee_id: false,
    permissions: [],
    menus: [],
    area_scopes: [],
};

const inputClass =
    'w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-teal-500';
const buttonClass =
    'inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-slate-700 text-sm hover:border-teal-500 disabled:opacity-40 disabled:cursor-not-allowed';

const groupNames: Record<string, string> = {
    qgate_chain: 'Alur Q-Gate Chain',
    scrap: 'Laporan Scrap',
    inspection: 'Inspeksi & Re-Occurrence',
    trouble: 'Trouble & CARS',
    inspection_dashboard: 'Dashboard Inspeksi',
    dashboard: 'Dashboard',
    scanner: 'Scanner',
    videos: 'Folder & Video SOP',
    scan_logs: 'Log Scan',
    workstations: 'Workstation',
    master: 'Data Master',
    import: 'Impor Excel',
    user: 'Manajemen User',
    role: 'Manajemen Role',
    audit: 'Audit Log',
    administration: 'Administrasi Sistem',
    general: 'Umum & Panduan',
};

const permissionLabels: Record<string, string> = {
    'dashboard.view': 'Melihat dashboard lama',
    'dashboard.export': 'Ekspor dashboard lama',
    'scanner.use': 'Menggunakan scanner',
    'videos.manage': 'Mengelola folder dan video',
    'scan_logs.view_own': 'Melihat log workstation sendiri',
    'scan_logs.view_all': 'Melihat semua log',
    'scan_logs.export': 'Ekspor log scan',
    'workstations.manage': 'Mengelola workstation',
    'user.manage': 'Mengelola akun user (CRUD)',
    'user.import': 'Mengimpor user dan mengunduh template',
    'role.manage': 'Mengelola role dan menu (CRUD)',
    'audit.view': 'Melihat audit log',
    'inspection.create': 'Mengisi form inspeksi',
    'inspection.view_own': 'Melihat inspeksi sendiri',
    'inspection.view_all': 'Melihat semua inspeksi',
    'inspection.edit_own': 'Mengajukan perubahan inspeksi sendiri',
    'inspection.edit_all': 'Mengubah semua inspeksi langsung',
    'inspection.approve': 'Menyetujui / menolak edit & pengganti',
    'inspection.delete': 'Menghapus inspeksi (soft delete)',
    'inspection.temp_action': 'Mengisi Temporary Action di Riwayat Input',
    'reoccurrence.view': 'Melihat alert & dashboard Re-Occurrence',
    'reoccurrence.export': 'Ekspor laporan Re-Occurrence',
    'inspection_dashboard.view': 'Melihat dashboard inspeksi',
    'inspection_dashboard.export': 'Ekspor dashboard inspeksi',
    'trouble.view': 'Melihat daftar Trouble Registration',
    'trouble.manage': 'Menandai, ubah & hapus Trouble (CRUD)',
    'trouble.export': 'Ekspor Trouble Registration',
    'cars.view': 'Melihat CARS & Shorting Reports',
    'cars.manage': 'Membuat, ubah & hapus CARS/Shorting (CRUD)',
    'cars.template': 'Mendesain template CARS & Shorting',
    'scrap.create': 'Create: Menginput Laporan Scrap baru',
    'scrap.view': 'Read: Melihat riwayat Laporan Scrap',
    'scrap.edit': 'Update: Mengubah data & tanggal Laporan Scrap',
    'scrap.delete': 'Delete: Menghapus Laporan Scrap',
    'scrap.export': 'Export: Ekspor Excel Laporan Scrap',
    'scrap.manage': 'Kelola penuh Laporan Scrap (CRUD + Export)',
    'qgate_chain.view': 'Read: Melihat Alur Q-Gate Chain & analitik',
    'qgate_chain.create': 'Create: Membuat template alur Q-Gate & input Delivery/Claim',
    'qgate_chain.edit': 'Update: Mengatur drag-and-drop alur, assign Part & default area asal NG',
    'qgate_chain.delete': 'Delete: Menghapus template alur Q-Gate & log Delivery',
    'qgate_chain.export': 'Export: Ekspor laporan Q-Gate Chain',
    'master.manage': 'Mengelola data master (CRUD)',
    'import.excel': 'Mengimpor data Excel',
    'session.monitor': 'Memantau user aktif Web & APK',
    'api.studio': 'Mengelola API Studio & API Key',
    'server.config': 'Mengelola URL Server & APK Config',
    'sop.view': 'Membaca dan mengunduh SOP Pengguna',
};

function getPermCrudActions(key: string): CrudAction[] {
    if (key === 'scrap.manage') return ['C', 'R', 'U', 'D', 'E'];
    if (key.endsWith('.export')) return ['E'];
    if (key.endsWith('.delete')) return ['D'];
    if (key.endsWith('.create') || key.endsWith('.import') || key === 'import.excel' || key === 'scanner.use') {
        return ['C'];
    }
    if (
        key.endsWith('.view') ||
        key.endsWith('.view_own') ||
        key.endsWith('.view_all') ||
        key === 'session.monitor'
    ) {
        return ['R'];
    }
    if (
        key.endsWith('.edit') ||
        key.endsWith('.edit_own') ||
        key.endsWith('.edit_all') ||
        key.endsWith('.approve') ||
        key.endsWith('.temp_action') ||
        key.endsWith('.template') ||
        key === 'server.config'
    ) {
        return ['U'];
    }
    if (key.endsWith('.manage') || key === 'api.studio') {
        return ['C', 'R', 'U', 'D'];
    }
    return ['R'];
}

function summarizeRoleCrud(owned: string[] = []): Record<CrudAction, boolean> {
    const out: Record<CrudAction, boolean> = { C: false, R: false, U: false, D: false, E: false };
    for (const p of owned) {
        for (const a of getPermCrudActions(p)) {
            out[a] = true;
        }
    }
    return out;
}

function has(owned: string[], required: string | null, key?: string) {
    return (
        !required ||
        owned.includes(required) ||
        (required === 'inspection.view_own' && owned.includes('inspection.view_all')) ||
        (required === 'scan_logs.view_own' && owned.includes('scan_logs.view_all')) ||
        (key === 'user.manage' && owned.includes('user.import')) ||
        (key === 'scrap.module' &&
            owned.some((p) =>
                ['scrap.create', 'scrap.view', 'scrap.edit', 'scrap.delete', 'scrap.export', 'scrap.manage'].includes(p)
            )) ||
        (key === 'qgate_chain.module' &&
            owned.some((p) =>
                [
                    'qgate_chain.view',
                    'qgate_chain.create',
                    'qgate_chain.edit',
                    'qgate_chain.delete',
                    'qgate_chain.export',
                    'master.manage',
                ].includes(p)
            ))
    );
}

export const RoleManagement: React.FC = () => {
    const { refreshUser } = useAuth();
    const [roles, setRoles] = useState<Role[]>([]),
        [meta, setMeta] = useState<Metadata | null>(null),
        [form, setForm] = useState<Role | null>(null),
        [page, setPage] = useState(1),
        [total, setTotal] = useState(0),
        [search, setSearch] = useState(''),
        [error, setError] = useState(''),
        [notice, setNotice] = useState(''),
        [loading, setLoading] = useState(false),
        [saving, setSaving] = useState(false),
        [offer, setOffer] = useState<Menu | null>(null),
        [confirmDelete, setConfirmDelete] = useState<Role | null>(null);
    const pending = useRef(false),
        generation = useRef(0);
    const formRef = useRef<HTMLElement>(null);

    const load = useCallback(async () => {
        const request = ++generation.current;
        setLoading(true);
        try {
            const [list, metadata] = await Promise.all([
                apiRequest<{ roles: Role[]; total: number }>(
                    '/roles?page=' + page + '&search=' + encodeURIComponent(search)
                ),
                apiRequest<Metadata>('/roles/metadata'),
            ]);
            if (request === generation.current) {
                setRoles(list.roles);
                setTotal(list.total);
                setMeta(metadata);
            }
        } catch (e) {
            if (request === generation.current) setError((e as Error).message);
        } finally {
            if (request === generation.current) setLoading(false);
        }
    }, [page, search]);

    useEffect(() => {
        void load();
    }, [load]);

    const openGeneration = useRef(0);
    const deleteRef = useRef<HTMLDivElement>(null);
    useDialogFocus(deleteRef, () => setConfirmDelete(null), saving, Boolean(confirmDelete));

    const open = async (role?: Role, copy = false) => {
        const request = ++openGeneration.current;
        if (pending.current) return;
        setError('');
        setNotice('');
        setOffer(null);
        try {
            let next = { ...blank };
            if (role) {
                const detail = await apiRequest<{ role: Role }>('/roles/' + role.id);
                next = copy
                    ? { ...detail.role, id: 0, is_system: false, name: detail.role.name + ' (salinan)' }
                    : detail.role;
            }
            if (request !== openGeneration.current) return;
            setForm(next);
            setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
        } catch (e) {
            if (request === openGeneration.current) setError((e as Error).message);
        }
    };

    const toggle = (field: 'permissions' | 'menus' | 'area_scopes', key: string) => {
        setForm((previous) =>
            previous
                ? {
                      ...previous,
                      [field]: previous[field].includes(key)
                          ? previous[field].filter((k) => k !== key)
                          : [...previous[field], key],
                  }
                : null
        );
    };

    const toggleGroupAction = (group: string, action: CrudAction) => {
        if (!meta || !form) return;
        const matching = meta.permissions
            .filter((p) => p.permission_group === group && getPermCrudActions(p.key).includes(action))
            .map((p) => p.key);
        if (!matching.length) return;
        const allSelected = matching.every((k) => form.permissions.includes(k));
        const nextPerms = allSelected
            ? form.permissions.filter((k) => !matching.includes(k))
            : Array.from(new Set([...form.permissions, ...matching]));
        setForm({ ...form, permissions: nextPerms });
    };

    const toggleEntireGroup = (group: string) => {
        if (!meta || !form) return;
        const groupKeys = meta.permissions.filter((p) => p.permission_group === group).map((p) => p.key);
        const allSelected = groupKeys.every((k) => form.permissions.includes(k));
        const nextPerms = allSelected
            ? form.permissions.filter((k) => !groupKeys.includes(k))
            : Array.from(new Set([...form.permissions, ...groupKeys]));
        setForm({ ...form, permissions: nextPerms });
    };

    const applyCrudPreset = (mode: 'full' | 'crud_no_export' | 'read_export' | 'read_only' | 'clear') => {
        if (!meta || !form) return;
        let nextPerms: string[] = [];
        if (mode === 'full') {
            nextPerms = meta.permissions.map((p) => p.key);
        } else if (mode === 'crud_no_export') {
            nextPerms = meta.permissions
                .filter((p) => !p.key.endsWith('.export'))
                .map((p) => p.key);
        } else if (mode === 'read_export') {
            nextPerms = meta.permissions
                .filter((p) => {
                    const acts = getPermCrudActions(p.key);
                    return (
                        (acts.includes('R') || acts.includes('E')) &&
                        !acts.includes('C') &&
                        !acts.includes('U') &&
                        !acts.includes('D')
                    );
                })
                .map((p) => p.key);
        } else if (mode === 'read_only') {
            nextPerms = meta.permissions
                .filter((p) => {
                    const acts = getPermCrudActions(p.key);
                    return acts.length === 1 && acts[0] === 'R';
                })
                .map((p) => p.key);
        }
        const nextMenus =
            mode === 'clear'
                ? []
                : meta.menus
                      .filter((m) => has(nextPerms, m.required_permission, m.key))
                      .map((m) => m.key);
        setForm({ ...form, permissions: nextPerms, menus: nextMenus });
    };

    const menuClick = (menu: Menu) => {
        if (!form) return;
        if (!form.menus.includes(menu.key) && !has(form.permissions, menu.required_permission, menu.key)) {
            setOffer(menu);
            return;
        }
        toggle('menus', menu.key);
    };

    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form || pending.current) return;
        pending.current = true;
        setSaving(true);
        setError('');
        try {
            await apiRequest('/roles' + (form.id ? '/' + form.id : ''), {
                method: form.id ? 'PUT' : 'POST',
                body: JSON.stringify(form),
            });
            setNotice('Role berhasil disimpan. Pilihan user dan template mengikuti perubahan ini.');
            setForm(null);
            await load();
            await refreshUser();
        } catch (e) {
            setError((e as Error).message);
        } finally {
            pending.current = false;
            setSaving(false);
        }
    };

    const remove = async () => {
        if (!confirmDelete || pending.current) return;
        pending.current = true;
        setSaving(true);
        try {
            await apiRequest('/roles/' + confirmDelete.id, { method: 'DELETE' });
            setConfirmDelete(null);
            setNotice('Role berhasil dihapus.');
            await load();
        } catch (e) {
            setError((e as Error).message);
        } finally {
            pending.current = false;
            setSaving(false);
        }
    };

    const groups = meta ? Array.from(new Set(meta.permissions.map((p) => p.permission_group))) : [];

    const descendantKeys = (key: string): string[] =>
        (meta?.menus.filter((menu) => menu.parent_key === key) || []).flatMap((menu) => [
            menu.key,
            ...descendantKeys(menu.key),
        ]);

    const renderPreview = (menu: Menu): React.ReactNode => {
        if (!meta || !form || !menu.is_available || !has(form.permissions, menu.required_permission, menu.key))
            return null;
        const children = meta.menus.filter((child) => child.parent_key === menu.key);
        if (children.length) {
            const visible = children.map(renderPreview).filter(Boolean);
            return visible.length ? (
                <div key={menu.key} className="space-y-2">
                    <p className="px-3 text-xs text-slate-400">{menu.label}</p>
                    <div className="pl-3 space-y-2">{visible}</div>
                </div>
            ) : null;
        }
        return form.menus.includes(menu.key) ? (
            <div key={menu.key} className="p-3 rounded-lg bg-teal-600/20 text-teal-300 text-sm">
                {menu.label}
            </div>
        ) : null;
    };

    const renderMenu = (menu: Menu, depth = 0): React.ReactNode => {
        const children = meta!.menus.filter((m) => m.parent_key === menu.key);
        return (
            <div key={menu.key} style={{ paddingLeft: depth ? 16 : 0 }}>
                <label className="flex gap-3 py-2 items-start text-sm">
                    <input
                        type="checkbox"
                        className="mt-1 accent-teal-500"
                        checked={
                            children.length
                                ? descendantKeys(menu.key).some((key) => form!.menus.includes(key))
                                : form!.menus.includes(menu.key)
                        }
                        onChange={() => {
                            if (!children.length) return menuClick(menu);
                            const descendants = descendantKeys(menu.key);
                            const selected = descendants.some((key) => form!.menus.includes(key));
                            setForm({
                                ...form!,
                                menus: selected
                                    ? form!.menus.filter((key) => key !== menu.key && !descendants.includes(key))
                                    : Array.from(
                                          new Set([
                                              ...form!.menus,
                                              ...descendants.filter((key) => {
                                                  const child = meta!.menus.find((m) => m.key === key)!;
                                                  return has(form!.permissions, child.required_permission, child.key);
                                              }),
                                          ])
                                      ),
                            });
                        }}
                    />
                    <span>
                        {menu.label}
                        {!menu.is_available && (
                            <small className="block text-amber-400">Belum tersedia pada tahap ini</small>
                        )}
                    </span>
                </label>
                {children.map((c) => renderMenu(c, depth + 1))}
            </div>
        );
    };

    return (
        <div className="p-4 md:p-7 max-w-[1440px] mx-auto space-y-6">
            <header className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex gap-3">
                    <div className="rounded-2xl p-3 bg-teal-500/10 text-teal-400 border border-teal-500/20">
                        <Shield />
                    </div>
                    <div>
                        <h1 className="text-2xl font-bold text-white">Manajemen Role</h1>
                        <p className="text-sm text-slate-400 mt-1">
                            Atur hak akses CRUD + Export per grup modul, area kerja, dan menu setiap role.
                        </p>
                    </div>
                </div>
                <button
                    className={buttonClass + ' bg-teal-600 text-white border-teal-500'}
                    onClick={() => void open()}
                >
                    <Plus size={16} />
                    Tambah Role
                </button>
            </header>

            {error && (
                <div role="alert" className="rounded-xl border border-rose-700 bg-rose-950/30 p-4 text-rose-300">
                    {error}
                </div>
            )}
            {notice && (
                <div role="status" className="rounded-xl border border-teal-700 bg-teal-950/30 p-4 text-teal-300">
                    {notice}
                </div>
            )}

            <section className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4 md:p-5 space-y-4">
                <div className="flex gap-3">
                    <input
                        aria-label="Cari role"
                        placeholder="Cari nama role..."
                        className={inputClass + ' max-w-sm'}
                        value={search}
                        onChange={(e) => {
                            setPage(1);
                            setSearch(e.target.value);
                        }}
                    />
                    <button className={buttonClass} title="Segarkan daftar" onClick={() => void load()}>
                        <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
                    </button>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                        <thead className="text-slate-400 text-xs uppercase">
                            <tr>
                                {['Nama role', 'Deskripsi', 'Hak CRUD + Export', 'Jumlah user', 'Status', 'Tindakan'].map(
                                    (h) => (
                                        <th className="pb-3 pr-4" key={h}>
                                            {h}
                                        </th>
                                    )
                                )}
                            </tr>
                        </thead>
                        <tbody>
                            {loading && roles.length === 0 ? (
                                <TableRowsSkeleton rows={5} columns={6} label="Memuat daftar role..." />
                            ) : (
                                roles.map((role) => {
                                    const caps = summarizeRoleCrud(role.permissions || []);
                                    return (
                                        <tr key={role.id} className="border-t border-slate-800">
                                            <td className="py-4 pr-4 font-semibold text-white">
                                                {role.name}
                                                {role.is_system && (
                                                    <span className="block text-xs text-slate-500">Bawaan</span>
                                                )}
                                            </td>
                                            <td className="pr-4 text-slate-400 max-w-xs break-words">
                                                {role.description || '—'}
                                            </td>
                                            <td className="pr-4">
                                                <div className="flex flex-wrap gap-1">
                                                    {CRUD_META.map((c) => (
                                                        <span
                                                            key={c.code}
                                                            title={`${c.label}: ${caps[c.code] ? 'Diizinkan' : 'Tidak'}`}
                                                            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                                                                caps[c.code]
                                                                    ? c.activeCls
                                                                    : 'border-slate-800 bg-slate-900/50 text-slate-600'
                                                            }`}
                                                        >
                                                            {c.short}
                                                        </span>
                                                    ))}
                                                </div>
                                            </td>
                                            <td className="pr-4">{role.user_count}</td>
                                            <td className="pr-4">
                                                <span className={role.is_active ? 'text-teal-300' : 'text-amber-400'}>
                                                    {role.is_active ? 'Aktif' : 'Nonaktif'}
                                                </span>
                                            </td>
                                            <td>
                                                <div className="flex gap-2">
                                                    <button
                                                        title="Edit role"
                                                        className={buttonClass}
                                                        onClick={() => void open(role)}
                                                    >
                                                        <Edit size={15} />
                                                    </button>
                                                    <button
                                                        title="Salin role"
                                                        className={buttonClass}
                                                        onClick={() => void open(role, true)}
                                                    >
                                                        <Copy size={15} />
                                                    </button>
                                                    <button
                                                        title="Hapus role"
                                                        className={buttonClass + ' text-rose-400'}
                                                        disabled={role.is_system || role.user_count > 0}
                                                        onClick={() => setConfirmDelete(role)}
                                                    >
                                                        <Trash2 size={15} />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                    {!loading && !roles.length && (
                        <p className="py-8 text-center text-slate-400">Tidak ada role yang cocok.</p>
                    )}
                </div>
                <div className="flex justify-between items-center text-sm text-slate-400">
                    <span>
                        {total} role · Halaman {page}
                    </span>
                    <div className="flex gap-2">
                        <button
                            aria-label="Halaman sebelumnya"
                            className={buttonClass}
                            disabled={page === 1 || loading}
                            onClick={() => setPage(page - 1)}
                        >
                            <ChevronLeft size={16} />
                        </button>
                        <button
                            aria-label="Halaman berikutnya"
                            className={buttonClass}
                            disabled={page * 20 >= total || loading}
                            onClick={() => setPage(page + 1)}
                        >
                            <ChevronRight size={16} />
                        </button>
                    </div>
                </div>
            </section>

            {form && meta && (
                <section ref={formRef} className="rounded-2xl border border-slate-700 bg-[#0f172a] p-4 md:p-6 scroll-mt-20">
                    <form onSubmit={save} className="space-y-6">
                        <div>
                            <h2 className="text-xl font-bold text-white">
                                {form.id ? 'Ubah Role' : 'Tambah Role Baru'}
                            </h2>
                            <p className="text-slate-400 text-sm mt-1">
                                Atur hak Create, Read, Update, Delete, dan Export per grup modul. Perubahan berlaku langsung pada sesi aktif.
                            </p>
                        </div>
                        <div className="grid sm:grid-cols-2 gap-4">
                            <label className="text-sm space-y-2">
                                <span>Nama role *</span>
                                <input
                                    className={inputClass}
                                    required
                                    maxLength={100}
                                    value={form.name}
                                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                                />
                            </label>
                            <label className="text-sm space-y-2">
                                <span>Deskripsi</span>
                                <input
                                    className={inputClass}
                                    maxLength={2000}
                                    value={form.description || ''}
                                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                                />
                            </label>
                        </div>
                        <div className="flex flex-wrap gap-5 text-sm">
                            {(['is_active', 'workstation_bound', 'requires_employee_id'] as const).map((key, index) => (
                                <label key={key} className="flex gap-2 items-center">
                                    <input
                                        type="checkbox"
                                        className="accent-teal-500"
                                        checked={form[key]}
                                        onChange={(e) => setForm({ ...form, [key]: e.target.checked })}
                                    />
                                    {['Role aktif', 'Wajib terikat workstation aktif', 'Employee ID wajib'][index]}
                                </label>
                            ))}
                        </div>

                        <div className="grid xl:grid-cols-[1.5fr_1fr] gap-6">
                            <div className="space-y-5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <h3 className="font-bold text-white">1. Hak Akses (CRUD + Export per Grup)</h3>
                                    <div className="flex flex-wrap gap-1.5 text-xs">
                                        <button
                                            type="button"
                                            onClick={() => applyCrudPreset('full')}
                                            className="rounded-lg border border-teal-500/40 bg-teal-500/15 px-2.5 py-1 font-semibold text-teal-300 hover:bg-teal-500/25"
                                        >
                                            Full CRUD + Export
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => applyCrudPreset('crud_no_export')}
                                            className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-300 hover:bg-emerald-500/20"
                                        >
                                            CRUD (Tanpa Export)
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => applyCrudPreset('read_export')}
                                            className="rounded-lg border border-violet-500/40 bg-violet-500/10 px-2.5 py-1 font-semibold text-violet-300 hover:bg-violet-500/20"
                                        >
                                            Read + Export
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => applyCrudPreset('read_only')}
                                            className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 font-semibold text-sky-300 hover:bg-sky-500/20"
                                        >
                                            Read Only
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => applyCrudPreset('clear')}
                                            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 font-semibold text-slate-300 hover:border-slate-500"
                                        >
                                            Kosongkan
                                        </button>
                                    </div>
                                </div>

                                {/* Matriks Cepat CRUD + Export per Grup */}
                                <div className="overflow-x-auto rounded-xl border border-slate-700 bg-slate-900/70">
                                    <table className="w-full text-left text-xs">
                                        <thead className="border-b border-slate-800 bg-slate-950/60 text-[11px] uppercase text-slate-400">
                                            <tr>
                                                <th className="px-3 py-2.5">Grup Modul</th>
                                                {CRUD_META.map((c) => (
                                                    <th key={c.code} className="px-2 py-2.5 text-center">
                                                        {c.label}
                                                    </th>
                                                ))}
                                                <th className="px-2.5 py-2.5 text-center">Semua</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-800/80">
                                            {groups.map((group) => {
                                                const groupPerms = meta.permissions.filter(
                                                    (p) => p.permission_group === group
                                                );
                                                const allGroupChecked =
                                                    groupPerms.length > 0 &&
                                                    groupPerms.every((p) => form.permissions.includes(p.key));

                                                return (
                                                    <tr key={group} className="hover:bg-slate-800/40">
                                                        <td className="px-3 py-2 font-semibold text-slate-200">
                                                            {groupNames[group] || group}
                                                        </td>
                                                        {CRUD_META.map((c) => {
                                                            const matching = groupPerms.filter((p) =>
                                                                getPermCrudActions(p.key).includes(c.code)
                                                            );
                                                            if (!matching.length) {
                                                                return (
                                                                    <td
                                                                        key={c.code}
                                                                        className="px-2 py-2 text-center text-slate-600"
                                                                    >
                                                                        —
                                                                    </td>
                                                                );
                                                            }
                                                            const activeCount = matching.filter((p) =>
                                                                form.permissions.includes(p.key)
                                                            ).length;
                                                            const isAll = activeCount === matching.length;
                                                            const isPartial = activeCount > 0 && !isAll;
                                                            return (
                                                                <td key={c.code} className="px-2 py-2 text-center">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => toggleGroupAction(group, c.code)}
                                                                        title={`${c.label} (${matching.map((m) => m.key).join(', ')})`}
                                                                        className={`inline-flex h-6 min-w-[28px] items-center justify-center rounded-md border px-1.5 text-[11px] font-bold transition ${
                                                                            isAll
                                                                                ? c.activeCls
                                                                                : isPartial
                                                                                  ? 'border-teal-500/40 bg-teal-500/10 text-teal-300'
                                                                                  : 'border-slate-700 bg-slate-900 text-slate-500 hover:border-slate-500'
                                                                        }`}
                                                                    >
                                                                        {isAll ? (
                                                                            <Check className="h-3.5 w-3.5" />
                                                                        ) : isPartial ? (
                                                                            '•'
                                                                        ) : (
                                                                            c.code
                                                                        )}
                                                                    </button>
                                                                </td>
                                                            );
                                                        })}
                                                        <td className="px-2.5 py-2 text-center">
                                                            <input
                                                                type="checkbox"
                                                                className="accent-teal-500"
                                                                aria-label={`Pilih semua izin ${groupNames[group] || group}`}
                                                                checked={allGroupChecked}
                                                                onChange={() => toggleEntireGroup(group)}
                                                            />
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>

                                {/* Detail Permission per Grup */}
                                <div className="grid sm:grid-cols-2 gap-3">
                                    {groups.map((group) => {
                                        const groupPerms = meta.permissions.filter((p) => p.permission_group === group);
                                        return (
                                            <fieldset
                                                key={group}
                                                className="rounded-xl border border-slate-700 bg-slate-900/60 p-4"
                                            >
                                                <legend className="text-teal-300 font-semibold px-1">
                                                    {groupNames[group] || group}
                                                </legend>
                                                <div className="mb-2 flex items-center gap-3">
                                                    <button
                                                        type="button"
                                                        className="text-xs underline text-teal-400"
                                                        onClick={() =>
                                                            setForm({
                                                                ...form,
                                                                permissions: Array.from(
                                                                    new Set([
                                                                        ...form.permissions,
                                                                        ...groupPerms.map((p) => p.key),
                                                                    ])
                                                                ),
                                                            })
                                                        }
                                                    >
                                                        Pilih semua
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="text-xs underline text-slate-400 hover:text-slate-200"
                                                        onClick={() =>
                                                            setForm({
                                                                ...form,
                                                                permissions: form.permissions.filter(
                                                                    (k) => !groupPerms.some((p) => p.key === k)
                                                                ),
                                                            })
                                                        }
                                                    >
                                                        Kosongkan
                                                    </button>
                                                </div>
                                                {groupPerms.map((permission) => {
                                                    const tags = getPermCrudActions(permission.key);
                                                    return (
                                                        <label
                                                            key={permission.key}
                                                            className="flex gap-2 py-1.5 text-sm items-start"
                                                        >
                                                            <input
                                                                type="checkbox"
                                                                className="mt-1 accent-teal-500"
                                                                checked={form.permissions.includes(permission.key)}
                                                                onChange={() => toggle('permissions', permission.key)}
                                                            />
                                                            <span className="min-w-0 flex-1">
                                                                <span className="flex flex-wrap items-center gap-1.5">
                                                                    <span>
                                                                        {permissionLabels[permission.key] ||
                                                                            permission.label}
                                                                    </span>
                                                                    {tags.map((tag) => {
                                                                        const metaTag = CRUD_META.find(
                                                                            (m) => m.code === tag
                                                                        )!;
                                                                        return (
                                                                            <span
                                                                                key={tag}
                                                                                className={`rounded border px-1 py-0 text-[9px] font-bold ${metaTag.activeCls}`}
                                                                            >
                                                                                {metaTag.short}
                                                                            </span>
                                                                        );
                                                                    })}
                                                                </span>
                                                                <small className="block text-[10px] text-slate-500 font-mono">
                                                                    {permission.key}
                                                                </small>
                                                            </span>
                                                        </label>
                                                    );
                                                })}
                                            </fieldset>
                                        );
                                    })}
                                </div>

                                <h3 className="font-bold text-white">2. Area kerja</h3>
                                <p className="text-xs text-slate-400">
                                    Daftar area kerja diambil dari Data Master. Kosong berarti boleh mengisi semua area.
                                </p>
                                <div className="grid sm:grid-cols-2 gap-2">
                                    {meta.area_references.map((area) => (
                                        <label key={area} className="flex gap-2 text-sm">
                                            <input
                                                type="checkbox"
                                                className="accent-teal-500"
                                                checked={form.area_scopes.includes(area)}
                                                onChange={() => toggle('area_scopes', area)}
                                            />
                                            {area}
                                        </label>
                                    ))}
                                </div>
                            </div>

                            <div className="space-y-4">
                                <h3 className="font-bold text-white">3. Menu yang Ditampilkan</h3>
                                <div className="flex gap-4 text-xs text-teal-400">
                                    <button
                                        type="button"
                                        className="underline"
                                        onClick={() =>
                                            setForm({
                                                ...form,
                                                menus: meta.menus
                                                    .filter((m) => has(form.permissions, m.required_permission, m.key))
                                                    .map((m) => m.key),
                                            })
                                        }
                                    >
                                        Pilih semua yang diizinkan
                                    </button>
                                    <button
                                        type="button"
                                        className="underline"
                                        onClick={() => setForm({ ...form, menus: [] })}
                                    >
                                        Kosongkan
                                    </button>
                                </div>
                                <div className="rounded-xl border border-slate-700 p-4 bg-slate-900/60">
                                    {meta.menus.filter((m) => !m.parent_key).map((m) => renderMenu(m))}
                                </div>
                                {offer && (
                                    <div
                                        role="alert"
                                        className="p-4 rounded-xl border border-amber-700 bg-amber-950/30 text-sm text-amber-300"
                                    >
                                        Menu {offer.label} memerlukan izin {offer.required_permission}.
                                        <button
                                            type="button"
                                            className="block underline mt-2"
                                            onClick={() => {
                                                setForm({
                                                    ...form,
                                                    permissions: Array.from(
                                                        new Set([...form.permissions, offer.required_permission!])
                                                    ),
                                                    menus: [...form.menus, offer.key],
                                                });
                                                setOffer(null);
                                            }}
                                        >
                                            Centang permission otomatis dan pilih menu
                                        </button>
                                        <button
                                            type="button"
                                            className="underline mt-2"
                                            onClick={() => setOffer(null)}
                                        >
                                            Batal
                                        </button>
                                    </div>
                                )}
                                {form.menus.some((key) => {
                                    const m = meta.menus.find((m) => m.key === key);
                                    return m && !has(form.permissions, m.required_permission, m.key);
                                }) && (
                                    <p className="text-rose-300 text-sm">
                                        Ada menu tanpa permission. Perbaiki sebelum menyimpan.
                                    </p>
                                )}
                                {form.permissions.some((p) =>
                                    meta.menus.some((m) => m.required_permission === p && !form.menus.includes(m.key))
                                ) && (
                                    <p className="text-xs text-amber-300">
                                        Beberapa permission belum memiliki menu terpilih. Pilih menu agar halaman dapat dibuka.
                                    </p>
                                )}
                                {!form.menus.length && (
                                    <p
                                        role="status"
                                        className="p-3 text-amber-300 border border-amber-800 rounded-xl text-sm"
                                    >
                                        Role ini belum punya menu. User tetap dapat membuka profil.
                                    </p>
                                )}
                                <h3 className="font-bold text-white">Pratinjau sidebar</h3>
                                <div className="rounded-xl border border-slate-700 p-3 space-y-2 bg-[#090d16]">
                                    <div className="p-3 text-slate-400 text-sm">Profil / Beranda</div>
                                    {meta.menus.filter((menu) => !menu.parent_key).map(renderPreview)}
                                </div>
                            </div>
                        </div>

                        <div className="flex justify-end gap-3 pt-4 border-t border-slate-800">
                            <button
                                type="button"
                                disabled={saving}
                                className={buttonClass}
                                onClick={() => {
                                    setForm(null);
                                    setOffer(null);
                                }}
                            >
                                Batal
                            </button>
                            <button
                                type="submit"
                                disabled={saving}
                                className={buttonClass + ' bg-teal-600 text-white border-teal-500'}
                            >
                                {saving ? 'Menyimpan...' : 'Simpan role'}
                            </button>
                        </div>
                    </form>
                </section>
            )}

            {confirmDelete && (
                <div
                    ref={deleteRef}
                    tabIndex={-1}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="delete-role-title"
                    className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
                >
                    <div className="max-w-md rounded-2xl bg-slate-900 border border-slate-700 p-6 space-y-5">
                        <h2 id="delete-role-title" className="text-xl font-bold">
                            Hapus role {confirmDelete.name}?
                        </h2>
                        <p className="text-slate-400">
                            Role yang belum dipakai ini akan dihapus beserta izin dan pilihan menunya.
                        </p>
                        <div className="flex gap-3 justify-end">
                            <button disabled={saving} className={buttonClass} onClick={() => setConfirmDelete(null)}>
                                Batal
                            </button>
                            <button
                                disabled={saving}
                                className={buttonClass + ' bg-rose-700 text-white'}
                                onClick={() => void remove()}
                            >
                                {saving ? 'Menghapus...' : 'Hapus role'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
