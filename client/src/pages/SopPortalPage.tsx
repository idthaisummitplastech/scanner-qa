import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    AlertCircle,
    BookOpen,
    Download,
    FileDown,
    FileText,
    Loader2,
    Search,
    X,
    ZoomIn,
} from 'lucide-react';
import { apiRequest, buildClientHeaders, downloadAuthenticatedFile, resolveApiUrl } from '../utils/api';
import { toFriendlyErrorMessage } from '../utils/friendlyError';
import { DetailCardsSkeleton, Skeleton } from '../components/Skeleton';

interface SopDocSummary {
    id: string;
    title: string;
    subtitle: string;
    audience: string;
    category: 'pengguna' | 'operasional' | 'teknis';
    has_markdown: boolean;
    has_pdf: boolean;
    has_pptx?: boolean;
    md_size_bytes: number;
    pdf_size_bytes: number;
    pptx_size_bytes?: number;
    updated_at: string;
}

function formatSize(bytes: number): string {
    if (!bytes) return '-';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function renderInlineMarkdown(text: string): React.ReactNode {
    const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
    return tokens.map((tok, idx) => {
        if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
            return (
                <strong key={idx} className="font-semibold text-slate-900 dark:text-white">
                    {tok.slice(2, -2)}
                </strong>
            );
        }
        if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
            return (
                <code
                    key={idx}
                    className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-teal-700 dark:text-teal-300"
                >
                    {tok.slice(1, -1)}
                </code>
            );
        }
        if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
            return (
                <em key={idx} className="italic">
                    {tok.slice(1, -1)}
                </em>
            );
        }
        return tok;
    });
}

const SopAnnotatedImage: React.FC<{
    alt: string;
    srcPath: string;
    onPreview: (url: string, caption: string) => void;
}> = ({ alt, srcPath, onPreview }) => {
    const [blobUrl, setBlobUrl] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        const cleanName = srcPath.replace(/^images\//i, '').trim();
        if (!cleanName || cleanName.includes('/') || cleanName.includes('..')) {
            setFailed(true);
            return;
        }
        let cancelled = false;
        let objectUrl = '';

        fetch(resolveApiUrl(`/sop/asset/${encodeURIComponent(cleanName)}`), {
            headers: buildClientHeaders(),
        })
            .then((res) => {
                if (!res.ok) throw new Error('Asset error');
                return res.blob();
            })
            .then((blob) => {
                if (cancelled) return;
                objectUrl = URL.createObjectURL(blob);
                setBlobUrl(objectUrl);
            })
            .catch(() => {
                if (!cancelled) setFailed(true);
            });

        return () => {
            cancelled = true;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [srcPath]);

    if (failed) {
        return null;
    }

    return (
        <figure className="my-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 p-2.5 shadow-sm">
            {blobUrl ? (
                <button
                    type="button"
                    onClick={() => onPreview(blobUrl, alt)}
                    className="group relative block w-full overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                    title="Klik untuk memperbesar gambar SOP"
                >
                    <img
                        src={blobUrl}
                        alt={alt}
                        loading="lazy"
                        className="w-full h-auto block transition-transform duration-200 group-hover:scale-[1.01]"
                    />
                    <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-slate-900/80 px-2.5 py-1 text-[11px] font-semibold text-white opacity-0 group-hover:opacity-100 transition-opacity">
                        <ZoomIn className="w-3.5 h-3.5" /> Perbesar
                    </span>
                </button>
            ) : (
                <Skeleton className="h-56 w-full rounded-lg" />
            )}
            {alt && (
                <figcaption className="mt-2 text-center text-xs italic text-slate-600 dark:text-slate-400">
                    Gambar: {alt}
                </figcaption>
            )}
        </figure>
    );
};

export const SopPortalPage: React.FC = () => {
    const [docs, setDocs] = useState<SopDocSummary[]>([]);
    const [selectedId, setSelectedId] = useState<string>('');
    const [content, setContent] = useState<string>('');
    const [loadingList, setLoadingList] = useState(true);
    const [loadingDoc, setLoadingDoc] = useState(false);
    const [downloading, setDownloading] = useState<string | null>(null);
    const [searchQ, setSearchQ] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [previewImage, setPreviewImage] = useState<{ url: string; caption: string } | null>(null);

    const loadList = useCallback(async () => {
        setLoadingList(true);
        setError(null);
        try {
            const res = await apiRequest<{ items: SopDocSummary[] }>('/sop/list');
            const list = res.items || [];
            setDocs(list);
            if (list.length > 0) {
                setSelectedId((prev) => prev || list[0].id);
            }
        } catch (err) {
            setError(toFriendlyErrorMessage(err, 'Gagal memuat daftar dokumen SOP.'));
        } finally {
            setLoadingList(false);
        }
    }, []);

    useEffect(() => {
        void loadList();
    }, [loadList]);

    const readerRef = React.useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (!selectedId) return;
        readerRef.current?.scrollTo({ top: 0 });
        let cancelled = false;
        const loadContent = async () => {
            setLoadingDoc(true);
            try {
                const res = await apiRequest<{ content: string }>(`/sop/content/${selectedId}`);
                if (!cancelled) setContent(res.content || '');
            } catch (err) {
                if (!cancelled) {
                    setContent('');
                    setError(toFriendlyErrorMessage(err, 'Gagal membuka isi dokumen SOP.'));
                }
            } finally {
                if (!cancelled) setLoadingDoc(false);
            }
        };
        void loadContent();
        return () => {
            cancelled = true;
        };
    }, [selectedId]);

    const selectedDoc = useMemo(
        () => docs.find((d) => d.id === selectedId) || null,
        [docs, selectedId]
    );

    const handleDownload = async (doc: SopDocSummary, format: 'pdf' | 'pptx' | 'md') => {
        const busyKey = `${doc.id}:${format}`;
        setDownloading(busyKey);
        setError(null);
        try {
            const ext = format === 'pdf' ? 'pdf' : format === 'pptx' ? 'pptx' : 'md';
            await downloadAuthenticatedFile(
                `/sop/download/${doc.id}?format=${format}`,
                `${doc.id}.${ext}`
            );
        } catch (err) {
            setError(toFriendlyErrorMessage(err, `Gagal mengunduh file SOP (${format.toUpperCase()}).`));
        } finally {
            setDownloading(null);
        }
    };

    type SopBlock =
        | { kind: 'table'; headers: string[]; rows: string[][] }
        | { kind: 'line'; text: string };

    const renderedBlocks = useMemo<SopBlock[]>(() => {
        const lines = content.split(/\r?\n/);
        const q = searchQ.trim().toLowerCase();
        const filtered = q
            ? lines.filter((ln) => ln.toLowerCase().includes(q) || ln.startsWith('#'))
            : lines;

        const blocks: SopBlock[] = [];
        let i = 0;
        while (i < filtered.length) {
            const raw = filtered[i];
            const trimmed = raw.trim();
            if (trimmed.startsWith('|')) {
                const tableRaw: string[] = [];
                while (i < filtered.length && filtered[i].trim().startsWith('|')) {
                    tableRaw.push(filtered[i].trim());
                    i++;
                }
                const parsed = tableRaw
                    .filter((ln) => !/^\|[\s:|-]+\|$/.test(ln))
                    .map((ln) =>
                        ln
                            .slice(1, ln.endsWith('|') ? -1 : undefined)
                            .split('|')
                            .map((c) => c.trim())
                    );
                if (parsed.length > 0) {
                    const [headers, ...rows] = parsed;
                    blocks.push({ kind: 'table', headers, rows });
                    continue;
                }
            }
            blocks.push({ kind: 'line', text: raw });
            i++;
        }
        return blocks;
    }, [content, searchQ]);

    return (
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 py-4 sm:py-6 space-y-5">
            <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                        <BookOpen className="w-6 h-6 text-teal-600 dark:text-teal-400 shrink-0" />
                        <span>Panduan Pengguna &amp; SOP System-QGate</span>
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-0.5">
                        Baca panduan langsung di aplikasi atau unduh versi PDF resmi untuk dicetak dan dibagikan ke Operator, Leader, Supervisor, Admin QC, dan GM.
                    </p>
                </div>
            </header>

            {error && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs sm:text-sm text-rose-800 dark:text-rose-200 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            {loadingList ? (
                <div role="status" aria-busy="true" className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <span className="sr-only">Memuat daftar dokumen SOP...</span>
                    <div className="lg:col-span-4">
                        <DetailCardsSkeleton count={2} label="Memuat daftar dokumen SOP..." />
                    </div>
                    <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-4">
                        <Skeleton className="h-6 w-2/3 rounded-lg" />
                        <Skeleton className="h-4 w-full rounded" />
                        <Skeleton className="h-4 w-11/12 rounded" />
                        <Skeleton className="h-4 w-4/5 rounded" />
                        <div className="pt-3 space-y-2.5">
                            <Skeleton className="h-5 w-1/3 rounded-lg" />
                            <Skeleton className="h-3.5 w-full rounded" />
                            <Skeleton className="h-3.5 w-5/6 rounded" />
                            <Skeleton className="h-3.5 w-3/4 rounded" />
                        </div>
                    </div>
                </div>
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    {/* Left: SOP Document Selector + Download Cards */}
                    <div className="lg:col-span-4 space-y-3 lg:sticky lg:top-20 lg:self-start">
                        {docs.map((doc) => {
                            const active = doc.id === selectedId;
                            return (
                                <div
                                    key={doc.id}
                                    onClick={() => setSelectedId(doc.id)}
                                    className={`rounded-xl border p-4 cursor-pointer transition space-y-2.5 ${
                                        active
                                            ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/25 shadow-sm'
                                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-slate-300 dark:hover:border-slate-700'
                                    }`}
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <span className="rounded-md bg-slate-200/80 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700 dark:text-slate-300">
                                            {doc.category === 'pengguna'
                                                ? 'SOP Pengguna'
                                                : doc.category === 'teknis'
                                                  ? 'PRD & Arsitektur'
                                                  : 'SOP Operasional'}
                                        </span>
                                        <span className="text-[10px] text-slate-500">
                                            Update {new Date(doc.updated_at).toLocaleDateString('id-ID')}
                                        </span>
                                    </div>
                                    <h2 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                                        {doc.title}
                                    </h2>
                                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                                        {doc.subtitle}
                                    </p>
                                    <div className="text-[11px] text-slate-500">
                                        <strong>Untuk:</strong> {doc.audience}
                                    </div>
                                    <div className="flex flex-wrap gap-2 pt-1">
                                        {doc.has_pdf && (
                                            <button
                                                type="button"
                                                disabled={downloading === `${doc.id}:pdf`}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    void handleDownload(doc, 'pdf');
                                                }}
                                                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-60 px-3 py-1.5 text-xs font-semibold text-white"
                                            >
                                                {downloading === `${doc.id}:pdf` ? (
                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                ) : (
                                                    <FileDown className="w-3.5 h-3.5" />
                                                )}
                                                Unduh PDF ({formatSize(doc.pdf_size_bytes)})
                                            </button>
                                        )}
                                        {doc.has_pptx && (
                                            <button
                                                type="button"
                                                disabled={downloading === `${doc.id}:pptx`}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    void handleDownload(doc, 'pptx');
                                                }}
                                                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 px-3 py-1.5 text-xs font-semibold text-white"
                                            >
                                                {downloading === `${doc.id}:pptx` ? (
                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                ) : (
                                                    <FileDown className="w-3.5 h-3.5" />
                                                )}
                                                Unduh PPTX ({formatSize(doc.pptx_size_bytes || 0)})
                                            </button>
                                        )}
                                        {doc.has_markdown && (
                                            <button
                                                type="button"
                                                disabled={downloading === `${doc.id}:md`}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    void handleDownload(doc, 'md');
                                                }}
                                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
                                            >
                                                <Download className="w-3.5 h-3.5" />
                                                Versi Teks (.md)
                                            </button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    {/* Right: Interactive Reader */}
                    <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden flex flex-col">
                        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-slate-50/80 dark:bg-slate-900/50">
                            <div className="flex items-center gap-2 min-w-0">
                                <FileText className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                                <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                    {selectedDoc?.title || 'Pilih dokumen SOP'}
                                </span>
                            </div>
                            <div className="relative w-full sm:w-64">
                                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    value={searchQ}
                                    onChange={(e) => setSearchQ(e.target.value)}
                                    placeholder="Cari topik di dalam SOP..."
                                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white"
                                />
                            </div>
                        </div>

                        <div
                            ref={readerRef}
                            id="sop-reader-content"
                            data-lenis-prevent
                            data-lenis-prevent-wheel
                            data-lenis-prevent-touch
                            tabIndex={0}
                            className="p-5 sm:p-6 overflow-y-auto overscroll-contain max-h-[72vh] space-y-2 text-xs sm:text-[13px] leading-relaxed text-slate-800 dark:text-slate-200 focus:outline-none"
                        >
                            {loadingDoc ? (
                                <div role="status" aria-busy="true" className="space-y-4 py-2">
                                    <span className="sr-only">Membuka dokumen SOP...</span>
                                    <Skeleton className="h-6 w-3/5 rounded-lg" />
                                    <div className="space-y-2">
                                        <Skeleton className="h-3.5 w-full rounded" />
                                        <Skeleton className="h-3.5 w-11/12 rounded" />
                                        <Skeleton className="h-3.5 w-4/5 rounded" />
                                    </div>
                                    <Skeleton className="h-5 w-2/5 rounded-lg mt-4" />
                                    <div className="space-y-2">
                                        <Skeleton className="h-3.5 w-full rounded" />
                                        <Skeleton className="h-3.5 w-5/6 rounded" />
                                        <Skeleton className="h-3.5 w-2/3 rounded" />
                                    </div>
                                </div>
                            ) : (
                                renderedBlocks.map((block, i) => {
                                    if (block.kind === 'table') {
                                        return (
                                            <div key={i} className="my-2.5 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                                                <table className="w-full text-left border-collapse text-xs">
                                                    <thead>
                                                        <tr className="bg-slate-900 dark:bg-slate-800 text-white">
                                                            {block.headers.map((h, hi) => (
                                                                <th key={hi} className="px-3 py-2 font-semibold border-b border-slate-700 whitespace-nowrap">
                                                                    {renderInlineMarkdown(h)}
                                                                </th>
                                                            ))}
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                                                        {block.rows.map((r, ri) => (
                                                            <tr
                                                                key={ri}
                                                                className={ri % 2 === 1 ? 'bg-slate-50/80 dark:bg-slate-900/50' : 'bg-white dark:bg-[#0f172a]'}
                                                            >
                                                                {r.map((cell, ci) => (
                                                                    <td key={ci} className="px-3 py-2 align-top text-slate-700 dark:text-slate-200">
                                                                        {renderInlineMarkdown(cell)}
                                                                    </td>
                                                                ))}
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        );
                                    }
                                    const line = block.text;
                                    const trimmed = line.trim();
                                    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
                                    if (imgMatch) {
                                        return (
                                            <SopAnnotatedImage
                                                key={i}
                                                alt={imgMatch[1]}
                                                srcPath={imgMatch[2]}
                                                onPreview={(url, caption) => setPreviewImage({ url, caption })}
                                            />
                                        );
                                    }
                                    if (line.startsWith('# ')) {
                                        return (
                                            <h1 key={i} className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white pt-2 pb-1 border-b border-slate-200 dark:border-slate-800">
                                                {renderInlineMarkdown(line.slice(2))}
                                            </h1>
                                        );
                                    }
                                    if (line.startsWith('## ')) {
                                        return (
                                            <h2 key={i} className="text-base font-bold text-teal-700 dark:text-teal-300 pt-4">
                                                {renderInlineMarkdown(line.slice(3))}
                                            </h2>
                                        );
                                    }
                                    if (line.startsWith('### ')) {
                                        return (
                                            <h3 key={i} className="text-sm font-bold text-slate-900 dark:text-white pt-2.5">
                                                {renderInlineMarkdown(line.slice(4))}
                                            </h3>
                                        );
                                    }
                                    if (trimmed.startsWith('> ')) {
                                        return (
                                            <div key={i} className="rounded-lg border-l-4 border-teal-500 bg-teal-50/70 dark:bg-teal-950/30 px-3 py-2 text-slate-800 dark:text-slate-200">
                                                {renderInlineMarkdown(trimmed.slice(2))}
                                            </div>
                                        );
                                    }
                                    if (/^\s{2,}[-*]\s+/.test(line)) {
                                        return (
                                            <div key={i} className="pl-8 relative">
                                                <span className="absolute left-5 text-slate-400">◦</span>
                                                <span>{renderInlineMarkdown(trimmed.slice(2))}</span>
                                            </div>
                                        );
                                    }
                                    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                                        return (
                                            <div key={i} className="pl-4 relative">
                                                <span className="absolute left-1 text-teal-600 dark:text-teal-400">•</span>
                                                <span>{renderInlineMarkdown(trimmed.slice(2))}</span>
                                            </div>
                                        );
                                    }
                                    if (/^\d+\.\s/.test(trimmed)) {
                                        const isSubNum = /^\s{2,}\d+\.\s/.test(line);
                                        return (
                                            <div key={i} className={isSubNum ? 'pl-6' : 'pl-2'}>
                                                {renderInlineMarkdown(trimmed)}
                                            </div>
                                        );
                                    }
                                    if (trimmed === '---') {
                                        return <hr key={i} className="border-slate-200 dark:border-slate-800 my-3" />;
                                    }
                                    if (!trimmed) {
                                        return <div key={i} className="h-1" />;
                                    }
                                    return <p key={i}>{renderInlineMarkdown(line)}</p>;
                                })
                            )}
                        </div>
                    </div>
                </div>
            )}

            {previewImage && (
                <div
                    role="dialog"
                    aria-modal="true"
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
                    onClick={() => setPreviewImage(null)}
                >
                    <div
                        className="relative max-w-6xl w-full rounded-2xl border border-slate-700 bg-white dark:bg-slate-900 p-3 shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between gap-3 pb-2 border-b border-slate-200 dark:border-slate-800">
                            <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                                {previewImage.caption || 'Pratinjau Gambar SOP'}
                            </p>
                            <button
                                type="button"
                                onClick={() => setPreviewImage(null)}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                                aria-label="Tutup pratinjau"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div
                            data-lenis-prevent
                            data-lenis-prevent-wheel
                            data-lenis-prevent-touch
                            className="mt-2 max-h-[82vh] overflow-auto overscroll-contain rounded-lg bg-slate-100 dark:bg-slate-950"
                        >
                            <img
                                src={previewImage.url}
                                alt={previewImage.caption}
                                className="w-full h-auto block"
                            />
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
