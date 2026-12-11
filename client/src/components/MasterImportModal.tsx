import React, { useState, useRef, useEffect } from 'react';
import { FileSpreadsheet, Download, Upload, RefreshCw, X } from 'lucide-react';
import { ApiError, apiRequest, downloadAuthenticatedFile } from '../utils/api';
import { generateUuid } from '../utils/browser';
import { useAuth } from '../context/AuthContext';
import { useDialogFocus } from '../hooks/useDialogFocus';

type MasterTarget = 'parts' | 'ng_types';

interface PreviewRow {
    row: number;
    action: 'create' | 'update' | 'invalid';
    input: Record<string, string>;
    errors: string[];
    warnings: string[];
}

interface PreviewResponse {
    target: MasterTarget;
    preview_token: string;
    warnings: string[];
    summary: { total: number; create: number; update: number; invalid: number };
    rows: PreviewRow[];
}

interface CommitResponse {
    operation_id: string;
    replayed?: boolean;
    target: MasterTarget;
    inserted: number;
    updated: number;
    message: string;
}

const readStorage = (key: string) => {
    try {
        return sessionStorage.getItem(key) || '';
    } catch {
        return '';
    }
};

const writeStorage = (key: string, val: string) => {
    try {
        if (val) sessionStorage.setItem(key, val);
        else sessionStorage.removeItem(key);
    } catch {
        /* ignore unavailable sessionStorage */
    }
};

const buttonClass =
    'inline-flex gap-2 items-center justify-center rounded-xl border border-slate-700 px-4 py-2.5 text-sm hover:border-teal-500 disabled:opacity-40 disabled:cursor-not-allowed';

export const MasterImportModal: React.FC<{
    defaultTarget?: MasterTarget;
    plant?: 'KIIC' | 'GIIC';
    onClose: () => void;
    onImported: (target: MasterTarget) => void;
}> = ({ defaultTarget = 'parts', plant: forcedPlant, onClose, onImported }) => {
    const { user } = useAuth();
    const [plant, setPlant] = useState<'KIIC' | 'GIIC'>(forcedPlant || (user?.plant === 'GIIC' ? 'GIIC' : 'KIIC'));
    const storageKey = `qgate_master_import_op:${user?.id || 0}:${plant}`;
    const [target, setTarget] = useState<MasterTarget>(defaultTarget);
    const [file, setFile] = useState<File | null>(null);
    const [preview, setPreview] = useState<PreviewResponse | null>(null);
    const [selected, setSelected] = useState<number[]>([]);
    const [result, setResult] = useState<CommitResponse | null>(null);
    const [error, setError] = useState('');
    const [recovery, setRecovery] = useState('');
    const [busy, setBusy] = useState(false);
    const [uncertain, setUncertain] = useState(false);
    const [operation, setOperation] = useState(() => readStorage(storageKey));

    const pending = useRef(false);
    const commitBody = useRef<string | null>(readStorage(`${storageKey}:payload`) || null);
    const dialogRef = useRef<HTMLDivElement>(null);
    useDialogFocus(dialogRef, onClose, busy);

    const clearOp = () => {
        writeStorage(storageKey, '');
        writeStorage(`${storageKey}:payload`, '');
        setOperation('');
        commitBody.current = null;
    };

    const checkStatus = async (opId: string) => {
        const res = await apiRequest<{
            status: string;
            receipt: { import_target: MasterTarget; inserted_count: number; updated_count: number } | null;
        }>(`/master/import/status/${opId}`);
        if (res.status === 'completed' && res.receipt) {
            const msg = `Operasi impor sebelumnya selesai: ${res.receipt.inserted_count} baru, ${res.receipt.updated_count} diperbarui.`;
            setRecovery(msg);
            setResult({
                operation_id: opId,
                replayed: true,
                target: res.receipt.import_target,
                inserted: res.receipt.inserted_count,
                updated: res.receipt.updated_count,
                message: msg,
            });
            setPreview(null);
            setSelected([]);
            setFile(null);
            setUncertain(false);
            clearOp();
            onImported(res.receipt.import_target);
            return true;
        }
        return false;
    };

    useEffect(() => {
        if (!operation) return;
        pending.current = true;
        setBusy(true);
        void checkStatus(operation)
            .then((done) => {
                if (!done && commitBody.current) {
                    setUncertain(true);
                    setRecovery('Status impor sebelumnya belum pasti. Periksa status atau coba ulang secara aman.');
                } else if (!done) {
                    clearOp();
                }
            })
            .catch((e: unknown) => {
                setUncertain(true);
                setError(e instanceof Error ? e.message : String(e));
            })
            .finally(() => {
                pending.current = false;
                setBusy(false);
            });
    }, []);

    const downloadTemplate = async () => {
        if (pending.current) return;
        pending.current = true;
        setBusy(true);
        setError('');
        try {
            const fallbackName =
                target === 'parts'
                    ? 'Template_Master_Part_QGate.xlsx'
                    : 'Template_Master_JenisNG_QGate.xlsx';
            await downloadAuthenticatedFile(`/master/import/template?target=${target}`, fallbackName);
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            pending.current = false;
            setBusy(false);
        }
    };

    const runPreview = async (e: React.FormEvent) => {
        e.preventDefault();
        if (pending.current || !file) return;
        if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > 5 * 1024 * 1024) {
            setError('Hanya file .xlsx maksimal 5 MB yang didukung.');
            return;
        }
        pending.current = true;
        setBusy(true);
        setError('');
        try {
            const formData = new FormData();
            formData.append('file', file);
            const data = await apiRequest<PreviewResponse>(`/master/import/preview?target=${target}&plant=${plant}`, {
                method: 'POST',
                body: formData,
            });
            setPreview(data);
            setSelected(data.rows.filter((r) => r.errors.length === 0).map((r) => r.row));
            setResult(null);
            commitBody.current = null;
            setOperation(generateUuid());
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            pending.current = false;
            setBusy(false);
        }
    };

    const runCommit = async () => {
        if (pending.current || (!commitBody.current && (!preview || !selected.length))) return;
        pending.current = true;
        setBusy(true);
        setError('');
        try {
            const id = operation || generateUuid();
            if (uncertain && (await checkStatus(id))) return;
            if (!commitBody.current) {
                commitBody.current = JSON.stringify({
                    preview_token: preview!.preview_token,
                    selected_rows: selected,
                    operation_id: id,
                    filename: file?.name,
                    plant,
                });
            }
            setOperation(id);
            writeStorage(storageKey, id);
            writeStorage(`${storageKey}:payload`, commitBody.current);
            const res = await apiRequest<CommitResponse>('/master/import/commit', {
                method: 'POST',
                body: commitBody.current,
            });
            setResult(res);
            setPreview(null);
            setUncertain(false);
            clearOp();
            onImported(res.target);
        } catch (e: unknown) {
            if (e instanceof ApiError && e.status < 500 && ![408, 429].includes(e.status)) {
                setUncertain(false);
                setPreview(null);
                setSelected([]);
                clearOp();
                setError(`${e.message} Tidak ada baris dari permintaan ini yang disimpan.`);
            } else {
                setUncertain(true);
                setError(
                    `${e instanceof Error ? e.message : String(e)} Status hasil belum pasti. Periksa status atau coba ulang secara aman.`
                );
            }
        } finally {
            pending.current = false;
            setBusy(false);
        }
    };

    const validRows = preview ? preview.rows.filter((r) => r.errors.length === 0) : [];

    return (
        <div
            ref={dialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="master-import-title"
            className="fixed inset-0 z-50 bg-black/80 p-3 md:p-6 flex items-start justify-center overflow-y-auto"
        >
            <section className="w-full max-w-5xl rounded-2xl border border-slate-700 bg-[#0f172a] my-4 shadow-2xl text-slate-200">
                <header className="flex justify-between items-center p-5 border-b border-slate-800">
                    <div className="flex gap-3 items-center">
                        <FileSpreadsheet className="text-teal-400" />
                        <div>
                            <h2 id="master-import-title" className="font-bold text-white text-lg">
                                Impor Data Master {plant} dari Excel
                            </h2>
                            <p className="text-xs text-slate-400 mt-1">
                                Plant aktif: <strong className="text-teal-300">{plant}</strong> &middot; Part yang diimpor otomatis menyiapkan folder video di <span className="font-mono">/videos</span>
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        aria-label="Tutup impor master"
                        disabled={busy}
                        onClick={onClose}
                        className="p-2 text-slate-400 hover:text-white"
                    >
                        <X />
                    </button>
                </header>

                <div className="p-5 space-y-5">
                    {error && (
                        <p role="alert" className="p-3 rounded-xl border border-rose-800 text-rose-300 bg-rose-950/20 text-sm">
                            {error}
                        </p>
                    )}
                    {recovery && (
                        <p role="status" className="p-3 rounded-xl border border-amber-800 text-amber-300 text-sm">
                            {recovery}
                        </p>
                    )}
                    {uncertain && !preview && (
                        <button type="button" className={buttonClass} disabled={busy} onClick={() => void runCommit()}>
                            Periksa status / coba ulang aman
                        </button>
                    )}

                    {!result && (
                        <>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap gap-2">
                                    {([
                                        ['parts', 'Master Part (DATABASE)'],
                                        ['ng_types', 'Master Jenis NG'],
                                    ] as const).map(([key, label]) => (
                                        <button
                                            key={key}
                                            type="button"
                                            disabled={busy || Boolean(preview)}
                                            onClick={() => {
                                                setTarget(key);
                                                setFile(null);
                                                setError('');
                                            }}
                                            className={`px-4 py-2 rounded-xl text-sm font-semibold border transition ${
                                                target === key
                                                    ? 'bg-teal-600 text-white border-teal-500'
                                                    : 'border-slate-700 text-slate-300 hover:border-teal-500'
                                            }`}
                                        >
                                            {label}
                                        </button>
                                    ))}
                                </div>
                                {!forcedPlant && (
                                    <div className="inline-flex rounded-xl border border-slate-700 overflow-hidden text-xs font-semibold">
                                        {(['KIIC', 'GIIC'] as const).map((p) => (
                                            <button
                                                key={p}
                                                type="button"
                                                disabled={busy || Boolean(preview)}
                                                onClick={() => setPlant(p)}
                                                className={`px-3 py-1.5 transition ${
                                                    plant === p ? 'bg-teal-600 text-white' : 'bg-slate-900 text-slate-300 hover:text-white'
                                                }`}
                                            >
                                                {p}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 flex flex-wrap gap-4 justify-between items-center">
                                <div>
                                    <h3 className="text-sm font-semibold text-white">1. Unduh template Excel</h3>
                                    <p className="text-xs text-slate-400 mt-1">
                                        {target === 'parts'
                                            ? 'Kolom mengikuti sheet DATABASE (CHECK AREA, PART NUMBER, MATERIAL DESCRIPTION, MODEL, CUSTOMER, UNIQUE CODE). Maks 5.000 baris.'
                                            : 'Kolom NG Type dan NG Group. Maks 5.000 baris.'}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    className={buttonClass}
                                    disabled={busy}
                                    onClick={() => void downloadTemplate()}
                                >
                                    <Download size={16} /> Unduh Template
                                </button>
                            </div>

                            <form onSubmit={runPreview} className="space-y-3">
                                <label className="block text-sm font-semibold">
                                    2. Pilih file .xlsx <span className="font-normal text-slate-400">(maksimal 5 MB)</span>
                                    <input
                                        aria-label="File Excel master"
                                        type="file"
                                        accept=".xlsx"
                                        disabled={busy || uncertain}
                                        className="block w-full mt-3 rounded-xl border border-dashed border-slate-600 p-5 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-teal-600 file:text-white file:px-3 file:py-2"
                                        onChange={(e) => {
                                            setFile(e.target.files?.[0] || null);
                                            setPreview(null);
                                            setError('');
                                        }}
                                    />
                                </label>
                                <button type="submit" disabled={!file || busy || uncertain} className={buttonClass}>
                                    {busy ? <RefreshCw size={16} className="animate-spin" /> : <Upload size={16} />}
                                    Pratinjau tanpa menyimpan
                                </button>
                            </form>
                        </>
                    )}

                    {preview && (
                        <section className="space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <h3 className="font-bold text-white">3. Hasil Pratinjau</h3>
                                <div className="flex flex-wrap gap-2 text-xs">
                                    <span className="px-2.5 py-1 rounded-full bg-slate-800 border border-slate-700">
                                        Total: {preview.summary.total}
                                    </span>
                                    <span className="px-2.5 py-1 rounded-full bg-emerald-950/60 text-emerald-300 border border-emerald-700">
                                        Baru: {preview.summary.create}
                                    </span>
                                    <span className="px-2.5 py-1 rounded-full bg-sky-950/60 text-sky-300 border border-sky-700">
                                        Perbarui: {preview.summary.update}
                                    </span>
                                    {preview.summary.invalid > 0 && (
                                        <span className="px-2.5 py-1 rounded-full bg-rose-950/60 text-rose-300 border border-rose-700">
                                            Error: {preview.summary.invalid}
                                        </span>
                                    )}
                                </div>
                            </div>

                            {preview.warnings.map((w) => (
                                <p key={w} role="status" className="text-amber-300 p-3 bg-amber-950/20 rounded-xl border border-amber-800 text-xs">
                                    {w}
                                </p>
                            ))}

                            <div tabIndex={0} role="region" aria-label="Tabel pratinjau master" className="overflow-auto max-h-80 border border-slate-700 rounded-xl">
                                <table className="w-full text-left text-xs">
                                    <thead className="bg-slate-900 sticky top-0 text-slate-400 uppercase">
                                        <tr>
                                            <th className="p-2.5">
                                                <input
                                                    type="checkbox"
                                                    aria-label="Pilih semua baris siap"
                                                    disabled={busy || uncertain || !validRows.length}
                                                    checked={validRows.length > 0 && selected.length === validRows.length}
                                                    onChange={() =>
                                                        setSelected(
                                                            selected.length === validRows.length
                                                                ? []
                                                                : validRows.map((r) => r.row)
                                                        )
                                                    }
                                                />
                                            </th>
                                            <th className="p-2.5">Baris</th>
                                            {preview.target === 'parts' ? (
                                                <>
                                                    <th className="p-2.5">Area</th>
                                                    <th className="p-2.5">Part Number</th>
                                                    <th className="p-2.5">Deskripsi &amp; Model</th>
                                                    <th className="p-2.5">Customer / Supplier</th>
                                                </>
                                            ) : (
                                                <>
                                                    <th className="p-2.5">NG Type</th>
                                                    <th className="p-2.5">NG Group</th>
                                                </>
                                            )}
                                            <th className="p-2.5">Aksi</th>
                                            <th className="p-2.5">Status</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {preview.rows.slice(0, 500).map((r) => (
                                            <tr key={r.row} className="border-t border-slate-800">
                                                <td className="p-2.5">
                                                    <input
                                                        type="checkbox"
                                                        aria-label={`Pilih baris ${r.row}`}
                                                        disabled={r.errors.length > 0 || busy || uncertain}
                                                        checked={selected.includes(r.row)}
                                                        onChange={() =>
                                                            setSelected((cur) =>
                                                                cur.includes(r.row)
                                                                    ? cur.filter((x) => x !== r.row)
                                                                    : [...cur, r.row]
                                                            )
                                                        }
                                                    />
                                                </td>
                                                <td className="p-2.5">{r.row}</td>
                                                {preview.target === 'parts' ? (
                                                    <>
                                                        <td className="p-2.5 font-mono">{r.input.check_area_code || '—'}</td>
                                                        <td className="p-2.5 font-mono text-white">{r.input.part_number || '—'}</td>
                                                        <td className="p-2.5">
                                                            <div>{r.input.material_description || '—'}</div>
                                                            <div className="text-slate-400">{r.input.model || '—'}</div>
                                                        </td>
                                                        <td className="p-2.5">
                                                            <div>{r.input.customer || '—'}</div>
                                                            <div className="text-slate-400">{r.input.supplier_name || '—'}</div>
                                                        </td>
                                                    </>
                                                ) : (
                                                    <>
                                                        <td className="p-2.5 text-white font-semibold">{r.input.name || '—'}</td>
                                                        <td className="p-2.5">{r.input.ng_group || '—'}</td>
                                                    </>
                                                )}
                                                <td className="p-2.5">
                                                    {r.action === 'create' && <span className="text-emerald-300">Baru</span>}
                                                    {r.action === 'update' && <span className="text-sky-300">Perbarui</span>}
                                                    {r.action === 'invalid' && <span className="text-rose-300">Gagal</span>}
                                                </td>
                                                <td className="p-2.5">
                                                    {r.errors.length ? (
                                                        <span className="text-rose-300">{r.errors.join(' ')}</span>
                                                    ) : r.warnings.length ? (
                                                        <span className="text-amber-300">{r.warnings.join(' ')}</span>
                                                    ) : (
                                                        <span className="text-teal-300">Siap</span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            {preview.rows.length > 500 && (
                                <p className="text-xs text-slate-400">
                                    Menampilkan 500 baris pertama dari {preview.rows.length} baris di pratinjau (seluruh baris siap tetap ikut terimpor).
                                </p>
                            )}

                            <div className="flex flex-wrap gap-3 justify-end">
                                <button
                                    type="button"
                                    className={buttonClass}
                                    disabled={busy || uncertain}
                                    onClick={() => {
                                        setPreview(null);
                                        setSelected([]);
                                        clearOp();
                                    }}
                                >
                                    Batal pratinjau
                                </button>
                                <button
                                    type="button"
                                    className={`${buttonClass} bg-teal-600 text-white border-teal-500`}
                                    disabled={busy || !selected.length}
                                    onClick={() => void runCommit()}
                                >
                                    {busy
                                        ? 'Memproses...'
                                        : uncertain
                                        ? 'Periksa status / coba ulang'
                                        : `Impor baris yang siap (${selected.length})`}
                                </button>
                            </div>
                        </section>
                    )}

                    {result && (
                        <section role="status" className="p-4 rounded-xl bg-emerald-950/30 border border-emerald-700 text-emerald-200 text-sm space-y-1">
                            <p className="font-semibold">{result.message}</p>
                            <p className="text-xs text-emerald-300">
                                Baru: {result.inserted} &bull; Diperbarui: {result.updated}
                            </p>
                        </section>
                    )}

                    <footer className="flex justify-end border-t border-slate-800 pt-4">
                        <button type="button" disabled={busy} className={buttonClass} onClick={onClose}>
                            Tutup
                        </button>
                    </footer>
                </div>
            </section>
        </div>
    );
};
