import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlignLeft,
  ArrowDown,
  ArrowUp,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Copy,
  Eye,
  FileCheck2,
  GripVertical,
  Hash,
  Heading,
  List,
  PenTool,
  Plus,
  Save,
  Table as TableIcon,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { apiRequest } from '../utils/api';
import { hapticSuccess, hapticTap } from '../utils/haptics';

export type CarsTemplateType = 'release_cars' | 'shorting_report';

export type TemplateFieldType =
  | 'section'
  | 'text'
  | 'textarea'
  | 'number'
  | 'date'
  | 'select'
  | 'checkbox_group'
  | 'table'
  | 'signature';

export interface TemplateFieldDef {
  id: string;
  type: TemplateFieldType;
  label: string;
  required?: boolean;
  placeholder?: string;
  options?: string[];
  columns?: string[];
}

export interface CarsTemplateRecord {
  id: number;
  template_type: CarsTemplateType;
  name: string;
  description: string;
  schema_json: TemplateFieldDef[];
  is_default: boolean;
  updated_at?: string;
}

const PALETTE_ITEMS: Array<{
  type: TemplateFieldType;
  label: string;
  defaultLabel: string;
  icon: typeof Type;
  defaultExtra?: Partial<TemplateFieldDef>;
}> = [
  { type: 'section', label: 'Judul Bagian', defaultLabel: 'Bagian Baru', icon: Heading },
  { type: 'text', label: 'Input Teks', defaultLabel: 'Kolom Teks', icon: Type, defaultExtra: { placeholder: 'Isi teks...' } },
  { type: 'textarea', label: 'Paragraf / Detail', defaultLabel: 'Penjelasan Detail', icon: AlignLeft, defaultExtra: { placeholder: 'Tuliskan rincian...' } },
  { type: 'number', label: 'Angka / Qty', defaultLabel: 'Jumlah (Pcs)', icon: Hash },
  { type: 'date', label: 'Tanggal', defaultLabel: 'Tanggal Target', icon: Calendar },
  {
    type: 'select',
    label: 'Pilihan Dropdown',
    defaultLabel: 'Pilihan Status',
    icon: List,
    defaultExtra: { options: ['Opsi 1', 'Opsi 2', 'Opsi 3'] },
  },
  {
    type: 'checkbox_group',
    label: 'Checklist Grup',
    defaultLabel: 'Checklist Verifikasi',
    icon: CheckSquare,
    defaultExtra: { options: ['Item A', 'Item B', 'Item C'] },
  },
  {
    type: 'table',
    label: 'Tabel Grid',
    defaultLabel: 'Tabel Hasil Pemeriksaan / Sortir',
    icon: TableIcon,
    defaultExtra: { columns: ['Lot / Area', 'Total Check', 'OK', 'NG', 'Keterangan'] },
  },
  { type: 'signature', label: 'PIC / Tanda Tangan', defaultLabel: 'Dibuat / Disetujui Oleh', icon: PenTool, defaultExtra: { placeholder: 'Nama & Jabatan PIC' } },
];

interface CarsTemplateBuilderProps {
  templates: CarsTemplateRecord[];
  onRefresh: () => Promise<void>;
  onNotice: (type: 'success' | 'error', text: string) => void;
  onUseTemplate?: (tpl: {
    id: number;
    template_type: CarsTemplateType;
    name: string;
    schema_json: TemplateFieldDef[];
  }) => void;
}

function makeFieldId(type: TemplateFieldType) {
  return `${type}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

type PreviewMode = 'form' | 'document';

const PreviewItem: React.FC<{
  prefersReduced: boolean | null;
  className?: string;
  children: React.ReactNode;
}> = ({ prefersReduced, className, children }) => (
  <motion.div
    layout={!prefersReduced}
    initial={prefersReduced ? false : { opacity: 0, y: 8 }}
    animate={{ opacity: 1, y: 0 }}
    exit={prefersReduced ? undefined : { opacity: 0, y: -8 }}
    transition={
      prefersReduced
        ? { duration: 0 }
        : { type: 'spring', stiffness: 380, damping: 30 }
    }
    className={className}
  >
    {children}
  </motion.div>
);

interface TemplatePreviewBodyProps {
  mode: PreviewMode;
  schema: TemplateFieldDef[];
  values: Record<string, unknown>;
  setValues: React.Dispatch<React.SetStateAction<Record<string, unknown>>>;
  templateType: CarsTemplateType;
  templateName: string;
  prefersReduced: boolean | null;
}

const TemplatePreviewBody: React.FC<TemplatePreviewBodyProps> = ({
  mode,
  schema,
  values,
  setValues,
  templateType,
  templateName,
  prefersReduced,
}) => {
  const setVal = (fieldId: string, v: unknown) =>
    setValues((prev) => ({ ...prev, [fieldId]: v }));

  if (schema.length === 0) {
    return (
      <p className="py-10 text-center text-slate-500 dark:text-slate-400">
        Belum ada elemen di dalam template ini.
      </p>
    );
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      {mode === 'document' ? (
        <motion.div
          key="document"
          initial={prefersReduced ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
          transition={{ duration: prefersReduced ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden shadow-xs"
        >
          <div className="bg-teal-700 text-white px-5 py-3 flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] uppercase tracking-wider font-bold opacity-85">
                System-QGate Document Preview
              </p>
              <h4 className="text-sm font-extrabold">{templateName || 'Template Tanpa Nama'}</h4>
            </div>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/15 shrink-0">
              {templateType === 'release_cars' ? 'CARS-YYYYMMDD-XXXX' : 'SRT-YYYYMMDD-XXXX'}
            </span>
          </div>
          <div className="p-4 space-y-3">
            <AnimatePresence initial={false}>
              {schema.map((field) => {
                if (field.type === 'section') {
                  return (
                    <PreviewItem
                      key={field.id}
                      prefersReduced={prefersReduced}
                      className="pt-2 pb-1 border-b-2 border-teal-600/40 text-xs font-extrabold uppercase text-teal-700 dark:text-teal-300"
                    >
                      {field.label}
                    </PreviewItem>
                  );
                }
                if (field.type === 'table') {
                  const cols = field.columns?.length ? field.columns : ['Item', 'Nilai'];
                  return (
                    <PreviewItem key={field.id} prefersReduced={prefersReduced} className="space-y-1">
                      <p className="font-bold text-slate-700 dark:text-slate-200">{field.label}</p>
                      <table className="w-full border border-slate-300 dark:border-slate-700 text-[11px]">
                        <thead>
                          <tr className="bg-slate-100 dark:bg-slate-800">
                            {cols.map((c) => (
                              <th key={c} className="border border-slate-300 dark:border-slate-700 px-2 py-1 text-left">
                                {c}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            {cols.map((c) => (
                              <td key={c} className="border border-slate-300 dark:border-slate-700 px-2 py-2 text-slate-400">
                                -
                              </td>
                            ))}
                          </tr>
                        </tbody>
                      </table>
                    </PreviewItem>
                  );
                }
                const rawVal = values[field.id];
                const displayVal = Array.isArray(rawVal)
                  ? rawVal.join(', ')
                  : String(rawVal || field.placeholder || '(Belum diisi)');
                return (
                  <PreviewItem
                    key={field.id}
                    prefersReduced={prefersReduced}
                    className="grid grid-cols-12 border-b border-slate-200 dark:border-slate-800 py-1.5"
                  >
                    <span className="col-span-4 font-bold text-slate-700 dark:text-slate-300">
                      {field.label}
                      {field.required && <span className="text-rose-500 ml-0.5">*</span>}
                    </span>
                    <span className="col-span-8 text-slate-800 dark:text-slate-200">{displayVal}</span>
                  </PreviewItem>
                );
              })}
            </AnimatePresence>
          </div>
        </motion.div>
      ) : (
        <motion.div
          key="form"
          initial={prefersReduced ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
          transition={{ duration: prefersReduced ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4"
        >
          <AnimatePresence initial={false}>
            {schema.map((field) => {
              const val = values[field.id];
              if (field.type === 'section') {
                return (
                  <PreviewItem
                    key={field.id}
                    prefersReduced={prefersReduced}
                    className="pt-2 pb-1 border-b border-slate-200 dark:border-slate-800 text-xs font-extrabold uppercase tracking-wider text-teal-700 dark:text-teal-300"
                  >
                    {field.label}
                  </PreviewItem>
                );
              }
              if (field.type === 'textarea') {
                return (
                  <PreviewItem key={field.id} prefersReduced={prefersReduced}>
                    <label className="block space-y-1">
                      <span className="font-bold text-slate-700 dark:text-slate-200">
                        {field.label} {field.required && <span className="text-rose-500">*</span>}
                      </span>
                      <textarea
                        rows={2}
                        placeholder={field.placeholder || ''}
                        value={String(val ?? '')}
                        onChange={(e) => setVal(field.id, e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                      />
                    </label>
                  </PreviewItem>
                );
              }
              if (field.type === 'select') {
                return (
                  <PreviewItem key={field.id} prefersReduced={prefersReduced}>
                    <label className="block space-y-1">
                      <span className="font-bold text-slate-700 dark:text-slate-200">
                        {field.label} {field.required && <span className="text-rose-500">*</span>}
                      </span>
                      <select
                        value={String(val ?? '')}
                        onChange={(e) => setVal(field.id, e.target.value)}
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
                  </PreviewItem>
                );
              }
              if (field.type === 'checkbox_group') {
                const selectedArr = Array.isArray(val) ? (val as string[]) : [];
                return (
                  <PreviewItem key={field.id} prefersReduced={prefersReduced} className="space-y-1.5">
                    <span className="font-bold text-slate-700 dark:text-slate-200 block">
                      {field.label}
                    </span>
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
                                  field.id,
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
                  </PreviewItem>
                );
              }
              if (field.type === 'table') {
                const cols = field.columns?.length ? field.columns : ['Item', 'Nilai'];
                const rows = Array.isArray(val) ? (val as Array<Record<string, string>>) : [{}];
                return (
                  <PreviewItem key={field.id} prefersReduced={prefersReduced} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-700 dark:text-slate-200">
                        {field.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => setVal(field.id, [...rows, {}])}
                        className="text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
                      >
                        + Tambah Baris
                      </button>
                    </div>
                    <div className="overflow-x-auto rounded-xl border border-slate-300 dark:border-slate-700">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-100 dark:bg-slate-900 text-[10px] uppercase text-slate-600 dark:text-slate-400">
                            {cols.map((c) => (
                              <th key={c} className="py-1.5 px-2 border-b border-slate-200 dark:border-slate-800">
                                {c}
                              </th>
                            ))}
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
                                    onChange={(e) => {
                                      const next = rows.map((row, idx) =>
                                        idx === rIdx ? { ...row, [c]: e.target.value } : row
                                      );
                                      setVal(field.id, next);
                                    }}
                                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-2 py-1 text-xs text-slate-900 dark:text-white"
                                  />
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </PreviewItem>
                );
              }
              return (
                <PreviewItem key={field.id} prefersReduced={prefersReduced}>
                  <label className="block space-y-1">
                    <span className="font-bold text-slate-700 dark:text-slate-200">
                      {field.label} {field.required && <span className="text-rose-500">*</span>}
                    </span>
                    <input
                      type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
                      placeholder={field.placeholder || ''}
                      value={String(val ?? '')}
                      onChange={(e) => setVal(field.id, e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </label>
                </PreviewItem>
              );
            })}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export const CarsTemplateBuilder: React.FC<CarsTemplateBuilderProps> = ({
  templates,
  onRefresh,
  onNotice,
  onUseTemplate,
}) => {
  const prefersReduced = useReducedMotion();
  const [templateType, setTemplateType] = useState<CarsTemplateType>('release_cars');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('Template Release CARS Kustom');
  const [description, setDescription] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [fields, setFields] = useState<TemplateFieldDef[]>([
    { id: 'sec_1', type: 'section', label: '1. Informasi Utama' },
    { id: 'part_issue', type: 'text', label: 'Nomor Part / Issue', required: true },
    { id: 'detail_problem', type: 'textarea', label: 'Uraian Masalah', required: true },
  ]);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(0);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverCanvas, setDragOverCanvas] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastSavedTemplate, setLastSavedTemplate] = useState<{
    id: number;
    template_type: CarsTemplateType;
    name: string;
    description: string;
    schema_json: TemplateFieldDef[];
  } | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{
    id: number | null;
    template_type: CarsTemplateType;
    name: string;
    description: string;
    schema_json: TemplateFieldDef[];
  } | null>(null);
  const [previewMode, setPreviewMode] = useState<'form' | 'document'>('form');
  const [previewValues, setPreviewValues] = useState<Record<string, unknown>>({});
  const [liveMode, setLiveMode] = useState<PreviewMode>('form');
  const [liveValues, setLiveValues] = useState<Record<string, unknown>>({});

  useEffect(() => {
    if (!previewTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewTarget(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewTarget]);

  const openTemplatePreview = (target: {
    id: number | null;
    template_type: CarsTemplateType;
    name: string;
    description: string;
    schema_json: TemplateFieldDef[];
  }) => {
    hapticTap();
    setPreviewMode('form');
    setPreviewValues({});
    setPreviewTarget(target);
  };

  const filteredTemplates = templates.filter((t) => t.template_type === templateType);

  const loadTemplateToEditor = (tpl: CarsTemplateRecord) => {
    hapticTap();
    setEditingId(tpl.id);
    setTemplateType(tpl.template_type);
    setName(tpl.name);
    setDescription(tpl.description || '');
    setIsDefault(Boolean(tpl.is_default));
    const cloned = Array.isArray(tpl.schema_json)
      ? tpl.schema_json.map((f) => ({ ...f }))
      : [];
    setFields(cloned);
    setSelectedIdx(cloned.length > 0 ? 0 : null);
    setLiveValues({});
  };

  const startNewTemplate = (type: CarsTemplateType) => {
    hapticTap();
    setEditingId(null);
    setLastSavedTemplate(null);
    setLiveValues({});
    setTemplateType(type);
    setName(
      type === 'release_cars'
        ? 'Template Release CARS Baru'
        : 'Template Shorting Report Baru'
    );
    setDescription('');
    setIsDefault(false);
    const starter: TemplateFieldDef[] =
      type === 'release_cars'
        ? [
            { id: makeFieldId('section'), type: 'section', label: '1. Identitas Release CARS' },
            { id: makeFieldId('text'), type: 'text', label: 'Kepada / Departemen', required: true },
            { id: makeFieldId('textarea'), type: 'textarea', label: 'Deskripsi Masalah & Containment', required: true },
            { id: makeFieldId('date'), type: 'date', label: 'Target Jawaban CARS', required: true },
          ]
        : [
            { id: makeFieldId('section'), type: 'section', label: '1. Identitas Shorting Report' },
            { id: makeFieldId('text'), type: 'text', label: 'Area / Lokasi Sortir', required: true },
            {
              id: makeFieldId('table'),
              type: 'table',
              label: 'Hasil Sortir per Lot',
              columns: ['Lot / Box', 'Check Qty', 'OK', 'NG', 'PIC'],
            },
            { id: makeFieldId('signature'), type: 'signature', label: 'Leader / PIC Sortir' },
          ];
    setFields(starter);
    setSelectedIdx(0);
  };

  const addPaletteField = (type: TemplateFieldType, insertAt?: number) => {
    const meta = PALETTE_ITEMS.find((p) => p.type === type);
    if (!meta) return;
    hapticTap();
    const newField: TemplateFieldDef = {
      id: makeFieldId(type),
      type,
      label: meta.defaultLabel,
      required: false,
      ...(meta.defaultExtra || {}),
    };
    setFields((prev) => {
      const next = [...prev];
      const idx = insertAt !== undefined ? Math.max(0, Math.min(next.length, insertAt)) : next.length;
      next.splice(idx, 0, newField);
      setSelectedIdx(idx);
      return next;
    });
  };

  const moveField = (from: number, to: number) => {
    if (to < 0 || to >= fields.length || from === to) return;
    hapticTap();
    setFields((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setSelectedIdx(to);
  };

  const duplicateField = (idx: number) => {
    const target = fields[idx];
    if (!target) return;
    hapticTap();
    const copy: TemplateFieldDef = {
      ...target,
      id: makeFieldId(target.type),
      label: `${target.label} (Salinan)`,
    };
    setFields((prev) => {
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
    setSelectedIdx(idx + 1);
  };

  const removeField = (idx: number) => {
    hapticTap();
    setFields((prev) => prev.filter((_, i) => i !== idx));
    setSelectedIdx((prev) => (prev === idx ? null : prev !== null && prev > idx ? prev - 1 : prev));
  };

  const updateSelectedField = (patch: Partial<TemplateFieldDef>) => {
    if (selectedIdx === null) return;
    setFields((prev) =>
      prev.map((f, i) => (i === selectedIdx ? { ...f, ...patch } : f))
    );
  };

  const handleSaveTemplate = async () => {
    if (!name.trim()) {
      onNotice('error', 'Nama template wajib diisi.');
      return;
    }
    if (fields.length === 0) {
      onNotice('error', 'Tambahkan minimal 1 elemen field ke kanvas template.');
      return;
    }
    setSaving(true);
    try {
      let savedId = editingId;
      if (editingId) {
        await apiRequest(`/cars/templates/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify({
            name: name.trim(),
            description: description.trim(),
            schema_json: fields,
            is_default: isDefault,
          }),
        });
        onNotice('success', `Template "${name.trim()}" berhasil diperbarui.`);
      } else {
        const res = await apiRequest<{ item: CarsTemplateRecord }>('/cars/templates', {
          method: 'POST',
          body: JSON.stringify({
            template_type: templateType,
            name: name.trim(),
            description: description.trim(),
            schema_json: fields,
            is_default: isDefault,
          }),
        });
        if (res.item?.id) {
          setEditingId(res.item.id);
          savedId = res.item.id;
        }
        onNotice('success', `Template baru "${name.trim()}" berhasil disimpan.`);
      }
      if (savedId) {
        setLastSavedTemplate({
          id: savedId,
          template_type: templateType,
          name: name.trim(),
          description: description.trim(),
          schema_json: fields.map((f) => ({ ...f })),
        });
      }
      hapticSuccess();
      await onRefresh();
    } catch (err) {
      onNotice('error', err instanceof Error ? err.message : 'Gagal menyimpan template.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTemplate = async (tpl: CarsTemplateRecord) => {
    if (!window.confirm(`Hapus template "${tpl.name}"?`)) return;
    try {
      await apiRequest(`/cars/templates/${tpl.id}`, { method: 'DELETE' });
      if (editingId === tpl.id) startNewTemplate(templateType);
      onNotice('success', `Template "${tpl.name}" berhasil dihapus.`);
      await onRefresh();
    } catch (err) {
      onNotice('error', err instanceof Error ? err.message : 'Gagal menghapus template.');
    }
  };

  const selectedField = selectedIdx !== null ? fields[selectedIdx] : null;

  return (
    <div className="space-y-4">
      {/* Top Bar: Template Type Switch + Existing Templates */}
      <div className="glass-card rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900/80 border border-slate-300/60 dark:border-slate-800">
            {([
              { id: 'release_cars', label: 'Template Release CARS' },
              { id: 'shorting_report', label: 'Template Shorting Report' },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => startNewTemplate(t.id)}
                className={`relative px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  templateType === t.id
                    ? 'text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {templateType === t.id && (
                  <motion.span
                    layoutId="cars-builder-type"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-lg bg-teal-600 shadow-sm"
                  />
                )}
                <span className="relative z-10">{t.label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => startNewTemplate(templateType)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-teal-500/40 text-xs font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Buat Template Baru
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {filteredTemplates.map((tpl) => (
            <div
              key={tpl.id}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs ${
                editingId === tpl.id
                  ? 'border-teal-500 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200 font-bold'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
              }`}
            >
              <button
                type="button"
                onClick={() => loadTemplateToEditor(tpl)}
                className="cursor-pointer hover:underline"
              >
                {tpl.name} {tpl.is_default ? '★' : ''}
              </button>
              <button
                type="button"
                onClick={() =>
                  openTemplatePreview({
                    id: tpl.id,
                    template_type: tpl.template_type,
                    name: tpl.name,
                    description: tpl.description || '',
                    schema_json: Array.isArray(tpl.schema_json) ? tpl.schema_json : [],
                  })
                }
                title={`Preview template ${tpl.name}`}
                className="p-0.5 text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteTemplate(tpl)}
                title="Hapus template"
                className="p-0.5 text-rose-500 hover:text-rose-700 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* 3-Column Drag & Drop Builder */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left: Draggable Component Palette */}
        <div className="xl:col-span-3 glass-card rounded-2xl p-4 space-y-3">
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Palet Elemen Form
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Tarik (drag) ke kanvas atau klik langsung untuk menambahkan field.
            </p>
          </div>
          <div className="grid grid-cols-2 xl:grid-cols-1 gap-2">
            {PALETTE_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.type}
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/x-qgate-palette', item.type);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  onClick={() => addPaletteField(item.type)}
                  className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/80 hover:border-teal-500 hover:bg-teal-50/50 dark:hover:bg-teal-950/30 text-left transition cursor-grab active:cursor-grabbing"
                >
                  <span className="w-7 h-7 rounded-lg bg-teal-500/15 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Center: Live Drop Canvas with Spring Reorder */}
        <div className="xl:col-span-5 glass-card rounded-2xl p-4 flex flex-col space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                Nama Template *
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                Deskripsi Singkat
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Keterangan penggunaan template..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="rounded border-slate-400 text-teal-600"
              />
              Jadikan template default untuk{' '}
              {templateType === 'release_cars' ? 'Release CARS' : 'Shorting Report'}
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  openTemplatePreview({
                    id: editingId,
                    template_type: templateType,
                    name: name.trim() || 'Pratinjau Template',
                    description: description.trim(),
                    schema_json: fields,
                  })
                }
                disabled={fields.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-indigo-500/50 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Preview</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSaveTemplate()}
                disabled={saving}
                className="neu-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Menyimpan...' : editingId ? 'Update Template' : 'Simpan Template'}</span>
              </button>
            </div>
          </div>

          <AnimatePresence>
            {lastSavedTemplate && (
              <motion.div
                initial={prefersReduced ? false : { opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="rounded-xl border border-emerald-400/60 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200 font-semibold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    Template <strong>{lastSavedTemplate.name}</strong> tersimpan ({lastSavedTemplate.schema_json.length} elemen).
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openTemplatePreview(lastSavedTemplate)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Preview Template
                  </button>
                  {onUseTemplate && (
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap();
                        onUseTemplate(lastSavedTemplate);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold cursor-pointer"
                    >
                      <FileCheck2 className="w-3.5 h-3.5" />
                      Pakai Buat Laporan
                    </button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Drop Zone Canvas */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverCanvas(true);
            }}
            onDragLeave={() => setDragOverCanvas(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOverCanvas(false);
              const paletteType = e.dataTransfer.getData('application/x-qgate-palette') as TemplateFieldType;
              if (paletteType) {
                addPaletteField(paletteType);
                return;
              }
              setDragIndex(null);
            }}
            className={`flex-1 min-h-[360px] rounded-2xl border-2 border-dashed p-3 space-y-2 transition ${
              dragOverCanvas
                ? 'border-teal-500 bg-teal-50/50 dark:bg-teal-950/25'
                : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40'
            }`}
          >
            {fields.length === 0 ? (
              <div className="h-full min-h-[300px] flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400 gap-2">
                <GripVertical className="w-7 h-7 opacity-40" />
                <p>Tarik elemen dari Palet Kiri ke sini untuk menyusun template.</p>
              </div>
            ) : (
              fields.map((field, idx) => {
                const isSelected = selectedIdx === idx;
                return (
                  <motion.div
                    key={field.id}
                    layout={!prefersReduced}
                    transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                    draggable
                    onDragStart={(e) => {
                      setDragIndex(idx);
                      const dt = (e as unknown as React.DragEvent).dataTransfer;
                      if (dt) dt.effectAllowed = 'move';
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragOverCanvas(false);
                      const paletteType = e.dataTransfer.getData('application/x-qgate-palette') as TemplateFieldType;
                      if (paletteType) {
                        addPaletteField(paletteType, idx);
                        return;
                      }
                      if (dragIndex !== null && dragIndex !== idx) {
                        moveField(dragIndex, idx);
                      }
                      setDragIndex(null);
                    }}
                    onClick={() => setSelectedIdx(idx)}
                    className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 transition cursor-pointer ${
                      isSelected
                        ? 'border-teal-500 bg-white dark:bg-slate-900 ring-2 ring-teal-500/25 shadow-sm'
                        : 'border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/70 hover:border-slate-400 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <GripVertical className="w-4 h-4 text-slate-400 shrink-0 cursor-grab" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-teal-300 font-bold">
                            {field.type}
                          </span>
                          <span
                            className={`text-xs truncate ${
                              field.type === 'section'
                                ? 'font-extrabold text-teal-700 dark:text-teal-300'
                                : 'font-semibold text-slate-900 dark:text-white'
                            }`}
                          >
                            {field.label}
                          </span>
                          {field.required && <span className="text-rose-500 font-bold">*</span>}
                        </div>
                        {field.options && field.options.length > 0 && (
                          <p className="text-[10px] text-slate-500 truncate mt-0.5">
                            Opsi: {field.options.join(', ')}
                          </p>
                        )}
                        {field.columns && field.columns.length > 0 && (
                          <p className="text-[10px] text-slate-500 truncate mt-0.5">
                            Kolom: {field.columns.join(' | ')}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveField(idx, idx - 1);
                        }}
                        aria-label="Geser ke atas"
                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === fields.length - 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveField(idx, idx + 1);
                        }}
                        aria-label="Geser ke bawah"
                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          duplicateField(idx);
                        }}
                        aria-label="Duplikasi field"
                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeField(idx);
                        }}
                        aria-label="Hapus field"
                        className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-600 dark:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </motion.div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Field Properties Inspector */}
        <div className="xl:col-span-4 glass-card rounded-2xl p-4 space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
            Properti Elemen Terpilih
          </h3>
          {!selectedField ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
              Klik salah satu elemen di kanvas tengah untuk mengubah label, opsi, atau kolom tabelnya.
            </p>
          ) : (
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                  Tipe Elemen
                </label>
                <select
                  value={selectedField.type}
                  onChange={(e) =>
                    updateSelectedField({ type: e.target.value as TemplateFieldType })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                >
                  {PALETTE_ITEMS.map((p) => (
                    <option key={p.type} value={p.type}>
                      {p.label} ({p.type})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                  Label / Judul Field
                </label>
                <input
                  type="text"
                  value={selectedField.label}
                  onChange={(e) => updateSelectedField({ label: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-semibold text-slate-900 dark:text-white"
                />
              </div>

              {selectedField.type !== 'section' && (
                <>
                  <div>
                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                      Placeholder / Petunjuk Isi
                    </label>
                    <input
                      type="text"
                      value={selectedField.placeholder || ''}
                      onChange={(e) => updateSelectedField({ placeholder: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                    />
                  </div>

                  <label className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedField.required)}
                      onChange={(e) => updateSelectedField({ required: e.target.checked })}
                      className="rounded border-slate-400 text-teal-600"
                    />
                    Wajib diisi saat membuat laporan
                  </label>
                </>
              )}

              {(selectedField.type === 'select' || selectedField.type === 'checkbox_group') && (
                <div>
                  <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                    Daftar Pilihan (pisahkan dengan koma)
                  </label>
                  <textarea
                    rows={3}
                    value={(selectedField.options || []).join(', ')}
                    onChange={(e) =>
                      updateSelectedField({
                        options: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    placeholder="Contoh: Containment, Sortir 100%, Rework"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                  />
                </div>
              )}

              {selectedField.type === 'table' && (
                <div>
                  <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                    Nama Kolom Tabel (pisahkan dengan koma)
                  </label>
                  <textarea
                    rows={3}
                    value={(selectedField.columns || []).join(', ')}
                    onChange={(e) =>
                      updateSelectedField({
                        columns: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    placeholder="Lot, Check Qty, OK, NG, PIC"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Live Preview Panel: real-time from unsaved editor state */}
      <motion.section
        aria-label="Pratinjau langsung template"
        initial={prefersReduced ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: prefersReduced ? 0 : 0.28, ease: [0.22, 1, 0.36, 1] }}
        className="glass-card rounded-2xl p-4 sm:p-5 space-y-3.5"
      >
        <div className="flex flex-wrap items-start sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="relative flex w-8 h-8 rounded-xl items-center justify-center bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 shrink-0">
              <Eye className="w-4 h-4" />
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900">
                {!prefersReduced && (
                  <motion.span
                    className="absolute inset-0 rounded-full bg-emerald-400"
                    animate={{ scale: [1, 2.3], opacity: [0.7, 0] }}
                    transition={{ duration: 1.6, repeat: Infinity, ease: 'easeOut' }}
                  />
                )}
              </span>
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                Pratinjau Langsung Template
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                  Real-time
                </span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Perubahan label, tipe, opsi, kolom, dan urutan field langsung tampil di sini sebelum disimpan.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Mode pratinjau langsung"
              className="inline-flex p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900/80 border border-slate-300/60 dark:border-slate-800"
            >
              {([
                { id: 'form', label: 'Simulasi Form' },
                { id: 'document', label: 'Tampilan Dokumen' },
              ] as const).map((m) => {
                const active = liveMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      hapticTap();
                      setLiveMode(m.id);
                    }}
                    className={`relative px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                      active
                        ? 'text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="cars-live-preview-mode"
                        transition={
                          prefersReduced
                            ? { duration: 0 }
                            : { type: 'spring', stiffness: 420, damping: 32 }
                        }
                        className="absolute inset-0 rounded-lg bg-teal-600 shadow-sm"
                      />
                    )}
                    <span className="relative z-10">{m.label}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() =>
                openTemplatePreview({
                  id: editingId,
                  template_type: templateType,
                  name: name.trim() || 'Pratinjau Template',
                  description: description.trim(),
                  schema_json: fields,
                })
              }
              disabled={fields.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-indigo-500/50 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-[11px] font-bold disabled:opacity-40 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Perbesar</span>
            </button>
          </div>
        </div>

        <div
          className="max-h-[560px] overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3 sm:p-4 text-xs"
          data-lenis-prevent
        >
          <TemplatePreviewBody
            mode={liveMode}
            schema={fields}
            values={liveValues}
            setValues={setLiveValues}
            templateType={templateType}
            templateName={name.trim() || 'Template Tanpa Nama'}
            prefersReduced={prefersReduced}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            {fields.length} elemen &middot;{' '}
            {templateType === 'release_cars' ? 'Release CARS' : 'Shorting Report'}
            {editingId ? ' · mode edit' : ' · draf belum disimpan'}
          </span>
          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Tersinkron otomatis dengan editor
          </span>
        </div>
      </motion.section>

      {/* Live Template Preview Modal */}
      <AnimatePresence>
        {previewTarget && (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Preview Template ${previewTarget.name}`}
            onClick={() => setPreviewTarget(null)}
          >
            <motion.div
              initial={prefersReduced ? false : { opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl glass-modal shadow-2xl overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30">
                      Preview {previewTarget.template_type === 'release_cars' ? 'Release CARS' : 'Shorting Report'}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {previewTarget.schema_json.length} elemen
                    </span>
                  </div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white mt-1">
                    {previewTarget.name}
                  </h3>
                  {previewTarget.description && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">{previewTarget.description}</p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <div className="inline-flex p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-300/60 dark:border-slate-800">
                    {([
                      { id: 'form', label: 'Simulasi Form' },
                      { id: 'document', label: 'Tampilan Dokumen' },
                    ] as const).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPreviewMode(m.id)}
                        className={`relative px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                          previewMode === m.id
                            ? 'bg-teal-600 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewTarget(null)}
                    aria-label="Tutup preview"
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs overscroll-contain" data-lenis-prevent>
                <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/30 px-3.5 py-2 text-[11px] text-indigo-800 dark:text-indigo-200 font-medium">
                  Mode pratinjau interaktif — Anda dapat menguji pengisian kolom di bawah sebelum memakai template untuk laporan resmi.
                </div>
                <TemplatePreviewBody
                  mode={previewMode}
                  schema={previewTarget.schema_json}
                  values={previewValues}
                  setValues={setPreviewValues}
                  templateType={previewTarget.template_type}
                  templateName={previewTarget.name}
                  prefersReduced={prefersReduced}
                />
              </div>

              <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {previewTarget.id
                    ? 'Template tersimpan & siap digunakan.'
                    : 'Simpan template terlebih dahulu agar tersedia permanen di daftar.'}
                </span>
                <div className="flex items-center gap-2">
                  {previewTarget.id && onUseTemplate && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = previewTarget;
                        setPreviewTarget(null);
                        onUseTemplate({
                          id: target.id!,
                          template_type: target.template_type,
                          name: target.name,
                          schema_json: target.schema_json,
                        });
                      }}
                      className="neu-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer"
                    >
                      <FileCheck2 className="w-3.5 h-3.5" />
                      Pakai Template Ini &rarr; Buat Laporan
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPreviewTarget(null)}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Tutup Preview
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
