import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlignLeft,
  ArrowDown,
  ArrowUp,
  Calendar,
  CheckSquare,
  Copy,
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
}

function makeFieldId(type: TemplateFieldType) {
  return `${type}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export const CarsTemplateBuilder: React.FC<CarsTemplateBuilderProps> = ({
  templates,
  onRefresh,
  onNotice,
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
  };

  const startNewTemplate = (type: CarsTemplateType) => {
    hapticTap();
    setEditingId(null);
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
        if (res.item?.id) setEditingId(res.item.id);
        onNotice('success', `Template baru "${name.trim()}" berhasil disimpan.`);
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

          <div className="flex items-center justify-between gap-2">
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
    </div>
  );
};
