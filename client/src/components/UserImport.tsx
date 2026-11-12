import React, { useState, useRef, useEffect } from 'react';
import { FileSpreadsheet, Download, Upload, RefreshCw, X } from 'lucide-react';
import { ApiError, apiRequest, getToken } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import { useDialogFocus } from '../hooks/useDialogFocus';
interface Preview {
    preview_token: string;
    warnings: string[];
    rows: {
        row: number;
        input: {
            name: string;
            username: string;
            email?: string;
            role_name?: string;
            employee_id?: string;
            assigned_computer_code?: string;
            plant?: string;
        };
        errors: string[];
    }[];
}
interface Result {
    inserted: number;
    credentials: {
        username: string;
        temporary_password: string;
    }[];
    message: string;
}
const readOperation = (storageKey: string) => {
    try {
        return sessionStorage.getItem(storageKey) || '';
    }
    catch {
        return '';
    }
};
const storeOperation = (storageKey: string, value: string) => {
    try {
        if(value)
            sessionStorage.setItem(storageKey, value);
        else
            sessionStorage.removeItem(storageKey);
    }
    catch { /* State remains available for safe retries in this session. */ }
};
const button = 'inline-flex gap-2 items-center justify-center rounded-xl border border-slate-700 px-4 py-2.5 text-sm hover:border-teal-500 disabled:opacity-40 disabled:cursor-not-allowed';
export const UserImport: React.FC<{
    onClose: () => void;
    onImported: () => void;
}> = ({ onClose, onImported }) => {
    const { user } = useAuth();
    const storageKey = 'qgate_user_import_operation:' + user!.id;
    const saveOperation = (value: string) => storeOperation(storageKey, value);
    const [file, setFile] = useState<File | null>(null), [preview, setPreview] = useState<Preview | null>(null), [selected, setSelected] = useState<number[]>([]), [result, setResult] = useState<Result | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false), [operation, setOperation] = useState(() => readOperation(storageKey)), [recovery, setRecovery] = useState('');
    const pending = useRef(false), commitBody = useRef<string | null>(readOperation(storageKey + ':payload') || null);
    const dialogRef = useRef<HTMLDivElement>(null);
    useDialogFocus(dialogRef, onClose, busy);
    const clearOperation = () => { saveOperation(''); storeOperation(storageKey + ':payload', ''); setOperation(''); commitBody.current = null; };
    const status = async (id: string) => {
        const value = await apiRequest<{
            status: string;
            receipt: {
                inserted_count: number;
            } | null;
        }>('/users/import/status/' + id); if(value.status === 'completed') {
            const message = 'Operasi sebelumnya selesai: ' + value.receipt!.inserted_count + ' user. Password tidak ditampilkan ulang. Jika respons pertama hilang, hubungi administrator berizin user.manage untuk Reset Password.';
            setRecovery(message);
            setResult({ inserted: value.receipt!.inserted_count, credentials: [], message });
            setPreview(null); setSelected([]); setFile(null); clearOperation();
            setUncertain(false);
            onImported();
            return true;
        } return false;
    };
    useEffect(() => {
        if (operation) {
            pending.current = true; setBusy(true);
            void status(operation).then(completed => {
                if (!completed && commitBody.current) { setUncertain(true); setRecovery('Hasil operasi belum tercatat. Periksa status atau lanjutkan dengan identitas operasi yang sama.'); }
                else if (!completed) clearOperation();
            }).catch(e => { setUncertain(true); setError((e as Error).message); }).finally(() => { pending.current = false; setBusy(false); });
        }
    }, []);
    const download = async () => {
        if(pending.current)
            return; pending.current = true; setBusy(true); setError(''); try {
                const response = await fetch('/api/users/template', { headers: { Authorization: 'Bearer ' + getToken() } });
                if(!response.ok) {
                    const data = await response.json();
                    throw Error(data.message);
                }
                const url = URL.createObjectURL(await response.blob());
                const link = document.createElement('a');
                link.href = url;
                link.download = 'Template_User_QGate.xlsx';
                link.click();
                URL.revokeObjectURL(url);
            }
        catch(e) {
            setError((e as Error).message);
        }
        finally {
            pending.current = false;
            setBusy(false);
        }
    };
    const upload = async (e: React.FormEvent) => {
        e.preventDefault(); if(pending.current || !file)
            return; if(!file.name.toLowerCase().endsWith('.xlsx') || file.size > 5 * 1024 * 1024) {
                setError('Hanya file .xlsx maksimal 5 MB.');
                return;
            } pending.current = true; setBusy(true); setError(''); try {
                const data = new FormData();
                data.append('file', file);
                const value = await apiRequest<Preview>('/users/import/preview', { method: 'POST', body: data });
                setPreview(value);
                setSelected(value.rows.filter(r => !r.errors.length).map(r => r.row));
                setResult(null);
                commitBody.current = null;
                const id = crypto.randomUUID();
                setOperation(id);
            }
        catch(e) {
            setError((e as Error).message);
        }
        finally {
            pending.current = false;
            setBusy(false);
        }
    };
    const commit = async () => {
        if(pending.current || (!commitBody.current && (!preview || !selected.length)))
            return; pending.current = true; setBusy(true); setError(''); try {
                const id = operation || crypto.randomUUID();
                if(uncertain && await status(id))
                    return;
                if(!commitBody.current)
                    commitBody.current = JSON.stringify({ preview_token: preview!.preview_token, selected_rows: selected, operation_id: id, filename: file?.name });
                setOperation(id);
                saveOperation(id);
                storeOperation(storageKey + ':payload', commitBody.current);
                const value = await apiRequest<Result>('/users/import/commit', { method: 'POST', body: commitBody.current });
                setResult(value);
                setPreview(null);
                setUncertain(false);
                clearOperation();
                onImported();
            }
        catch(e) {
            if (e instanceof ApiError && e.status < 500 && ![408, 429].includes(e.status)) {
                setUncertain(false); setPreview(null); setSelected([]); clearOperation();
                setError(e.message + ' Perbaiki file lalu buat pratinjau baru. Tidak ada baris dari permintaan yang ditolak ini yang disimpan.');
            } else {
                setUncertain(true);
                setError((e as Error).message + ' Status hasil belum dipastikan. Periksa status atau coba kembali dengan identitas operasi yang sama.');
            }
        }
        finally {
            pending.current = false;
            setBusy(false);
        }
    };
    return <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="import-title" className="fixed inset-0 z-50 bg-black/80 p-3 md:p-6 flex items-start justify-center overflow-y-auto">
        <section className="w-full max-w-4xl rounded-2xl border border-slate-700 bg-[#0f172a] my-4 shadow-2xl">
            <header className="flex justify-between items-center p-5 border-b border-slate-800">
                <div className="flex gap-3 items-center">
                    <FileSpreadsheet className="text-teal-400" />
                    <div>
                        <h2 id="import-title" className="font-bold text-white text-lg">Impor user dari Excel</h2>
                        <p className="text-xs text-slate-400 mt-1">Template terbaru → pratinjau → impor baris siap</p>
                    </div>
                </div>
                <button aria-label="Tutup impor" disabled={busy} onClick={onClose} className="p-2 text-slate-400 hover:text-white">
                    <X />
                </button>
            </header>
            <div className="p-5 space-y-5">
                {error && <p role="alert" className="p-3 rounded-xl border border-rose-800 text-rose-300 bg-rose-950/20">{error}</p>}{recovery && <p role="status" className="p-3 rounded-xl border border-amber-800 text-amber-300">{recovery}</p>}
                {uncertain && !preview && <button type="button" className={button} disabled={busy} onClick={() => void commit()}>Periksa status / coba aman</button>}
                {!result && <>
                    <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 flex flex-wrap gap-4 justify-between items-center">
                        <div>
                            <h3 className="text-sm font-semibold text-white">1. Unduh template terbaru</h3>
                            <p className="text-xs text-slate-400 mt-1">Role aktif saat ini. Maksimal 2.000 baris. Password tidak ditulis di Excel.</p>
                        </div>
                        <button type="button" className={button} disabled={busy} onClick={() => void download()}>
                            <Download size={16} />Unduh Template</button>
                    </div>
                    <form onSubmit={upload} className="space-y-3">
                        <label className="block text-sm font-semibold">2. Pilih file .xlsx <span className="font-normal text-slate-400">(maksimal 5 MB)</span>
                            <input aria-label="File Excel user" type="file" accept=".xlsx" disabled={busy || uncertain} className="block w-full mt-3 rounded-xl border border-dashed border-slate-600 p-5 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-teal-600 file:text-white file:px-3 file:py-2" onChange={e => { setFile(e.target.files?.[0] || null); setPreview(null); setError(''); }} />
                        </label>
                        <button type="submit" disabled={!file || busy || uncertain} className={button}>{busy ? <RefreshCw size={16} className="animate-spin" /> : <Upload size={16} />}Pratinjau tanpa menyimpan</button>
                    </form>
                </>}
                {preview && <section className="space-y-3">
                    <h3 className="font-bold text-white">3. Periksa baris sebelum impor</h3>{preview.warnings.map(w => <p role="status" key={w} className="text-amber-300 p-3 bg-amber-950/20 rounded-xl border border-amber-800">{w}</p>)}<div tabIndex={0} role="region" aria-label="Hasil pratinjau impor" className="overflow-auto max-h-80 border border-slate-700 rounded-xl">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-slate-900 sticky top-0">
                                <tr>{['Pilih', 'Baris', 'Nama / Username', 'Role', 'Email', 'Employee ID', 'Workstation', 'Plant', 'Hasil'].map(h => <th className="p-3" key={h}>{h}</th>)}</tr>
                            </thead>
                            <tbody>{preview.rows.map(row => <tr className="border-t border-slate-800" key={row.row}>
                                <td className="p-3">
                                    <input aria-label={'Impor baris ' + row.row} type="checkbox" disabled={!!row.errors.length || busy || uncertain} checked={selected.includes(row.row)} onChange={() => setSelected(current => current.includes(row.row) ? current.filter(r => r !== row.row) : [...current, row.row])} />
                                </td>
                                <td className="p-3">{row.row}</td>
                                <td className="p-3">{row.input.name}<small className="block text-slate-400">{row.input.username}</small>
                                </td>
                                <td className="p-3">{row.input.role_name || '—'}</td><td className="p-3">{row.input.email || '—'}</td>
                                <td className="p-3">{row.input.employee_id || '—'}</td><td className="p-3">{row.input.assigned_computer_code || '—'}</td><td className="p-3">{row.input.plant || '—'}</td>
                                <td className={'p-3 ' + (row.errors.length ? 'text-rose-300' : 'text-teal-300')}>{row.errors.length ? row.errors.join(' ') : 'Siap'}</td>
                            </tr>)}</tbody>
                        </table>
                    </div>
                    <div className="flex flex-wrap gap-3 justify-end">
                        <button type="button" className={button} disabled={busy || uncertain} onClick={() => { setPreview(null); setSelected([]); clearOperation(); }}>Batal pratinjau</button>
                        <button type="button" className={button + ' bg-teal-600 text-white'} disabled={busy || !selected.length} onClick={() => void commit()}>{busy ? 'Memproses...' : uncertain ? 'Periksa status / coba aman' : 'Impor baris yang siap (' + selected.length + ')'}</button>
                    </div>
                </section>}
                {result && <section role="status" className="space-y-4">
                    <p className="text-teal-300">{result.message} Jumlah user: {result.inserted}.</p>{result.credentials.length > 0 && <>
                        <p className="text-amber-300 text-sm">Password sementara tampil sekali. Simpan dan sampaikan secara aman. User wajib mengganti password saat login pertama.</p>
                        <div className="overflow-x-auto rounded-xl border border-slate-700">
                            <table className="text-sm w-full">
                                <thead>
                                    <tr>
                                        <th className="p-3 text-left">Username</th>
                                        <th className="p-3 text-left">Password sementara</th>
                                    </tr>
                                </thead>
                                <tbody>{result.credentials.map(row => <tr key={row.username} className="border-t border-slate-800">
                                    <td className="p-3 font-mono">{row.username}</td>
                                    <td className="p-3 font-mono select-all break-all">{row.temporary_password}</td>
                                </tr>)}</tbody>
                            </table>
                        </div>
                    </>}</section>}
                <footer className="flex justify-end border-t border-slate-800 pt-4">
                    <button type="button" disabled={busy} className={button} onClick={onClose}>Tutup</button>
                </footer>
            </div>
        </section>
    </div>;
};
