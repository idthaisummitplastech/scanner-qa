import React from 'react';

interface SkeletonProps {
  className?: string;
}

/** Base shimmer skeleton block (respects Light/Dark mode and prefers-reduced-motion). */
export const Skeleton: React.FC<SkeletonProps> = ({ className = 'h-4 w-full rounded-lg' }) => (
  <div aria-hidden="true" className={`skeleton-shimmer ${className}`} />
);

/** Full-shell skeleton while checking user session in ProtectedLayout. */
export const AppShellSkeleton: React.FC = () => (
  <div
    role="status"
    aria-busy="true"
    aria-label="Memuat aplikasi"
    className="flex flex-1 min-h-[calc(100vh-3.5rem)] bg-slate-100 dark:bg-[#090d16]"
  >
    <span className="sr-only">Memuat aplikasi System-QGate...</span>
    {/* Left compact glass rail placeholder on desktop */}
    <div className="hidden md:flex w-[68px] shrink-0 flex-col items-center justify-between py-3 px-2 glass-rail">
      <div className="flex flex-col items-center gap-3 w-full">
        <Skeleton className="w-11 h-11 rounded-2xl" />
        <Skeleton className="w-11 h-11 rounded-2xl" />
        <Skeleton className="w-11 h-11 rounded-2xl" />
      </div>
      <div className="flex flex-col items-center gap-2.5 w-full">
        <Skeleton className="w-11 h-7 rounded-xl" />
        <Skeleton className="w-10 h-10 rounded-xl" />
      </div>
    </div>

    {/* Main content skeleton */}
    <div className="flex-1 min-w-0 max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6 w-full">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2 flex-1 max-w-md">
          <Skeleton className="h-3.5 w-28 rounded-full" />
          <Skeleton className="h-7 w-64 rounded-xl" />
          <Skeleton className="h-3.5 w-80 max-w-full rounded-lg" />
        </div>
        <div className="hidden sm:flex items-center gap-2">
          <Skeleton className="h-9 w-24 rounded-xl" />
          <Skeleton className="h-9 w-32 rounded-xl" />
        </div>
      </div>

      <KpiGridSkeleton count={4} />

      <div className="rounded-2xl bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-5 w-44 rounded-lg" />
          <Skeleton className="h-8 w-28 rounded-xl" />
        </div>
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="h-10 w-10 rounded-xl shrink-0" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3.5 w-2/3 rounded-md" />
                <Skeleton className="h-3 w-1/3 rounded-md" />
              </div>
              <Skeleton className="h-6 w-20 rounded-full shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </div>
  </div>
);

/** Grid of KPI metric card skeletons. */
export const KpiGridSkeleton: React.FC<{ count?: number; className?: string }> = ({
  count = 4,
  className = 'grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4',
}) => (
  <div role="status" aria-busy="true" className={className}>
    <span className="sr-only">Memuat ringkasan metrik...</span>
    {Array.from({ length: count }).map((_, i) => (
      <div
        key={i}
        className="rounded-2xl bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-3 w-20 rounded-full" />
          <Skeleton className="h-8 w-8 rounded-xl shrink-0" />
        </div>
        <Skeleton className="h-7 w-24 rounded-lg" />
        <Skeleton className="h-3 w-32 max-w-full rounded-md" />
      </div>
    ))}
  </div>
);

/** Valid HTML `<tr>` rows for rendering skeletons inside a `<tbody>`. */
export const TableRowsSkeleton: React.FC<{
  rows?: number;
  columns?: number;
  label?: string;
}> = ({ rows = 6, columns = 6, label = 'Memuat data tabel...' }) => (
  <>
    {Array.from({ length: rows }).map((_, rowIdx) => (
      <tr
        key={rowIdx}
        role={rowIdx === 0 ? 'status' : undefined}
        aria-busy={rowIdx === 0 ? 'true' : undefined}
        className="border-b border-slate-200/70 dark:border-slate-800/70"
      >
        {Array.from({ length: columns }).map((__, colIdx) => (
          <td key={colIdx} className="px-4 py-3.5">
            {rowIdx === 0 && colIdx === 0 && <span className="sr-only">{label}</span>}
            <div className="space-y-1.5">
              <Skeleton
                className={`h-3.5 rounded-md ${
                  colIdx === 0
                    ? 'w-28'
                    : colIdx === columns - 1
                      ? 'w-16 ml-auto'
                      : (rowIdx + colIdx) % 2 === 0
                        ? 'w-24'
                        : 'w-32'
                }`}
              />
              {colIdx <= 1 && <Skeleton className="h-2.5 w-16 rounded-md opacity-75" />}
            </div>
          </td>
        ))}
      </tr>
    ))}
  </>
);

/** Mobile/list stacked card skeletons (History, Audit, Trouble, Logs, Modals). */
export const DetailCardsSkeleton: React.FC<{
  count?: number;
  label?: string;
  className?: string;
}> = ({ count = 4, label = 'Memuat daftar data...', className = 'space-y-3' }) => (
  <div role="status" aria-busy="true" className={className}>
    <span className="sr-only">{label}</span>
    {Array.from({ length: count }).map((_, i) => (
      <div
        key={i}
        className="rounded-2xl bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-4 space-y-3"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <Skeleton className="w-10 h-10 rounded-xl shrink-0" />
            <div className="space-y-2 flex-1">
              <Skeleton className="h-4 w-44 max-w-full rounded-md" />
              <Skeleton className="h-3 w-28 rounded-md" />
            </div>
          </div>
          <Skeleton className="h-6 w-16 rounded-full shrink-0" />
        </div>
        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
          <Skeleton className="h-3 w-full rounded-md" />
          <Skeleton className="h-3 w-4/5 rounded-md" />
          <Skeleton className="h-3 w-2/3 rounded-md ml-auto" />
        </div>
      </div>
    ))}
  </div>
);

/** Responsive card grid skeleton (Videos, Workstations, Barcodes, SOP, Operator Board). */
export const CardGridSkeleton: React.FC<{
  count?: number;
  colsClass?: string;
  label?: string;
}> = ({
  count = 6,
  colsClass = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4',
  label = 'Memuat kartu data...',
}) => (
  <div role="status" aria-busy="true" className={colsClass}>
    <span className="sr-only">{label}</span>
    {Array.from({ length: count }).map((_, i) => (
      <div
        key={i}
        className="rounded-2xl bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-4 space-y-3"
      >
        <div className="flex items-center gap-3">
          <Skeleton className="w-10 h-10 rounded-xl shrink-0" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-3/4 rounded-md" />
            <Skeleton className="h-3 w-1/2 rounded-md" />
          </div>
        </div>
        <Skeleton className="h-16 w-full rounded-xl" />
        <div className="flex items-center justify-between pt-1">
          <Skeleton className="h-3 w-20 rounded-md" />
          <Skeleton className="h-7 w-20 rounded-lg" />
        </div>
      </div>
    ))}
  </div>
);

/** Executive / Operational Dashboard skeleton with KPI cards + dual chart panels. */
export const DashboardSkeleton: React.FC<{ label?: string }> = ({
  label = 'Memuat dashboard...',
}) => (
  <div
    role="status"
    aria-busy="true"
    className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6"
  >
    <span className="sr-only">{label}</span>
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="space-y-2">
        <Skeleton className="h-3.5 w-32 rounded-full" />
        <Skeleton className="h-7 w-60 rounded-xl" />
        <Skeleton className="h-3.5 w-80 max-w-full rounded-lg" />
      </div>
      <div className="flex items-center gap-2">
        <Skeleton className="h-9 w-28 rounded-xl" />
        <Skeleton className="h-9 w-28 rounded-xl" />
      </div>
    </div>

    <KpiGridSkeleton count={4} />

    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      {[0, 1].map((idx) => (
        <div
          key={idx}
          className="rounded-2xl bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-44 rounded-lg" />
            <Skeleton className="h-6 w-20 rounded-full" />
          </div>
          <div className="h-48 flex items-end gap-3 pt-4">
            {[45, 72, 58, 88, 64, 92, 50].map((pct, barIdx) => (
              <div key={barIdx} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                <div className="w-full flex items-end" style={{ height: `${pct}%` }}>
                  <Skeleton className="w-full h-full rounded-t-lg" />
                </div>
                <Skeleton className="h-2.5 w-8 rounded" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  </div>
);

/** Form page skeleton (InspectionForm, ServerConfigPage). */
export const FormPageSkeleton: React.FC<{ label?: string }> = ({
  label = 'Memuat formulir...',
}) => (
  <div
    role="status"
    aria-busy="true"
    className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6"
  >
    <span className="sr-only">{label}</span>
    <div className="flex items-center justify-between gap-4">
      <div className="space-y-2 flex-1">
        <Skeleton className="h-3.5 w-36 rounded-full" />
        <Skeleton className="h-7 w-64 max-w-full rounded-xl" />
        <Skeleton className="h-3.5 w-96 max-w-full rounded-lg" />
      </div>
      <Skeleton className="h-10 w-28 rounded-xl shrink-0" />
    </div>

    {[0, 1].map((sec) => (
      <div
        key={sec}
        className="rounded-2xl bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5"
      >
        <div className="flex items-center gap-3">
          <Skeleton className="w-9 h-9 rounded-xl shrink-0" />
          <div className="space-y-1.5 flex-1">
            <Skeleton className="h-4 w-44 rounded-md" />
            <Skeleton className="h-3 w-64 max-w-full rounded-md" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, fieldIdx) => (
            <div key={fieldIdx} className="space-y-2">
              <Skeleton className="h-3 w-28 rounded-md" />
              <Skeleton className="h-11 w-full rounded-xl" />
            </div>
          ))}
        </div>
      </div>
    ))}
  </div>
);
