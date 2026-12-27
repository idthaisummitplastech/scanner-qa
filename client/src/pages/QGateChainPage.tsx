import React, { useState } from 'react';
import { GitBranch } from 'lucide-react';
import { ProcessFlowBuilder } from '../components/ProcessFlowBuilder';

export const QGateChainPage: React.FC = () => {
    const [plant, setPlant] = useState<'KIIC' | 'GIIC'>('KIIC');

    return (
        <div className="space-y-5 pb-10">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-teal-500/30 bg-teal-500/15 text-teal-600 dark:text-teal-400">
                        <GitBranch className="h-5 w-5" />
                    </div>
                    <div>
                        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
                            Alur Q-Gate Chain
                        </h1>
                        <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
                            Susun urutan Area per tahap (drag-and-drop), tautkan ke Part Number, dan atur default Area Asal per Jenis NG.
                        </p>
                    </div>
                </div>

                <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
                    {(['KIIC', 'GIIC'] as const).map((p) => (
                        <button
                            key={p}
                            type="button"
                            onClick={() => setPlant(p)}
                            className={`rounded-lg px-4 py-1.5 text-xs font-bold transition ${
                                plant === p
                                    ? 'bg-teal-600 text-white shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                            }`}
                        >
                            Plant {p}
                        </button>
                    ))}
                </div>
            </div>

            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#0f172a] md:p-5">
                <ProcessFlowBuilder plant={plant} />
            </section>
        </div>
    );
};
