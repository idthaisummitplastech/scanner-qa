import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    AlertCircle,
    ArrowRight,
    Building2,
    CheckCircle2,
    GripVertical,
    Loader2,
    MapPin,
    RefreshCw,
    Search,
    Users,
    X,
} from 'lucide-react';
import { apiRequest } from '../utils/api';
import type { PlacementPlant } from '../utils/plantLocation';

interface PlacementUserRow {
    id: number;
    username: string;
    name: string;
    employee_id: string | null;
    plant: PlacementPlant | string;
    role_id: number;
    role_name: string;
    is_active: boolean;
    assigned_computer_code: string | null;
    customer_working_area_id: number | null;
    customer_working_area_name: string | null;
    manageable?: boolean;
}

interface CustomerAreaOption {
    id: number;
    code: string;
    name: string;
    area_type: string;
    site_plant: string;
}

interface RoleOption {
    id: number;
    name: string;
}

interface OperatorPlacementBoardProps {
    onChanged?: () => void;
}

const COLUMNS: Array<{
    key: PlacementPlant;
    title: string;
    subtitle: string;
    accentBorder: string;
    accentHeader: string;
    badgeCls: string;
    btnCls: string;
}> = [
    {
        key: 'KIIC',
        title: 'Plant KIIC (Karawang)',
        subtitle: 'Operator internal area Karawang',
        accentBorder: 'border-teal-500/40',
        accentHeader: 'bg-teal-950/60 border-teal-800/70',
        badgeCls: 'bg-teal-500/20 text-teal-300 border-teal-500/40',
        btnCls: 'bg-teal-600 hover:bg-teal-500 text-white',
    },
    {
        key: 'GIIC',
        title: 'Plant GIIC (Cikarang)',
        subtitle: 'Operator internal area Cikarang',
        accentBorder: 'border-purple-500/40',
        accentHeader: 'bg-purple-950/60 border-purple-800/70',
        badgeCls: 'bg-purple-500/20 text-purple-300 border-purple-500/40',
        btnCls: 'bg-purple-600 hover:bg-purple-500 text-white',
    },
    {
        key: 'CUSTOMER',
        title: 'Customer (Luar KIIC / GIIC)',
        subtitle: 'Pengecekan di lokasi customer / eksternal',
        accentBorder: 'border-amber-500/40',
        accentHeader: 'bg-amber-950/60 border-amber-800/70',
        badgeCls: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
        btnCls: 'bg-amber-600 hover:bg-amber-500 text-white',
    },
];

export const OperatorPlacementBoard: React.FC<OperatorPlacementBoardProps> = ({ onChanged }) => {
    const [users, setUsers] = useState<PlacementUserRow[]>([]);
    const [roles, setRoles] = useState<RoleOption[]>([]);
    const [customerAreas, setCustomerAreas] = useState<CustomerAreaOption[]>([]);
    const [counts, setCounts] = useState<{ KIIC: number; GIIC: number; CUSTOMER: number }>({
        KIIC: 0,
        GIIC: 0,
        CUSTOMER: 0,
    });

    const [search, setSearch] = useState('');
    const [roleFilter, setRoleFilter] = useState<string>('');
    const [targetCustomerAreaId, setTargetCustomerAreaId] = useState<string>('');
    const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

    const [draggingIds, setDraggingIds] = useState<number[]>([]);
    const [dragOverColumn, setDragOverColumn] = useState<PlacementPlant | null>(null);

    const [loading, setLoading] = useState(true);
    const [moving, setMoving] = useState(false);
    const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

    const fetchBoard = useCallback(async () => {
        setLoading(true);
        try {
            const params = new URLSearchParams();
            if (search.trim()) params.set('search', search.trim());
            if (roleFilter) params.set('role_id', roleFilter);
            const res = await apiRequest<{
                success: boolean;
                users: PlacementUserRow[];
                counts: { KIIC: number; GIIC: number; CUSTOMER: number };
                roles: RoleOption[];
                customer_areas: CustomerAreaOption[];
            }>(`/users/placement-board?${params.toString()}`);
            setUsers(res.users || []);
            setCounts(res.counts || { KIIC: 0, GIIC: 0, CUSTOMER: 0 });
            setRoles(res.roles || []);
            setCustomerAreas(res.customer_areas || []);
        } catch (err) {
            setNotice({
                type: 'err',
                text: err instanceof Error ? err.message : 'Gagal memuat papan penempatan operator.',
            });
        } finally {
            setLoading(false);
        }
    }, [search, roleFilter]);

    useEffect(() => {
        const t = window.setTimeout(() => void fetchBoard(), 200);
        return () => window.clearTimeout(t);
    }, [fetchBoard]);

    const grouped = useMemo(() => {
        const map: Record<PlacementPlant, PlacementUserRow[]> = {
            KIIC: [],
            GIIC: [],
            CUSTOMER: [],
        };
        for (const u of users) {
            const p = (u.plant || 'KIIC').toUpperCase();
            if (p === 'GIIC') map.GIIC.push(u);
            else if (p === 'CUSTOMER') map.CUSTOMER.push(u);
            else map.KIIC.push(u);
        }
        return map;
    }, [users]);

    const operatorRoleId = useMemo(() => {
        const op = roles.find((r) => r.name.toLowerCase() === 'operator');
        return op ? String(op.id) : '';
    }, [roles]);

    const toggleSelect = (id: number) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const toggleColumnSelectAll = (colKey: PlacementPlant) => {
        const colUsers = grouped[colKey].filter((u) => u.manageable !== false);
        if (!colUsers.length) return;
        const allSelected = colUsers.every((u) => selectedIds.has(u.id));
        setSelectedIds((prev) => {
            const next = new Set(prev);
            for (const u of colUsers) {
                if (allSelected) next.delete(u.id);
                else next.add(u.id);
            }
            return next;
        });
    };

    const moveUsersToPlacement = async (ids: number[], targetPlant: PlacementPlant) => {
        if (!ids.length || moving) return;
        setMoving(true);
        setNotice(null);
        try {
            const res = await apiRequest<{ success: boolean; message: string }>('/users/placement/bulk', {
                method: 'PUT',
                body: JSON.stringify({
                    user_ids: ids,
                    plant: targetPlant,
                    customer_working_area_id:
                        targetPlant === 'CUSTOMER' && targetCustomerAreaId
                            ? Number(targetCustomerAreaId)
                            : null,
                }),
            });
            setNotice({
                type: 'ok',
                text: res.message || `${ids.length} operator dipindahkan ke ${targetPlant}.`,
            });
            setSelectedIds((prev) => {
                const next = new Set(prev);
                for (const id of ids) next.delete(id);
                return next;
            });
            await fetchBoard();
            onChanged?.();
        } catch (err) {
            setNotice({
                type: 'err',
                text: err instanceof Error ? err.message : 'Gagal memindahkan penempatan operator.',
            });
        } finally {
            setMoving(false);
        }
    };

    const handleDragStart = (e: React.DragEvent, u: PlacementUserRow) => {
        // If the dragged card is part of a multi-selection, drag all selected users together!
        const batch = selectedIds.has(u.id) ? Array.from(selectedIds) : [u.id];
        setDraggingIds(batch);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', JSON.stringify(batch));
    };

    const handleDragOver = (e: React.DragEvent, colKey: PlacementPlant) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (dragOverColumn !== colKey) setDragOverColumn(colKey);
    };

    const handleDrop = (e: React.DragEvent, colKey: PlacementPlant) => {
        e.preventDefault();
        setDragOverColumn(null);
        let ids = draggingIds;
        if (!ids.length) {
            try {
                const parsed = JSON.parse(e.dataTransfer.getData('text/plain'));
                if (Array.isArray(parsed)) ids = parsed.map(Number).filter(Boolean);
            } catch {
                /* ignore */
            }
        }
        setDraggingIds([]);
        if (ids.length) {
            void moveUsersToPlacement(ids, colKey);
        }
    };

    const handleDragEnd = () => {
        setDraggingIds([]);
        setDragOverColumn(null);
    };

    return (
        <div className="space-y-4">
            {/* Guide + Search & Filter Toolbar */}
            <div className="p-4 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-3 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-sm font-bold text-white flex items-center gap-2">
                            <Building2 className="w-4 h-4 text-teal-400" />
                            Papan Penempatan Operator (Drag &amp; Drop + Pindah Massal)
                        </h2>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                            Tarik (drag &amp; drop) kartu operator ke kolom <strong>KIIC</strong>, <strong>GIIC</strong>, atau{' '}
                            <strong>Customer (Luar Plant)</strong>. Untuk operator dalam jumlah banyak, gunakan pencarian + centang massal lalu klik pindah sekali jalan.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => void fetchBoard()}
                        className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 border border-slate-700"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                        Refresh
                    </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                    {/* Search */}
                    <div className="md:col-span-5 relative">
                        <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Cari cepat nama, username, NIK / Employee ID..."
                            className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-700 bg-slate-900 text-xs text-white focus:outline-none focus:border-teal-500"
                        />
                        {search && (
                            <button
                                type="button"
                                onClick={() => setSearch('')}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>

                    {/* Role Filter + Quick Operator Pill */}
                    <div className="md:col-span-3 flex gap-1.5">
                        <select
                            value={roleFilter}
                            onChange={(e) => setRoleFilter(e.target.value)}
                            className="flex-1 px-3 py-2 rounded-xl border border-slate-700 bg-slate-900 text-xs text-white focus:outline-none focus:border-teal-500"
                        >
                            <option value="">Semua Role</option>
                            {roles.map((r) => (
                                <option key={r.id} value={r.id}>
                                    {r.name}
                                </option>
                            ))}
                        </select>
                        {operatorRoleId && (
                            <button
                                type="button"
                                onClick={() =>
                                    setRoleFilter(roleFilter === operatorRoleId ? '' : operatorRoleId)
                                }
                                className={`px-2.5 py-2 rounded-xl text-[11px] font-bold border transition whitespace-nowrap ${
                                    roleFilter === operatorRoleId
                                        ? 'bg-teal-600 text-white border-teal-500'
                                        : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-teal-500'
                                }`}
                                title="Filter khusus role Operator"
                            >
                                Operator
                            </button>
                        )}
                    </div>

                    {/* Default Customer Area Selector for drops/moves into CUSTOMER */}
                    <div className="md:col-span-4">
                        <div className="flex items-center gap-2">
                            <MapPin className="w-4 h-4 text-amber-400 shrink-0" />
                            <select
                                value={targetCustomerAreaId}
                                onChange={(e) => setTargetCustomerAreaId(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-amber-500/40 bg-slate-900 text-xs text-amber-200 focus:outline-none focus:border-amber-400"
                                title="Area Customer yang otomatis dipasang saat memindahkan operator ke kolom Customer"
                            >
                                <option value="">Customer: Semua Area Eksternal</option>
                                {customerAreas.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        Customer: {a.name} ({a.code})
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>
                </div>
            </div>

            {/* Feedback Banner */}
            {notice && (
                <div
                    role="status"
                    className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                        notice.type === 'ok'
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                            : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                    }`}
                >
                    <div className="flex items-center gap-2">
                        {notice.type === 'ok' ? (
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                            <AlertCircle className="w-4 h-4 shrink-0" />
                        )}
                        <span>{notice.text}</span>
                    </div>
                    <button type="button" onClick={() => setNotice(null)} className="opacity-70 hover:opacity-100">
                        <X className="w-3.5 h-3.5" />
                    </button>
                </div>
            )}

            {/* Floating Bulk Action Bar when >= 1 operator is checked */}
            {selectedIds.size > 0 && (
                <div className="sticky top-16 z-20 p-3.5 rounded-2xl bg-slate-900/95 backdrop-blur border border-teal-500/50 shadow-2xl flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-xs">
                        <span className="px-2.5 py-1 rounded-full bg-teal-600 text-white font-bold">
                            {selectedIds.size} terpilih
                        </span>
                        <span className="text-slate-300">
                            Pilih tujuan pindah massal (atau drag salah satu kartu terpilih):
                        </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            disabled={moving}
                            onClick={() => void moveUsersToPlacement(Array.from(selectedIds), 'KIIC')}
                            className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1"
                        >
                            {moving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />}
                            Ke KIIC
                        </button>
                        <button
                            type="button"
                            disabled={moving}
                            onClick={() => void moveUsersToPlacement(Array.from(selectedIds), 'GIIC')}
                            className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1"
                        >
                            {moving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />}
                            Ke GIIC
                        </button>
                        <button
                            type="button"
                            disabled={moving}
                            onClick={() => void moveUsersToPlacement(Array.from(selectedIds), 'CUSTOMER')}
                            className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1"
                        >
                            {moving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />}
                            Ke Customer
                        </button>
                        <button
                            type="button"
                            onClick={() => setSelectedIds(new Set())}
                            className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
                        >
                            Batal
                        </button>
                    </div>
                </div>
            )}

            {/* 3-Column Drag & Drop Placement Board */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {COLUMNS.map((col) => {
                    const colUsers = grouped[col.key];
                    const manageableColUsers = colUsers.filter((u) => u.manageable !== false);
                    const isOver = dragOverColumn === col.key;
                    const allChecked =
                        manageableColUsers.length > 0 &&
                        manageableColUsers.every((u) => selectedIds.has(u.id));
                    return (
                        <div
                            key={col.key}
                            onDragOver={(e) => handleDragOver(e, col.key)}
                            onDragLeave={() => {
                                if (dragOverColumn === col.key) setDragOverColumn(null);
                            }}
                            onDrop={(e) => handleDrop(e, col.key)}
                            className={`rounded-2xl border bg-[#0f172a] flex flex-col transition-all ${
                                isOver
                                    ? 'border-teal-400 ring-2 ring-teal-400/50 bg-slate-900'
                                    : `${col.accentBorder}`
                            }`}
                        >
                            {/* Column Header */}
                            <div className={`px-4 py-3 rounded-t-2xl border-b ${col.accentHeader}`}>
                                <div className="flex items-center justify-between gap-2">
                                    <div>
                                        <h3 className="text-xs font-bold text-white">{col.title}</h3>
                                        <p className="text-[10px] text-slate-400">{col.subtitle}</p>
                                    </div>
                                    <span
                                        className={`px-2 py-0.5 rounded-full text-xs font-bold border ${col.badgeCls}`}
                                    >
                                        {counts[col.key]}
                                    </span>
                                </div>
                                {manageableColUsers.length > 0 && (
                                    <label className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer select-none">
                                        <input
                                            type="checkbox"
                                            checked={allChecked}
                                            onChange={() => toggleColumnSelectAll(col.key)}
                                            className="rounded border-slate-600 text-teal-500"
                                        />
                                        Pilih semua di kolom ini ({manageableColUsers.length})
                                    </label>
                                )}
                            </div>

                            {/* Drop Hint */}
                            {isOver && (
                                <div className="mx-3 mt-3 px-3 py-2 rounded-xl border border-dashed border-teal-400 bg-teal-500/10 text-center text-[11px] font-semibold text-teal-300">
                                    Lepaskan di sini untuk memindahkan {draggingIds.length || 1} user ke{' '}
                                    {col.key === 'CUSTOMER' ? 'Customer' : col.key}
                                </div>
                            )}

                            {/* Operator List */}
                            <div className="p-3 space-y-2 max-h-[520px] overflow-y-auto flex-1">
                                {loading && colUsers.length === 0 ? (
                                    <div className="py-10 text-center text-xs text-slate-500">
                                        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-teal-400" />
                                        Memuat daftar operator...
                                    </div>
                                ) : colUsers.length === 0 ? (
                                    <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
                                        <Users className="w-5 h-5 mx-auto mb-1.5 opacity-40" />
                                        Tarik operator ke sini
                                    </div>
                                ) : (
                                    colUsers.map((u) => {
                                        const canMove = u.manageable !== false;
                                        const checked = selectedIds.has(u.id);
                                        const isDragging = draggingIds.includes(u.id);
                                        return (
                                            <div
                                                key={u.id}
                                                draggable={canMove}
                                                onDragStart={(e) => {
                                                    if (canMove) handleDragStart(e, u);
                                                }}
                                                onDragEnd={handleDragEnd}
                                                className={`group p-2.5 rounded-xl border transition ${
                                                    canMove
                                                        ? 'cursor-grab active:cursor-grabbing'
                                                        : 'opacity-75 cursor-default'
                                                } ${
                                                    isDragging
                                                        ? 'opacity-40 border-teal-500 bg-slate-800'
                                                        : checked
                                                          ? 'border-teal-500/70 bg-teal-950/30'
                                                          : 'border-slate-800 bg-slate-900/80 hover:border-slate-600'
                                                }`}
                                            >
                                                <div className="flex items-start gap-2">
                                                    {canMove ? (
                                                        <>
                                                            <input
                                                                type="checkbox"
                                                                checked={checked}
                                                                onChange={() => toggleSelect(u.id)}
                                                                className="mt-1 rounded border-slate-600 text-teal-500 cursor-pointer"
                                                                aria-label={`Pilih ${u.name}`}
                                                            />
                                                            <GripVertical className="w-4 h-4 text-slate-400 dark:text-slate-500 group-hover:text-slate-600 dark:group-hover:text-slate-300 mt-0.5 shrink-0" />
                                                        </>
                                                    ) : (
                                                        <span className="mt-0.5 text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 shrink-0">
                                                            Dilindungi
                                                        </span>
                                                    )}
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center justify-between gap-1">
                                                            <span className="text-xs font-bold text-white truncate">
                                                                {u.name}
                                                            </span>
                                                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono shrink-0">
                                                                {u.role_name}
                                                            </span>
                                                        </div>
                                                        <div className="text-[11px] text-slate-400 font-mono truncate">
                                                            @{u.username}
                                                            {u.employee_id ? ` · NIK ${u.employee_id}` : ''}
                                                        </div>
                                                        {col.key === 'CUSTOMER' && (
                                                            <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-950/60 border border-amber-800/60 text-[10px] font-semibold text-amber-300">
                                                                <MapPin className="w-2.5 h-2.5" />
                                                                {u.customer_working_area_name || 'Semua Area Customer'}
                                                            </div>
                                                        )}
                                                        {/* Quick 1-click Move Buttons (ideal for touchscreen / mobile) */}
                                                        {canMove && (
                                                            <div className="mt-2 flex flex-wrap gap-1">
                                                                {(['KIIC', 'GIIC', 'CUSTOMER'] as const)
                                                                    .filter((dest) => dest !== col.key)
                                                                    .map((dest) => (
                                                                        <button
                                                                            key={dest}
                                                                            type="button"
                                                                            disabled={moving}
                                                                            onClick={() =>
                                                                                void moveUsersToPlacement([u.id], dest)
                                                                            }
                                                                            className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold text-slate-300 hover:text-white border border-slate-700 transition"
                                                                        >
                                                                            → {dest === 'CUSTOMER' ? 'Customer' : dest}
                                                                        </button>
                                                                    ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};
