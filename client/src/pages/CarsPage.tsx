import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FolderUp,
  LayoutTemplate,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  apiRequest,
  buildClientHeaders,
  downloadAuthenticatedFile,
  resolveApiUrl,
  saveOrDownloadBlob,
} from '../utils/api';
import {
  CarsTemplateBuilder,
  CarsTemplateRecord,
  CarsTemplateType,
  TemplateFieldDef,
} from '../components/CarsTemplateBuilder';
import { hapticSuccess, hapticTap } from '../utils/haptics';

interface CarsReportRecord {
  id: number;
  report_number: string;
  report_type: CarsTemplateType;
  template_id: number | null;
  template_name_snapshot: string;
  template_schema_snapshot: TemplateFieldDef[];
  trouble_id: number | null;
  plant: 'KIIC' | 'GIIC' | 'CUSTOMER';
  title: string;
  part_number: string;
  part_name: string;
  status: 'open' | 'in_progress' | 'submitted' | 'closed';
  values_json: Record<string, unknown>;
  created_by_name: string;
  created_at: string;
  attachment_count?: number;
}

interface CarsAttachmentRecord {
  id: number;
  report_id: number | null;
  report_number?: string | null;
  trouble_id: number | null;
  category: 'cars_answer' | 'investigation_report';
  plant: 'KIIC' | 'GIIC' | 'CUSTOMER';
  title: string;
  notes: string;
  original_name: string;
  mime_type: string;
  file_size: number;
  uploaded_by_name: string;
  uploaded_at: string;
}

type CarsTab = 'release_cars' | 'shorting_report' | 'documents' | 'builder';

const STATUS_BADGE: Record<CarsReportRecord['status'], string> = {
  open: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  in_progress: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30',
  submitted: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
  closed: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const CarsPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<CarsTab>('release_cars');
  const [templates, setTemplates] = useState<CarsTemplateRecord[]>([]);
  const [reports, setReports] = useState<CarsReportRecord[]>([]);
  const [attachments, setAttachments] = useState<CarsAttachmentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Dynamic Report Form Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingReportId, setEditingReportId] = useState<number | null>(null);
  const [formType, setFormType] = useState<CarsTemplateType>('release_cars');
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(null);
  const [activeSchema, setActiveSchema] = useState<TemplateFieldDef[]>([]);
  const [formPlant, setFormPlant] = useState<'KIIC' | 'GIIC' | 'CUSTOMER'>('KIIC');
  const [formTitle, setFormTitle] = useState('');
  const [formPartNumber, setFormPartNumber] = useState('');
  const [formPartName, setFormPartName] = useState('');
  const [formStatus, setFormStatus] = useState<CarsReportRecord['status']>('open');
  const [formValues, setFormValues] = useState<Record<string, unknown>>({});
  const [savingReport, setSavingReport] = useState(false);

  // Preview saved report modal
  const [previewReport, setPreviewReport] = useState<CarsReportRecord | null>(null);

  // Document Upload State (CARS Answer & Investigation Report)
  const [docCategory, setDocCategory] = useState<'cars_answer' | 'investigation_report'>('cars_answer');
  const [docPlant, setDocPlant] = useState<'KIIC' | 'GIIC' | 'CUSTOMER'>('KIIC');
  const [docReportId, setDocReportId] = useState<string>('');
  const [docTitle, setDocTitle] = useState('');
  const [docNotes, setDocNotes] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [dragOverUpload, setDragOverUpload] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [docFilterCat, setDocFilterCat] = useState<'' | 'cars_answer' | 'investigation_report'>('');
  const docInputRef = useRef<HTMLInputElement>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [tplRes, repRes, attRes] = await Promise.all([
        apiRequest<{ items: CarsTemplateRecord[] }>('/cars/templates'),
        apiRequest<{ items: CarsReportRecord[] }>('/cars/reports'),
        apiRequest<{ items: CarsAttachmentRecord[] }>('/cars/attachments'),
      ]);
      setTemplates(tplRes.items || []);
      setReports(repRes.items || []);
      setAttachments(attRes.items || []);
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat data modul CARS.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!previewReport) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewReport(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewReport]);

  const openCreateReport = (
    type: CarsTemplateType,
    overrideTpl?: { id: number; name?: string; schema_json: TemplateFieldDef[] }
  ) => {
    hapticTap();
    const matching = templates.filter((t) => t.template_type === type);
    const chosen =
      overrideTpl ||
      matching.find((t) => t.is_default) ||
      matching[0] ||
      null;
    setEditingReportId(null);
    setFormType(type);
    setSelectedTemplateId(chosen ? chosen.id : null);
    setActiveSchema(chosen && Array.isArray(chosen.schema_json) ? chosen.schema_json : []);
    setFormPlant('KIIC');
    setFormTitle(type === 'release_cars' ? 'Release CARS Baru' : 'Shorting Report Baru');
    setFormPartNumber('');
    setFormPartName('');
    setFormStatus('open');
    setFormValues({});
    setFormOpen(true);
  };

  const openEditReport = (rep: CarsReportRecord) => {
    hapticTap();
    setEditingReportId(rep.id);
    setFormType(rep.report_type);
    setSelectedTemplateId(rep.template_id);
    const fallbackTpl = templates.find((t) => t.id === rep.template_id);
    const schema =
      Array.isArray(rep.template_schema_snapshot) && rep.template_schema_snapshot.length > 0
        ? rep.template_schema_snapshot
        : fallbackTpl?.schema_json || [];
    setActiveSchema(schema);
    setFormPlant(rep.plant || 'KIIC');
    setFormTitle(rep.title);
    setFormPartNumber(rep.part_number || '');
    setFormPartName(rep.part_name || '');
    setFormStatus(rep.status);
    setFormValues(rep.values_json && typeof rep.values_json === 'object' ? { ...rep.values_json } : {});
    setFormOpen(true);
  };

  const handleTemplateSwitch = (idStr: string) => {
    const id = Number(idStr) || null;
    setSelectedTemplateId(id);
    const tpl = templates.find((t) => t.id === id);
    setActiveSchema(tpl && Array.isArray(tpl.schema_json) ? tpl.schema_json : []);
  };

  const handleSaveReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingReport) return;
    setSavingReport(true);
    setNotice(null);
    try {
      const payload = {
        report_type: formType,
        template_id: selectedTemplateId,
        plant: formPlant,
        title: formTitle.trim() || (formType === 'release_cars' ? 'Release CARS' : 'Shorting Report'),
        part_number: formPartNumber.trim(),
        part_name: formPartName.trim(),
        status: formStatus,
        values_json: formValues,
      };
      if (editingReportId) {
        await apiRequest(`/cars/reports/${editingReportId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setNotice({ type: 'success', text: 'Laporan berhasil diperbarui.' });
      } else {
        await apiRequest('/cars/reports', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setNotice({ type: 'success', text: 'Laporan baru berhasil dibuat.' });
      }
      hapticSuccess();
      setFormOpen(false);
      await loadAll();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan laporan.',
      });
    } finally {
      setSavingReport(false);
    }
  };

  const handleDeleteReport = async (rep: CarsReportRecord) => {
    if (!window.confirm(`Hapus laporan ${rep.report_number}?`)) return;
    try {
      await apiRequest(`/cars/reports/${rep.id}`, { method: 'DELETE' });
      setNotice({ type: 'success', text: `Laporan ${rep.report_number} berhasil dihapus.` });
      await loadAll();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus laporan.',
      });
    }
  };

  const exportReportPdf = async (rep: CarsReportRecord) => {
    hapticTap();
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    doc.setFillColor(13, 148, 136);
    doc.rect(0, 0, 210, 24, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(13);
    doc.text(
      rep.report_type === 'release_cars' ? 'SYSTEM-QGATE — RELEASE CARS' : 'SYSTEM-QGATE — SHORTING REPORT',
      14,
      11
    );
    doc.setFontSize(8.5);
    doc.text(
      `No: ${rep.report_number}  |  Plant: ${rep.plant}  |  Status: ${rep.status.toUpperCase()}  |  PIC: ${rep.created_by_name}`,
      14,
      18
    );

    const schema = Array.isArray(rep.template_schema_snapshot) ? rep.template_schema_snapshot : [];
    const vals = rep.values_json || {};
    const rows: Array<[string, string]> = [
      ['Judul Dokumen', rep.title],
      ['Part Number / Name', `${rep.part_number || '-'} / ${rep.part_name || '-'}`],
      ['Template', rep.template_name_snapshot || '-'],
      ['Tanggal Dibuat', new Date(rep.created_at).toLocaleString('id-ID')],
    ];

    for (const f of schema) {
      if (f.type === 'section') {
        rows.push([`--- ${f.label} ---`, '']);
        continue;
      }
      const v = vals[f.id];
      if (Array.isArray(v)) {
        if (f.type === 'table') {
          const formatted = v
            .map((r, i) => `#${i + 1}: ${Object.values(r as Record<string, string>).join(' | ')}`)
            .join('\n');
          rows.push([f.label, formatted || '-']);
        } else {
          rows.push([f.label, v.join(', ') || '-']);
        }
      } else {
        rows.push([f.label, v !== undefined && v !== null && String(v).trim() ? String(v) : '-']);
      }
    }

    autoTable(doc, {
      startY: 30,
      head: [['Field / Bagian', 'Isi Laporan']],
      body: rows,
      theme: 'grid',
      styles: { fontSize: 8.5, cellPadding: 2.5 },
      headStyles: { fillColor: [30, 41, 59], textColor: 255 },
      columnStyles: { 0: { cellWidth: 62, fontStyle: 'bold' } },
    });

    await saveOrDownloadBlob(doc.output('blob'), `${rep.report_number}.pdf`);
  };

  const handleUploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFile || uploadingDoc) {
      setNotice({ type: 'error', text: 'Pilih file PDF, Excel, Word, atau gambar terlebih dahulu.' });
      return;
    }
    setUploadingDoc(true);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append('file', docFile, docFile.name);
      fd.append('category', docCategory);
      fd.append('plant', docPlant);
      if (docReportId) fd.append('report_id', docReportId);
      fd.append('title', docTitle.trim() || docFile.name);
      fd.append('notes', docNotes.trim());

      const res = await fetch(resolveApiUrl('/cars/attachments'), {
        method: 'POST',
        headers: buildClientHeaders(),
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message || 'Gagal mengunggah dokumen.');

      hapticSuccess();
      setNotice({ type: 'success', text: `Dokumen "${docFile.name}" berhasil diunggah.` });
      setDocFile(null);
      setDocTitle('');
      setDocNotes('');
      setDocReportId('');
      if (docInputRef.current) docInputRef.current.value = '';
      await loadAll();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengunggah dokumen.',
      });
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleDeleteAttachment = async (att: CarsAttachmentRecord) => {
    if (!window.confirm(`Hapus dokumen "${att.original_name}"?`)) return;
    try {
      await apiRequest(`/cars/attachments/${att.id}`, { method: 'DELETE' });
      setNotice({ type: 'success', text: 'Dokumen berhasil dihapus.' });
      await loadAll();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus dokumen.',
      });
    }
  };

  const filteredReports = useMemo(() => {
    if (activeTab === 'release_cars') return reports.filter((r) => r.report_type === 'release_cars');
    if (activeTab === 'shorting_report') return reports.filter((r) => r.report_type === 'shorting_report');
    return reports;
  }, [reports, activeTab]);

  const filteredAttachments = useMemo(() => {
    if (!docFilterCat) return attachments;
    return attachments.filter((a) => a.category === docFilterCat);
  }, [attachments, docFilterCat]);

  const renderDynamicField = (field: TemplateFieldDef) => {
    const val = formValues[field.id];
    const setVal = (v: unknown) => setFormValues((prev) => ({ ...prev, [field.id]: v }));

    if (field.type === 'section') {
      return (
        <div
          key={field.id}
          className="pt-3 pb-1 border-b border-slate-200 dark:border-slate-800 text-xs font-extrabold uppercase tracking-wider text-teal-700 dark:text-teal-300"
        >
          {field.label}
        </div>
      );
    }

    if (field.type === 'textarea') {
      return (
        <label key={field.id} className="block space-y-1">
          <span className="font-bold text-slate-700 dark:text-slate-200">
            {field.label} {field.required && <span className="text-rose-500">*</span>}
          </span>
          <textarea
            rows={3}
            required={field.required}
            placeholder={field.placeholder || ''}
            value={String(val ?? '')}
            onChange={(e) => setVal(e.target.value)}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
          />
        </label>
      );
    }

    if (field.type === 'select') {
      return (
        <label key={field.id} className="block space-y-1">
          <span className="font-bold text-slate-700 dark:text-slate-200">
            {field.label} {field.required && <span className="text-rose-500">*</span>}
          </span>
          <select
            required={field.required}
            value={String(val ?? '')}
            onChange={(e) => setVal(e.target.value)}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
          >
            <option value="">-- Pilih {field.label} --</option>
            {(field.options || []).map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </label>
      );
    }

    if (field.type === 'checkbox_group') {
      const selectedArr = Array.isArray(val) ? (val as string[]) : [];
      return (
        <div key={field.id} className="space-y-1.5">
          <span className="font-bold text-slate-700 dark:text-slate-200 block">{field.label}</span>
          <div className="flex flex-wrap gap-2">
            {(field.options || []).map((opt) => {
              const checked = selectedArr.includes(opt);
              return (
                <label
                  key={opt}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                    checked
                      ? 'border-teal-500 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setVal(
                        checked
                          ? selectedArr.filter((x) => x !== opt)
                          : [...selectedArr, opt]
                      )
                    }
                    className="rounded border-slate-400 text-teal-600"
                  />
                  <span>{opt}</span>
                </label>
              );
            })}
          </div>
        </div>
      );
    }

    if (field.type === 'table') {
      const cols = field.columns && field.columns.length > 0 ? field.columns : ['Item', 'Nilai'];
      const rows = Array.isArray(val) ? (val as Array<Record<string, string>>) : [{}];
      const updateCell = (rIdx: number, col: string, cellVal: string) => {
        const next = rows.map((r, i) => (i === rIdx ? { ...r, [col]: cellVal } : r));
        setVal(next);
      };
      return (
        <div key={field.id} className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-700 dark:text-slate-200">{field.label}</span>
            <button
              type="button"
              onClick={() => setVal([...rows, {}])}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
            >
              <Plus className="w-3 h-3" /> Tambah Baris
            </button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-300 dark:border-slate-700">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-900 text-[10px] uppercase text-slate-600 dark:text-slate-400">
                  {cols.map((c) => (
                    <th key={c} className="py-2 px-2 border-b border-slate-200 dark:border-slate-800">
                      {c}
                    </th>
                  ))}
                  <th className="py-2 px-2 w-8 border-b border-slate-200 dark:border-slate-800" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, rIdx) => (
                  <tr key={rIdx} className="border-b border-slate-100 dark:border-slate-800">
                    {cols.map((c) => (
                      <td key={c} className="p-1">
                        <input
                          type="text"
                          value={r[c] || ''}
                          onChange={(e) => updateCell(rIdx, c, e.target.value)}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-2 py-1 text-xs text-slate-900 dark:text-white"
                        />
                      </td>
                    ))}
                    <td className="p-1 text-center">
                      {rows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setVal(rows.filter((_, i) => i !== rIdx))}
                          className="text-rose-500 hover:text-rose-700 cursor-pointer"
                          aria-label="Hapus baris"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      );
    }

    return (
      <label key={field.id} className="block space-y-1">
        <span className="font-bold text-slate-700 dark:text-slate-200">
          {field.label} {field.required && <span className="text-rose-500">*</span>}
        </span>
        <input
          type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
          required={field.required}
          placeholder={field.placeholder || ''}
          value={String(val ?? '')}
          onChange={(e) => setVal(e.target.value)}
          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
        />
      </label>
    );
  };

  return (
    <div className="max-w-[1400px] mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5">
      {/* Page Header */}
      <div className="glass-card rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-500/30">
            <FileCheck2 className="w-3.5 h-3.5" />
            Modul CARS &amp; Shorting Reports
          </span>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            CARS, Shorting Reports &amp; Template Builder
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Susun template formulir secara <strong>Drag &amp; Drop</strong> untuk Release CARS &amp; Shorting Reports, lalu kelola unggahan dokumen <strong>CARS Answer</strong> &amp; <strong>Investigation Report</strong> (PDF / Excel / Word).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openCreateReport('release_cars')}
            className="neu-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Buat Release CARS
          </button>
          <button
            type="button"
            onClick={() => openCreateReport('shorting_report')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Buat Shorting Report
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="neu-pill inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Animated 4-Tab Bar */}
      <div className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl glass-card">
        {([
          { id: 'release_cars', label: `Release CARS (${reports.filter((r) => r.report_type === 'release_cars').length})`, icon: FileCheck2 },
          { id: 'shorting_report', label: `Shorting Reports (${reports.filter((r) => r.report_type === 'shorting_report').length})`, icon: FileSpreadsheet },
          { id: 'documents', label: `CARS Answer & Investigation (${attachments.length})`, icon: FolderUp },
          { id: 'builder', label: `Template Builder (${templates.length})`, icon: LayoutTemplate },
        ] as const).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                hapticTap();
                setActiveTab(tab.id);
              }}
              className={`relative flex-1 min-w-[160px] py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                active
                  ? 'text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="cars-main-tab"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-xl bg-teal-600 shadow-sm"
                />
              )}
              <Icon className="w-3.5 h-3.5 relative z-10" />
              <span className="relative z-10">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {notice && (
        <div
          role="status"
          className={`rounded-2xl border px-4 py-3 text-xs font-semibold flex items-center justify-between gap-2 ${
            notice.type === 'success'
              ? 'border-emerald-400/50 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
              : 'border-rose-400/50 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="p-1 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* TAB 1 & 2: Release CARS & Shorting Reports List */}
      {(activeTab === 'release_cars' || activeTab === 'shorting_report') && (
        <div className="glass-card rounded-2xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              {activeTab === 'release_cars' ? 'Daftar Release CARS' : 'Daftar Shorting Reports'}
            </h2>
            <button
              type="button"
              onClick={() => openCreateReport(activeTab)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-xs font-bold text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Baru
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100/90 dark:bg-slate-900/90 text-[10px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2.5 px-3">No. Dokumen</th>
                  <th className="py-2.5 px-3">Plant</th>
                  <th className="py-2.5 px-3">Judul &amp; Template</th>
                  <th className="py-2.5 px-3">Part</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Dibuat Oleh</th>
                  <th className="py-2.5 px-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      <Loader2 className="w-5 h-5 animate-spin mx-auto mb-1" />
                      Memuat daftar laporan...
                    </td>
                  </tr>
                ) : filteredReports.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500 dark:text-slate-400">
                      Belum ada {activeTab === 'release_cars' ? 'Release CARS' : 'Shorting Report'}. Klik <strong>Tambah Baru</strong> untuk mulai mengisi dari template.
                    </td>
                  </tr>
                ) : (
                  filteredReports.map((rep) => (
                    <tr key={rep.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                      <td className="py-2.5 px-3 font-mono font-extrabold text-teal-700 dark:text-teal-300 whitespace-nowrap">
                        {rep.report_number}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                          {rep.plant}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900 dark:text-white">{rep.title}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Template: {rep.template_name_snapshot || 'Standar'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {rep.part_number || '-'}
                        </div>
                        <div className="text-[11px] text-slate-500">{rep.part_name}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${STATUS_BADGE[rep.status]}`}
                        >
                          {rep.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {rep.created_by_name}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {new Date(rep.created_at).toLocaleString('id-ID')}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewReport(rep)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="Preview isi laporan"
                          >
                            <Eye className="w-3 h-3" /> Preview
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditReport(rep)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-teal-500/40 text-teal-700 dark:text-teal-300 font-bold hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void exportReportPdf(rep)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-indigo-500/40 text-indigo-700 dark:text-indigo-300 font-bold hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                          >
                            <FileText className="w-3 h-3" /> PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteReport(rep)}
                            className="p-1.5 rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            title="Hapus laporan"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: Upload CARS Answer & Investigation Report */}
      {activeTab === 'documents' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleUploadDocument}
            className="lg:col-span-5 glass-card rounded-2xl p-4 sm:p-5 space-y-3.5 text-xs"
          >
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <UploadCloud className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              Upload CARS Answer / Investigation Report
            </h2>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                  Kategori Dokumen *
                </label>
                <select
                  value={docCategory}
                  onChange={(e) =>
                    setDocCategory(e.target.value as 'cars_answer' | 'investigation_report')
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white font-semibold"
                >
                  <option value="cars_answer">CARS Answer</option>
                  <option value="investigation_report">Investigation Report</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                  Plant *
                </label>
                <select
                  value={docPlant}
                  onChange={(e) => setDocPlant(e.target.value as 'KIIC' | 'GIIC' | 'CUSTOMER')}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white font-semibold"
                >
                  <option value="KIIC">KIIC</option>
                  <option value="GIIC">GIIC</option>
                  <option value="CUSTOMER">Customer</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                Tautkan ke Dokumen CARS / Shorting (Opsional)
              </label>
              <select
                value={docReportId}
                onChange={(e) => setDocReportId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
              >
                <option value="">-- Tidak ditautkan --</option>
                {reports.map((r) => (
                  <option key={r.id} value={String(r.id)}>
                    {r.report_number} — {r.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                Judul Dokumen
              </label>
              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="Contoh: CARS Answer Part 21579W010P Rev.1"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
              />
            </div>

            {/* Drag & Drop File Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverUpload(true);
              }}
              onDragLeave={() => setDragOverUpload(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverUpload(false);
                const f = e.dataTransfer.files?.[0];
                if (f) setDocFile(f);
              }}
              onClick={() => docInputRef.current?.click()}
              className={`rounded-2xl border-2 border-dashed p-5 text-center transition cursor-pointer ${
                dragOverUpload
                  ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/35'
                  : 'border-slate-300 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-950/50 hover:border-teal-400'
              }`}
            >
              <UploadCloud className="w-7 h-7 mx-auto text-teal-600 dark:text-teal-400 mb-1.5" />
              {docFile ? (
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">{docFile.name}</p>
                  <p className="text-[11px] text-teal-700 dark:text-teal-300 mt-0.5">
                    {formatFileSize(docFile.size)} &middot; Klik untuk ganti file
                  </p>
                </div>
              ) : (
                <div>
                  <p className="font-bold text-slate-800 dark:text-slate-200">
                    Tarik file ke sini atau klik untuk memilih
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Mendukung PDF, Excel (.xlsx/.xls), CSV, Word (.docx/.doc), PPT, dan Gambar (maks 10 MB)
                  </p>
                </div>
              )}
              <input
                ref={docInputRef}
                type="file"
                accept=".pdf,.xlsx,.xls,.csv,.docx,.doc,.pptx,.ppt,.png,.jpg,.jpeg,.webp,.txt"
                onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                className="hidden"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                Catatan (Opsional)
              </label>
              <textarea
                rows={2}
                value={docNotes}
                onChange={(e) => setDocNotes(e.target.value)}
                placeholder="Ringkasan hasil investigasi atau jawaban supplier..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
              />
            </div>

            <button
              type="submit"
              disabled={uploadingDoc || !docFile}
              className="w-full neu-btn-primary py-2.5 rounded-xl text-xs font-bold text-white flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {uploadingDoc ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <UploadCloud className="w-4 h-4" />
              )}
              <span>{uploadingDoc ? 'Mengunggah...' : 'Unggah Dokumen Sekarang'}</span>
            </button>
          </form>

          {/* Uploaded Documents List */}
          <div className="lg:col-span-7 glass-card rounded-2xl overflow-hidden flex flex-col">
            <div className="px-4 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Arsip Dokumen CARS Answer &amp; Investigation ({filteredAttachments.length})
              </h2>
              <select
                value={docFilterCat}
                onChange={(e) =>
                  setDocFilterCat(e.target.value as '' | 'cars_answer' | 'investigation_report')
                }
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-white"
              >
                <option value="">Semua Kategori</option>
                <option value="cars_answer">CARS Answer</option>
                <option value="investigation_report">Investigation Report</option>
              </select>
            </div>
            <div className="divide-y divide-slate-200/70 dark:divide-slate-800 flex-1">
              {filteredAttachments.length === 0 ? (
                <p className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                  Belum ada dokumen yang diunggah.
                </p>
              ) : (
                filteredAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-900/40"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                            att.category === 'cars_answer'
                              ? 'bg-teal-500/15 text-teal-700 dark:text-teal-300'
                              : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                          }`}
                        >
                          {att.category === 'cars_answer' ? 'CARS Answer' : 'Investigation Report'}
                        </span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {att.plant}
                        </span>
                        {att.report_number && (
                          <span className="font-mono text-[10px] font-bold text-teal-700 dark:text-teal-300">
                            {att.report_number}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                        {att.title || att.original_name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {att.original_name} ({formatFileSize(att.file_size)}) &middot; {att.uploaded_by_name} &middot;{' '}
                        {new Date(att.uploaded_at).toLocaleString('id-ID')}
                      </p>
                      {att.notes && (
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">{att.notes}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void downloadAuthenticatedFile(
                            `/cars/attachments/${att.id}/download`,
                            att.original_name
                          )
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-xs font-bold text-white cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" /> Unduh
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteAttachment(att)}
                        className="p-2 rounded-xl border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        title="Hapus dokumen"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Drag & Drop Template Builder */}
      {activeTab === 'builder' && (
        <CarsTemplateBuilder
          templates={templates}
          onRefresh={loadAll}
          onNotice={(type, text) => setNotice({ type, text })}
          onUseTemplate={(tpl) => {
            setActiveTab(tpl.template_type);
            openCreateReport(tpl.template_type, {
              id: tpl.id,
              name: tpl.name,
              schema_json: tpl.schema_json,
            });
          }}
        />
      )}

      {/* Saved Report Preview Modal */}
      {previewReport && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Preview laporan ${previewReport.report_number}`}
          onClick={() => setPreviewReport(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl glass-modal shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-extrabold text-teal-700 dark:text-teal-300">
                    {previewReport.report_number}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                    {previewReport.plant}
                  </span>
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${STATUS_BADGE[previewReport.status]}`}
                  >
                    {previewReport.status.replace('_', ' ')}
                  </span>
                </div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {previewReport.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPreviewReport(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Tutup preview laporan"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3 text-xs overscroll-contain" data-lenis-prevent>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-3">
                <div>
                  <span className="text-[10px] text-slate-500 block">Template</span>
                  <strong className="text-slate-900 dark:text-white">
                    {previewReport.template_name_snapshot || 'Standar'}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">Part Number</span>
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {previewReport.part_number || '-'}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">Part Name</span>
                  <strong className="text-slate-900 dark:text-white">
                    {previewReport.part_name || '-'}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">Dibuat Oleh</span>
                  <strong className="text-slate-900 dark:text-white">
                    {previewReport.created_by_name}
                  </strong>
                </div>
              </div>

              {(Array.isArray(previewReport.template_schema_snapshot)
                ? previewReport.template_schema_snapshot
                : []
              ).map((field) => {
                if (field.type === 'section') {
                  return (
                    <div
                      key={field.id}
                      className="pt-2 pb-1 border-b-2 border-teal-600/35 text-xs font-extrabold uppercase text-teal-700 dark:text-teal-300"
                    >
                      {field.label}
                    </div>
                  );
                }
                const val = previewReport.values_json?.[field.id];
                if (field.type === 'table') {
                  const cols = field.columns?.length ? field.columns : ['Item', 'Nilai'];
                  const rows = Array.isArray(val) ? (val as Array<Record<string, string>>) : [];
                  return (
                    <div key={field.id} className="space-y-1">
                      <p className="font-bold text-slate-700 dark:text-slate-200">{field.label}</p>
                      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                        <table className="w-full text-left border-collapse text-[11px]">
                          <thead>
                            <tr className="bg-slate-100 dark:bg-slate-900">
                              {cols.map((c) => (
                                <th key={c} className="px-2.5 py-1.5 border-b border-slate-200 dark:border-slate-800">
                                  {c}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {rows.length === 0 ? (
                              <tr>
                                <td colSpan={cols.length} className="px-2.5 py-2 text-slate-400">
                                  Tidak ada baris data.
                                </td>
                              </tr>
                            ) : (
                              rows.map((r, idx) => (
                                <tr key={idx} className="border-b border-slate-100 dark:border-slate-800">
                                  {cols.map((c) => (
                                    <td key={c} className="px-2.5 py-1.5">
                                      {r[c] || '-'}
                                    </td>
                                  ))}
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                }
                const display = Array.isArray(val)
                  ? val.join(', ')
                  : val !== undefined && val !== null && String(val).trim()
                    ? String(val)
                    : '-';
                return (
                  <div
                    key={field.id}
                    className="grid grid-cols-12 border-b border-slate-200/70 dark:border-slate-800 py-1.5"
                  >
                    <span className="col-span-4 font-bold text-slate-600 dark:text-slate-400">
                      {field.label}
                    </span>
                    <span className="col-span-8 text-slate-900 dark:text-white whitespace-pre-wrap">
                      {display}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void exportReportPdf(previewReport)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" /> Unduh PDF
              </button>
              <button
                type="button"
                onClick={() => setPreviewReport(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dynamic Report Create/Edit Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {editingReportId ? 'Edit' : 'Buat'}{' '}
                  {formType === 'release_cars' ? 'Release CARS' : 'Shorting Report'}
                </h2>
                <p className="text-xs text-slate-500">
                  Isi form dinamis berdasarkan template yang dipilih.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveReport} className="flex-1 flex flex-col min-h-0 text-xs">
              <div
                className="flex-1 overflow-y-auto p-5 space-y-4 overscroll-contain"
                data-lenis-prevent
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {!editingReportId && (
                    <label className="block space-y-1">
                      <span className="font-bold text-slate-700 dark:text-slate-200">Template</span>
                      <select
                        value={selectedTemplateId ? String(selectedTemplateId) : ''}
                        onChange={(e) => handleTemplateSwitch(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                      >
                        {templates
                          .filter((t) => t.template_type === formType)
                          .map((t) => (
                            <option key={t.id} value={String(t.id)}>
                              {t.name} {t.is_default ? '(Default)' : ''}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                  <label className="block space-y-1">
                    <span className="font-bold text-slate-700 dark:text-slate-200">Plant</span>
                    <select
                      value={formPlant}
                      onChange={(e) => setFormPlant(e.target.value as 'KIIC' | 'GIIC' | 'CUSTOMER')}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                    >
                      <option value="KIIC">KIIC</option>
                      <option value="GIIC">GIIC</option>
                      <option value="CUSTOMER">Customer</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="font-bold text-slate-700 dark:text-slate-200">Status</span>
                    <select
                      value={formStatus}
                      onChange={(e) => setFormStatus(e.target.value as CarsReportRecord['status'])}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                    >
                      <option value="open">Open</option>
                      <option value="in_progress">In Progress</option>
                      <option value="submitted">Submitted</option>
                      <option value="closed">Closed</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block space-y-1 sm:col-span-1">
                    <span className="font-bold text-slate-700 dark:text-slate-200">Judul Laporan *</span>
                    <input
                      type="text"
                      required
                      value={formTitle}
                      onChange={(e) => setFormTitle(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-bold text-slate-700 dark:text-slate-200">Part Number</span>
                    <input
                      type="text"
                      value={formPartNumber}
                      onChange={(e) => setFormPartNumber(e.target.value)}
                      placeholder="Opsional"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-slate-900 dark:text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-bold text-slate-700 dark:text-slate-200">Part Name</span>
                    <input
                      type="text"
                      value={formPartName}
                      onChange={(e) => setFormPartName(e.target.value)}
                      placeholder="Opsional"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                    />
                  </label>
                </div>

                <div className="space-y-3 pt-2">
                  {activeSchema.map((f) => renderDynamicField(f))}
                </div>
              </div>

              <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2 bg-slate-50 dark:bg-slate-900/70 shrink-0">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingReport}
                  className="neu-btn-primary inline-flex items-center gap-1.5 px-5 py-2 rounded-xl font-bold text-white disabled:opacity-50 cursor-pointer"
                >
                  {savingReport && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Simpan Laporan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default CarsPage;
