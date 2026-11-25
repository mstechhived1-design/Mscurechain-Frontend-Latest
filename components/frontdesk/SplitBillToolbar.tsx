'use client';

import React from 'react';
import type {
    SplitBillCategory,
    SplitBillSection,
    PaymentModeSplitSection,
} from '@/lib/utils/print-transaction-report';

export type SplitDimension = 'category' | 'paymentMode';

interface SplitBillToolbarProps {
    dimension: SplitDimension;
    onChangeDimension: (dim: SplitDimension) => void;
    sections: SplitBillSection[];
    selectedCategory: SplitBillCategory;
    onSelectCategory: (cat: SplitBillCategory) => void;
    paymentModeSections: PaymentModeSplitSection[];
    selectedModeKey: string;
    onSelectModeKey: (modeKey: string) => void;
}

const fmtINR = (val: number) =>
    `₹${Math.round(val || 0).toLocaleString('en-IN')}`;

export default function SplitBillToolbar({
    dimension,
    onChangeDimension,
    sections,
    selectedCategory,
    onSelectCategory,
    paymentModeSections,
    selectedModeKey,
    onSelectModeKey,
}: SplitBillToolbarProps) {
    const totalCombined = sections.reduce((sum, s) => sum + s.totals.grandTotal, 0);
    const totalPaidByModes = paymentModeSections.reduce((sum, m) => sum + m.totalAmount, 0);

    return (
        <div className="space-y-2">
            {/* Top row: Split dimension switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-xl border border-slate-200">
                    <button
                        type="button"
                        onClick={() => onChangeDimension('category')}
                        className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                            dimension === 'category'
                                ? 'bg-white text-indigo-700 shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                        By Department (Hospital / Pharma / Lab)
                    </button>
                    <button
                        type="button"
                        onClick={() => onChangeDimension('paymentMode')}
                        className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                            dimension === 'paymentMode'
                                ? 'bg-white text-teal-700 shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                        By Payment Mode (Cash / UPI / Card)
                    </button>
                </div>
                <span className="text-[10px] font-semibold text-slate-400">
                    {dimension === 'category' ? 'Insurance TPA Category Split' : 'Receipt Payment Mode Split'}
                </span>
            </div>

            {/* Bottom row: Specific split pills */}
            {dimension === 'category' ? (
                <div className="flex flex-wrap items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => onSelectCategory('all')}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer border ${
                            selectedCategory === 'all'
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                    >
                        All Split Bills ({sections.length}) • {fmtINR(totalCombined)}
                    </button>
                    {sections.map((sec) => (
                        <button
                            key={sec.category}
                            type="button"
                            onClick={() => onSelectCategory(sec.category)}
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer border ${
                                selectedCategory === sec.category
                                    ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                        >
                            {sec.label} ({sec.itemCount}) • {fmtINR(sec.totals.grandTotal)}
                        </button>
                    ))}
                </div>
            ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                    {paymentModeSections.length > 0 ? (
                        <>
                            <button
                                type="button"
                                onClick={() => onSelectModeKey('all')}
                                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer border ${
                                    selectedModeKey === 'all'
                                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                            >
                                All Modes ({paymentModeSections.length}) • {fmtINR(totalPaidByModes)}
                            </button>
                            {paymentModeSections.map((m) => (
                                <button
                                    key={m.modeKey}
                                    type="button"
                                    onClick={() => onSelectModeKey(m.modeKey)}
                                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer border ${
                                        selectedModeKey === m.modeKey
                                            ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                    }`}
                                >
                                    {m.label} ({m.receiptCount}) • {fmtINR(m.totalAmount)}
                                </button>
                            ))}
                        </>
                    ) : (
                        <span className="text-[11px] font-semibold text-amber-600 bg-amber-50 border border-amber-200 px-3 py-1 rounded-lg">
                            No paid receipts found to split by Cash / UPI / Card.
                        </span>
                    )}
                </div>
            )}
        </div>
    );
}
