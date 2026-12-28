import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    AlertCircle,
    ArrowRight,
    CheckCircle2,
    GitBranch,
    Loader2,
    Plus,
    RefreshCw,
    Trash2,
    Truck,
    X,
} from 'lucide-react';
import { apiRequest } from '../utils/api';
import { toFriendlyErrorMessage } from '../utils/friendlyError';

interface ChainStageMetric {
    stage_order: number;
    stage_label: string;
    areas: Array<{
        working_area_id: number;
        working_area_code: string;
        working_area_name: string;
        area_type: 'internal' | 'external';
    }>;
    total_checked: number;
    total_ok: number;
    total_ng: number;
    passed_qty: number;
    detection_ng_rate: number | null;
    fpy: number | null;
    true_origin_ng: number;
    on_site_ng: number;
    escaped_ng: number;
    true_origin_rate: number | null;
    escape_rate: number | null;
    is_active_stage: boolean;
}

interface ChainEscapeLink {
    from_stage_order: number;
    to_stage_order: number;
    from_area_id: number;
    from_area_name: string;
    to_area_id: number;
    to_area_name: string;
    escaped_qty: number;
    escape_rate: number | null;
}

interface ChainResponse {
    filters: {
        active_template_id: number | null;
        basis: 'check_date' | 'production_lot';
        include_legacy: boolean;
    };
    capabilities?: {
        can_create_delivery: boolean;
        can_delete_delivery: boolean;
    };
    templates: Array<{ id: number; name: string; plant: string; linked_parts_count: number }>;
    kpis: {
        rty: number | null;
        rty_pct: number | null;
        end_to_end_first_pass_ng_rate: number | null;
        active_stages_count: number;
        final_scrap_ng_rate: number | null;
        initial_input_qty: number;
        total_final_scrap_qty: number;
        scrap_reports_qty: number;
        defect_scrap_qty: number;
        customer_claim_qty: number;
        customer_ppm: number | null;
        total_delivery_qty: number;
        total_escape_qty: number;
        legacy_unmapped_ng_qty: number;
    };
    stages: ChainStageMetric[];
    by_qgate: Array<{
        qgate_id: number | null;
        qgate_name: string;
        working_area_name: string;
        total_checked: number;
        total_ok: number;
        total_ng: number;
        detection_ng_rate: number | null;
    }>;
    by_origin_area: Array<{
        origin_area_id: number | null;
        origin_area_name: string;
        is_legacy: boolean;
        area_checked_qty: number;
        on_site_ng: number;
        escaped_ng: number;
        total_true_ng: number;
        true_origin_rate: number | null;
        escape_rate: number | null;
    }>;
    escape_links: ChainEscapeLink[];
    cross_tab: {
        columns: Array<{
            working_area_id: number;
            working_area_name: string;
            stage_order: number | null;
            area_type: 'internal' | 'external';
        }>;
        rows: Array<{
            origin_area_id: number | null;
            origin_area_name: string;
            is_legacy: boolean;
            total_ng: number;
            on_site_ng: number;
            escaped_ng: number;
            cells: Array<{
                detection_area_id: number;
                qty: number;
                cell_type: 'on_site' | 'escape' | 'upstream' | 'legacy';
            }>;
        }>;
    };
}

interface DeliveryLogItem {
    id: number;
    plant: string;
    delivery_date: string;
    customer: string;
    part_number: string;
    qty_delivery: number;
    qty_claim: number;
    do_number: string;
    notes: string;
    created_by_name: string;
}

export interface QGateChainPanelProps {
    plant: string;
    from: string;
    to: string;
    allDates: boolean;
    partQ?: string;
    customerQ?: string;
    shiftId?: string;
    sourceType?: 'all' | 'form' | 'excel_import';
    checkCategory?: 'all' | 'initial' | 'recheck';
    inspectionTypeId?: string;
    ngTypeId?: string;
}

function fmtPct(v: number | null): string {
    return v === null || !Number.isFinite(v) ? '—' : `${v.toFixed(2)}%`;
}

export const QGateChainPanel: React.FC<QGateChainPanelProps> = ({
    plant,
    from,
    to,
    allDates,
    partQ = '',
    customerQ = '',
    shiftId = '',
    sourceType = 'all',
    checkCategory = 'all',
    inspectionTypeId = '',
    ngTypeId = '',
}) => {
    const [data, setData] = useState<ChainResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [templateId, setTemplateId] = useState<string>('');
    const [basis, setBasis] = useState<'check_date' | 'production_lot'>('check_date');
    const [lotNo, setLotNo] = useState('');
    const [includeLegacy, setIncludeLegacy] = useState(true);
    const reqSeqRef = useRef(0);

    // Reset selected template when plant changes so a KIIC template ID is never sent for GIIC
    useEffect(() => {
        setTemplateId('');
    }, [plant]);

    // Customer Delivery / Claim modal state
    const [deliveryOpen, setDeliveryOpen] = useState(false);
    const [deliveryLogs, setDeliveryLogs] = useState<DeliveryLogItem[]>([]);
    const [delCustomer, setDelCustomer] = useState('');
    const [delPartNumber, setDelPartNumber] = useState('');
    const [delQty, setDelQty] = useState('');
    const [delClaim, setDelClaim] = useState('0');
    const [delDate, setDelDate] = useState(() =>
        new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
    );
    const [delDo, setDelDo] = useState('');
    const [savingDel, setSavingDel] = useState(false);
    const [delMsg, setDelMsg] = useState('');
    const [delMsgIsError, setDelMsgIsError] = useState(false);

    const canCreateDelivery = Boolean(data?.capabilities?.can_create_delivery);
    const canDeleteDelivery = Boolean(data?.capabilities?.can_delete_delivery);

    const loadChain = useCallback(async () => {
        const seq = ++reqSeqRef.current;
        setLoading(true);
        setError('');
        try {
            const params = new URLSearchParams();
            if (plant && plant !== 'all') params.set('plant', plant);
            if (allDates) {
                params.set('all_dates', 'true');
            } else {
                if (from) params.set('from', from);
                if (to) params.set('to', to);
            }
            if (partQ.trim()) params.set('part_q', partQ.trim());
            if (customerQ.trim()) params.set('customer', customerQ.trim());
            if (shiftId) params.set('shift_id', shiftId);
            if (sourceType && sourceType !== 'all') params.set('source_type', sourceType);
            if (checkCategory && checkCategory !== 'all') params.set('check_category', checkCategory);
            if (inspectionTypeId) params.set('inspection_type_id', inspectionTypeId);
            if (ngTypeId) params.set('ng_type_id', ngTypeId);
            if (templateId) params.set('flow_template_id', templateId);
            params.set('basis', basis);
            if (lotNo.trim()) params.set('lot_no', lotNo.trim());
            params.set('include_legacy', includeLegacy ? 'true' : 'false');

            const res = await apiRequest<ChainResponse>(`/inspection-dashboard/chain?${params.toString()}`);
            if (seq !== reqSeqRef.current) return;
            setData(res);
        } catch (err) {
            if (seq !== reqSeqRef.current) return;
            setError(toFriendlyErrorMessage(err));
        } finally {
            if (seq === reqSeqRef.current) {
                setLoading(false);
            }
        }
    }, [
        plant,
        from,
        to,
        allDates,
        partQ,
        customerQ,
        shiftId,
        sourceType,
        checkCategory,
        inspectionTypeId,
        ngTypeId,
        templateId,
        basis,
        lotNo,
        includeLegacy,
    ]);

    useEffect(() => {
        const t = window.setTimeout(() => void loadChain(), 150);
        return () => window.clearTimeout(t);
    }, [loadChain]);

    const loadDeliveries = useCallback(async () => {
        try {
            const params = new URLSearchParams();
            if (plant && plant !== 'all') params.set('plant', plant);
            if (!allDates) {
                if (from) params.set('from', from);
                if (to) params.set('to', to);
            }
            const res = await apiRequest<{ items: DeliveryLogItem[] }>(
                `/inspection-dashboard/customer-delivery?${params.toString()}`
            );
            setDeliveryLogs(res.items || []);
        } catch {
            /* ignore */
        }
    }, [plant, from, to, allDates]);

    const handleOpenDelivery = () => {
        setDeliveryOpen(true);
        setDelMsg('');
        setDelMsgIsError(false);
        void loadDeliveries();
    };

    const handleSaveDelivery = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!canCreateDelivery) return;
        setSavingDel(true);
        setDelMsg('');
        setDelMsgIsError(false);
        try {
            await apiRequest('/inspection-dashboard/customer-delivery', {
                method: 'POST',
                body: JSON.stringify({
                    plant: plant === 'GIIC' || plant === 'CUSTOMER' ? plant : 'KIIC',
                    delivery_date: delDate,
                    customer: delCustomer.trim(),
                    part_number: delPartNumber.trim(),
                    qty_delivery: Number(delQty || 0),
                    qty_claim: Number(delClaim || 0),
                    do_number: delDo.trim(),
                }),
            });
            setDelCustomer('');
            setDelPartNumber('');
            setDelQty('');
            setDelClaim('0');
            setDelDo('');
            setDelMsgIsError(false);
            setDelMsg('Data Qty Delivery & Claim berhasil disimpan.');
            await Promise.all([loadDeliveries(), loadChain()]);
        } catch (err) {
            setDelMsgIsError(true);
            setDelMsg(toFriendlyErrorMessage(err));
        } finally {
            setSavingDel(false);
        }
    };

    const handleDeleteDelivery = async (id: number) => {
        if (!canDeleteDelivery) return;
        setDelMsg('');
        setDelMsgIsError(false);
        try {
            await apiRequest(`/inspection-dashboard/customer-delivery/${id}`, { method: 'DELETE' });
            await Promise.all([loadDeliveries(), loadChain()]);
        } catch (err) {
            setDelMsgIsError(true);
            setDelMsg(toFriendlyErrorMessage(err));
        }
    };

    return (
        <section className="space-y-5 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/70 md:p-5">
            {/* Header + Chain Controls */}
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-teal-500/30 bg-teal-500/15 text-teal-600 dark:text-teal-400">
                        <GitBranch className="h-5 w-5" />
                    </div>
                    <div>
                        <h2 className="text-base font-bold text-slate-900 dark:text-white">
                            Q-Gate Chain Analytics (Detection · Origin · Escape · RTY · PPM)
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                            Menghubungkan rantai kualitas dari hulu (Injection/Incoming) sampai Customer tanpa double-counting rework.
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <select
                        value={templateId}
                        onChange={(e) => setTemplateId(e.target.value)}
                        aria-label="Pilih Template Alur Q-Gate"
                        className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                        <option value="">Template Otomatis / Default</option>
                        {(data?.templates || []).map((t) => (
                            <option key={t.id} value={String(t.id)}>
                                {plant === 'all' ? `[${t.plant}] ` : ''}
                                {t.name} ({t.linked_parts_count} part)
                            </option>
                        ))}
                    </select>

                    <select
                        value={basis}
                        onChange={(e) => setBasis(e.target.value as 'check_date' | 'production_lot')}
                        aria-label="Basis Perhitungan"
                        className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                        <option value="check_date">Basis: Tanggal Cek</option>
                        <option value="production_lot">Basis: Lot / Kanban / DO</option>
                    </select>

                    {basis === 'production_lot' && (
                        <input
                            type="text"
                            value={lotNo}
                            onChange={(e) => setLotNo(e.target.value)}
                            placeholder="Filter Lot / Kanban / DO..."
                            className="w-40 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                        />
                    )}

                    <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
                        <input
                            type="checkbox"
                            className="accent-teal-500"
                            checked={includeLegacy}
                            onChange={(e) => setIncludeLegacy(e.target.checked)}
                        />
                        Data Legacy
                    </label>

                    <button
                        type="button"
                        onClick={handleOpenDelivery}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/35 bg-indigo-500/10 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-500/20 dark:text-indigo-300"
                    >
                        <Truck className="h-3.5 w-3.5" />
                        Delivery &amp; Claim (PPM)
                    </button>

                    <button
                        type="button"
                        onClick={() => void loadChain()}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                        <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                    </button>
                </div>
            </div>

            {error && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            {loading && !data ? (
                <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
                    <Loader2 className="h-5 w-5 animate-spin text-teal-600" />
                    Menghitung metrik Q-Gate Chain...
                </div>
            ) : data ? (
                <div className="space-y-5">
                    {/* 5 Core Chain KPI Cards */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
                        <div className="rounded-xl border border-teal-500/30 bg-teal-50/50 p-3.5 dark:bg-teal-950/25">
                            <div className="text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                                End-to-End First-Pass NG (RTY)
                            </div>
                            <div className="mt-1 text-2xl font-bold tabular-nums text-teal-800 dark:text-teal-200">
                                {fmtPct(data.kpis.end_to_end_first_pass_ng_rate)}
                            </div>
                            <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                                RTY: <strong>{fmtPct(data.kpis.rty_pct)}</strong> ({data.kpis.active_stages_count} tahap aktif)
                            </div>
                        </div>

                        <div className="rounded-xl border border-rose-500/30 bg-rose-50/50 p-3.5 dark:bg-rose-950/25">
                            <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                                Final Scrap NG Rate
                            </div>
                            <div className="mt-1 text-2xl font-bold tabular-nums text-rose-700 dark:text-rose-300">
                                {fmtPct(data.kpis.final_scrap_ng_rate)}
                            </div>
                            <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                                {data.kpis.total_final_scrap_qty.toLocaleString('id-ID')} pcs / {data.kpis.initial_input_qty.toLocaleString('id-ID')} input awal
                            </div>
                        </div>

                        <div className="rounded-xl border border-indigo-500/30 bg-indigo-50/50 p-3.5 dark:bg-indigo-950/25">
                            <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                                Customer PPM
                            </div>
                            <div className="mt-1 text-2xl font-bold tabular-nums text-indigo-700 dark:text-indigo-300">
                                {data.kpis.customer_ppm !== null
                                    ? `${data.kpis.customer_ppm.toLocaleString('id-ID')} PPM`
                                    : '—'}
                            </div>
                            <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                                Claim: {data.kpis.customer_claim_qty.toLocaleString('id-ID')} / Deliv: {data.kpis.total_delivery_qty.toLocaleString('id-ID')}
                            </div>
                        </div>

                        <div className="rounded-xl border border-amber-500/30 bg-amber-50/50 p-3.5 dark:bg-amber-950/25">
                            <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                                Total Escape / Outflow NG
                            </div>
                            <div className="mt-1 text-2xl font-bold tabular-nums text-amber-800 dark:text-amber-300">
                                {data.kpis.total_escape_qty.toLocaleString('id-ID')}{' '}
                                <span className="text-xs font-semibold">pcs</span>
                            </div>
                            <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                                Lolos ke gate hilir / Customer
                            </div>
                        </div>

                        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-700 dark:bg-slate-800/50">
                            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                Sumber Scrap &amp; Legacy
                            </div>
                            <div className="mt-1 text-xs text-slate-700 dark:text-slate-200 space-y-0.5 tabular-nums">
                                <div>Menu Scrap: <strong>{data.kpis.scrap_reports_qty.toLocaleString('id-ID')}</strong> pcs</div>
                                <div>Defect Scrap: <strong>{data.kpis.defect_scrap_qty.toLocaleString('id-ID')}</strong> pcs</div>
                                <div className="text-slate-500 dark:text-slate-400">
                                    Legacy Unmapped: {data.kpis.legacy_unmapped_ng_qty.toLocaleString('id-ID')} pcs
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Live Q-Gate Chain Flow Diagram */}
                    {data.stages.length > 0 && (
                        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-teal-300">
                                    Diagram Alur Q-Gate Chain (Live Data)
                                </h3>
                                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Tahap abu-abu dilewati (0 qty) tidak merusak perhitungan RTY.
                                </span>
                            </div>

                            <div className="flex items-stretch gap-2 overflow-x-auto pb-2">
                                {data.stages.map((st, idx) => {
                                    const nextStage = data.stages[idx + 1];
                                    const stageEscapeOut = nextStage
                                        ? data.escape_links
                                              .filter(
                                                  (l) =>
                                                      l.from_stage_order === st.stage_order &&
                                                      l.to_stage_order >= nextStage.stage_order
                                              )
                                              .reduce((s, l) => s + l.escaped_qty, 0)
                                        : 0;
                                    return (
                                        <React.Fragment key={st.stage_order}>
                                            <div
                                                className={`min-w-[205px] shrink-0 rounded-xl border p-3.5 transition ${
                                                    st.is_active_stage
                                                        ? 'border-teal-500/40 bg-white shadow-xs dark:bg-slate-900'
                                                        : 'border-dashed border-slate-300 bg-slate-100/60 opacity-70 dark:border-slate-700 dark:bg-slate-900/40'
                                                }`}
                                            >
                                                <div className="flex items-center justify-between text-[10px] font-bold uppercase">
                                                    <span className="text-teal-600 dark:text-teal-400">
                                                        Tahap {st.stage_order}
                                                    </span>
                                                    <span className="tabular-nums text-slate-500">
                                                        {st.total_checked.toLocaleString('id-ID')} cek
                                                    </span>
                                                </div>
                                                <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">
                                                    {st.stage_label}
                                                </div>
                                                <div className="mt-1 truncate text-[10px] text-slate-500 dark:text-slate-400">
                                                    {st.areas.map((a) => a.working_area_name).join(' / ')}
                                                </div>

                                                <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-[11px] tabular-nums">
                                                    <div className="rounded-lg bg-slate-100 px-2 py-1 dark:bg-slate-800">
                                                        <div className="text-[9px] text-slate-500">Detection NG</div>
                                                        <div className="font-bold text-slate-900 dark:text-white">
                                                            {fmtPct(st.detection_ng_rate)}
                                                        </div>
                                                    </div>
                                                    <div className="rounded-lg bg-slate-100 px-2 py-1 dark:bg-slate-800">
                                                        <div className="text-[9px] text-slate-500">True Origin</div>
                                                        <div className="font-bold text-amber-700 dark:text-amber-300">
                                                            {fmtPct(st.true_origin_rate)}
                                                        </div>
                                                    </div>
                                                    <div className="rounded-lg bg-emerald-500/10 px-2 py-1">
                                                        <div className="text-[9px] text-emerald-700 dark:text-emerald-400">FPY</div>
                                                        <div className="font-bold text-emerald-700 dark:text-emerald-300">
                                                            {st.fpy !== null ? `${(st.fpy * 100).toFixed(2)}%` : '—'}
                                                        </div>
                                                    </div>
                                                    <div className="rounded-lg bg-rose-500/10 px-2 py-1">
                                                        <div className="text-[9px] text-rose-700 dark:text-rose-400">Escape</div>
                                                        <div className="font-bold text-rose-700 dark:text-rose-300">
                                                            {fmtPct(st.escape_rate)}
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>

                                            {idx < data.stages.length - 1 && (
                                                <div className="flex shrink-0 flex-col items-center justify-center gap-1 px-1">
                                                    <ArrowRight
                                                        className={`h-5 w-5 ${
                                                            stageEscapeOut > 0
                                                                ? 'text-rose-500'
                                                                : 'text-teal-500/70'
                                                        }`}
                                                    />
                                                    {stageEscapeOut > 0 && (
                                                        <span
                                                            title={`${stageEscapeOut} pcs NG asal Tahap ${st.stage_order} lolos ke hilir`}
                                                            className="rounded-md border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-rose-700 dark:text-rose-300"
                                                        >
                                                            {stageEscapeOut} esc
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                        </React.Fragment>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* Cross-Tab Matrix: Origin Area x Detection Gate */}
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
                            <div>
                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-white">
                                    Matriks Cross-Tab (Origin Area × Detection Area)
                                </h3>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Baris = Area Asal Terjadinya NG · Kolom = Area/Gate Tempat NG Ditemukan · Sel Merah = Lolos (Escape).
                                </p>
                            </div>
                            <div className="flex items-center gap-3 text-[10px] font-semibold">
                                <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-300">
                                    <span className="h-2.5 w-2.5 rounded-xs bg-teal-500/30 border border-teal-500" />
                                    On-Site
                                </span>
                                <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-300">
                                    <span className="h-2.5 w-2.5 rounded-xs bg-rose-500/30 border border-rose-500" />
                                    Escape / Lolos
                                </span>
                            </div>
                        </div>

                        {data.cross_tab.rows.length === 0 || data.cross_tab.columns.length === 0 ? (
                            <p className="px-4 py-8 text-center text-xs text-slate-500">
                                Belum ada data NG pada filter ini.
                            </p>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs tabular-nums">
                                    <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                                        <tr>
                                            <th className="px-3 py-2.5 font-bold">Origin Area \ Detection</th>
                                            {data.cross_tab.columns.map((col) => (
                                                <th key={col.working_area_id} className="px-2.5 py-2.5 text-right font-semibold">
                                                    {col.working_area_name}
                                                </th>
                                            ))}
                                            <th className="px-3 py-2.5 text-right font-bold">Total NG</th>
                                            <th className="px-3 py-2.5 text-right font-bold text-rose-600 dark:text-rose-400">
                                                Escaped
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {data.cross_tab.rows.map((row) => (
                                            <tr
                                                key={row.is_legacy ? 'legacy' : String(row.origin_area_id)}
                                                className={row.is_legacy ? 'bg-slate-50/60 dark:bg-slate-900/40' : ''}
                                            >
                                                <td className="whitespace-nowrap px-3 py-2 font-semibold text-slate-800 dark:text-slate-200">
                                                    {row.origin_area_name}
                                                </td>
                                                {row.cells.map((cell) => {
                                                    const isEsc = cell.qty > 0 && cell.cell_type === 'escape';
                                                    const isOnSite = cell.qty > 0 && cell.cell_type === 'on_site';
                                                    return (
                                                        <td
                                                            key={cell.detection_area_id}
                                                            className={`px-2.5 py-2 text-right font-medium ${
                                                                isEsc
                                                                    ? 'bg-rose-500/15 font-bold text-rose-700 dark:text-rose-300'
                                                                    : isOnSite
                                                                      ? 'bg-teal-500/10 font-semibold text-teal-700 dark:text-teal-300'
                                                                      : 'text-slate-400 dark:text-slate-600'
                                                            }`}
                                                        >
                                                            {cell.qty > 0 ? cell.qty.toLocaleString('id-ID') : '·'}
                                                        </td>
                                                    );
                                                })}
                                                <td className="px-3 py-2 text-right font-bold text-slate-900 dark:text-white">
                                                    {row.total_ng.toLocaleString('id-ID')}
                                                </td>
                                                <td className="px-3 py-2 text-right font-bold text-rose-600 dark:text-rose-400">
                                                    {row.escaped_ng > 0 ? row.escaped_ng.toLocaleString('id-ID') : '0'}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>

                    {/* Detection per Q-Gate & True Origin Summary */}
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                            <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-bold text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-white">
                                Detection Rate per Q-Gate / Location
                            </div>
                            <div className="max-h-60 overflow-y-auto">
                                <table className="w-full text-left text-xs tabular-nums">
                                    <thead className="border-b border-slate-100 text-[10px] uppercase text-slate-500 dark:border-slate-800">
                                        <tr>
                                            <th className="px-3 py-2">Q-Gate / Location</th>
                                            <th className="px-3 py-2 text-right">Cek</th>
                                            <th className="px-3 py-2 text-right">NG</th>
                                            <th className="px-3 py-2 text-right">Detection %</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {data.by_qgate.map((q, i) => (
                                            <tr key={`${q.qgate_id ?? 'n'}-${i}`}>
                                                <td className="px-3 py-2">
                                                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                                                        {q.qgate_name}
                                                    </div>
                                                    <div className="text-[10px] text-slate-500">{q.working_area_name}</div>
                                                </td>
                                                <td className="px-3 py-2 text-right">{q.total_checked.toLocaleString('id-ID')}</td>
                                                <td className="px-3 py-2 text-right font-semibold text-rose-600 dark:text-rose-400">
                                                    {q.total_ng.toLocaleString('id-ID')}
                                                </td>
                                                <td className="px-3 py-2 text-right font-bold">{fmtPct(q.detection_ng_rate)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                            <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-bold text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-white">
                                True Occurrence &amp; Escape Rate per Origin Area
                            </div>
                            <div className="max-h-60 overflow-y-auto">
                                <table className="w-full text-left text-xs tabular-nums">
                                    <thead className="border-b border-slate-100 text-[10px] uppercase text-slate-500 dark:border-slate-800">
                                        <tr>
                                            <th className="px-3 py-2">Origin Area</th>
                                            <th className="px-3 py-2 text-right">On-Site</th>
                                            <th className="px-3 py-2 text-right">Escape</th>
                                            <th className="px-3 py-2 text-right">Origin %</th>
                                            <th className="px-3 py-2 text-right">Escape %</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {data.by_origin_area.map((o, i) => (
                                            <tr key={`${o.origin_area_id ?? 'leg'}-${i}`}>
                                                <td className="px-3 py-2 font-semibold text-slate-800 dark:text-slate-200">
                                                    {o.origin_area_name}
                                                </td>
                                                <td className="px-3 py-2 text-right">{o.on_site_ng.toLocaleString('id-ID')}</td>
                                                <td className="px-3 py-2 text-right font-semibold text-rose-600 dark:text-rose-400">
                                                    {o.escaped_ng.toLocaleString('id-ID')}
                                                </td>
                                                <td className="px-3 py-2 text-right font-bold text-amber-700 dark:text-amber-300">
                                                    {fmtPct(o.true_origin_rate)}
                                                </td>
                                                <td className="px-3 py-2 text-right font-bold text-rose-600 dark:text-rose-400">
                                                    {fmtPct(o.escape_rate)}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                </div>
            ) : null}

            {/* Modal: Input Qty Delivery & Customer Claim (Customer PPM) */}
            {deliveryOpen && (
                <div
                    role="dialog"
                    aria-modal="true"
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
                >
                    <div className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
                        <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                            <div className="flex items-center gap-2">
                                <Truck className="h-5 w-5 text-indigo-500" />
                                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                                    Input Qty Delivery &amp; Customer Claim (Customer PPM)
                                </h3>
                            </div>
                            <button type="button" onClick={() => setDeliveryOpen(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-white">
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        {canCreateDelivery ? (
                            <form onSubmit={handleSaveDelivery} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                                <input
                                    type="date"
                                    required
                                    value={delDate}
                                    onChange={(e) => setDelDate(e.target.value)}
                                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                                />
                                <input
                                    type="text"
                                    required
                                    value={delCustomer}
                                    onChange={(e) => setDelCustomer(e.target.value)}
                                    placeholder="Customer (mis. MMKI / ADM) *"
                                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                                />
                                <input
                                    type="text"
                                    value={delPartNumber}
                                    onChange={(e) => setDelPartNumber(e.target.value)}
                                    placeholder="Part Number (opsional)"
                                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                                />
                                <input
                                    type="number"
                                    min={0}
                                    required
                                    value={delQty}
                                    onChange={(e) => setDelQty(e.target.value)}
                                    placeholder="Qty Delivery (pcs) *"
                                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                                />
                                <input
                                    type="number"
                                    min={0}
                                    value={delClaim}
                                    onChange={(e) => setDelClaim(e.target.value)}
                                    placeholder="Qty Claim Customer (pcs)"
                                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                                />
                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        value={delDo}
                                        onChange={(e) => setDelDo(e.target.value)}
                                        placeholder="No. DO (opsional)"
                                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                                    />
                                    <button
                                        type="submit"
                                        disabled={savingDel}
                                        className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
                                    >
                                        {savingDel ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                                        Simpan
                                    </button>
                                </div>
                            </form>
                        ) : (
                            <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                                Mode baca saja: role Anda belum memiliki izin <code>qgate_chain.create</code> untuk menambah log Delivery &amp; Claim.
                            </p>
                        )}

                        {delMsg && (
                            <div
                                className={`mt-2 flex items-center gap-1.5 text-xs ${
                                    delMsgIsError
                                        ? 'text-rose-600 dark:text-rose-300'
                                        : 'text-teal-600 dark:text-teal-300'
                                }`}
                            >
                                {delMsgIsError ? (
                                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                                ) : (
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                )}
                                <span>{delMsg}</span>
                            </div>
                        )}

                        <div className="mt-4 flex-1 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800">
                            <table className="w-full text-left text-xs tabular-nums">
                                <thead className="sticky top-0 bg-slate-50 text-[10px] uppercase text-slate-500 dark:bg-slate-950">
                                    <tr>
                                        <th className="px-3 py-2">Tanggal</th>
                                        <th className="px-3 py-2">Customer / Part</th>
                                        <th className="px-3 py-2 text-right">Delivery</th>
                                        <th className="px-3 py-2 text-right">Claim</th>
                                        <th className="px-3 py-2 text-right">Aksi</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {deliveryLogs.length === 0 ? (
                                        <tr>
                                            <td colSpan={5} className="px-3 py-6 text-center text-slate-400">
                                                Belum ada catatan Qty Delivery pada periode ini.
                                            </td>
                                        </tr>
                                    ) : (
                                        deliveryLogs.map((log) => (
                                            <tr key={log.id}>
                                                <td className="px-3 py-2">{log.delivery_date}</td>
                                                <td className="px-3 py-2">
                                                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                                                        {log.customer}
                                                    </div>
                                                    <div className="text-[10px] text-slate-500">
                                                        {[log.part_number, log.do_number].filter(Boolean).join(' • ') || '-'}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-2 text-right font-semibold">
                                                    {log.qty_delivery.toLocaleString('id-ID')}
                                                </td>
                                                <td className="px-3 py-2 text-right font-semibold text-rose-600 dark:text-rose-400">
                                                    {log.qty_claim.toLocaleString('id-ID')}
                                                </td>
                                                <td className="px-3 py-2 text-right">
                                                    {canDeleteDelivery ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => void handleDeleteDelivery(log.id)}
                                                            className="rounded p-1 text-rose-500 hover:bg-rose-500/10"
                                                            title="Hapus"
                                                        >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                        </button>
                                                    ) : (
                                                        <span className="text-slate-400">—</span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}
        </section>
    );
};
