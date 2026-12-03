'use client';

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Plus, Trash2, FileText, Stethoscope, Bed, Pill, Wrench, FlaskConical, CreditCard, Printer, Calendar, Search, Activity, RefreshCw, UserCheck, Save, UserCog, ArrowRightLeft, Clock, Check, CheckCircle, Eye, X, SlidersHorizontal, ChevronDown, Layers } from 'lucide-react';
import { hospitalAdminService } from '@/lib/integrations/services/hospitalAdmin.service';
import { helpdeskService } from '@/lib/integrations/services/helpdesk.service';
import { ipdService } from '@/lib/integrations/services/ipd.service';
import { renderToStaticMarkup } from 'react-dom/server';
import MainHeader from '@/components/printers/MainHeader';
import MainFooter from '@/components/printers/MainFooter';
import { generateTransactionReportHTML, generateSplitBillsHTML, getSplitBillSections, generatePaymentModeSplitBillsHTML, getPaymentModeSplitSections, SplitBillCategory, SplitBillSection, PaymentModeSplitSection } from '@/lib/utils/print-transaction-report';
import SplitBillToolbar, { SplitDimension } from '@/components/frontdesk/SplitBillToolbar';
import { generateDischargeSummaryHTML, DischargeSummaryData } from '@/lib/utils/print-discharge-summary';
import { printHtmlContent } from '@/lib/print-utils';
import DischargeSummaryView from '@/components/frontdesk/DischargeSummaryView';
import ReportFormatToggle, { ReportTemplateFormat } from '@/components/frontdesk/ReportFormatToggle';
import { formatPatientNameWithPrefix, formatPatientDisplayName } from '@/lib/utils/name-utils';
import { formatReportDateTime, resolveReportTimestamp } from '@/lib/utils/date-utils';
import { useAuthStore } from '@/stores/authStore';
import { DiscountMetaFields, useDiscountMeta } from '@/components/shared/DiscountMetaFields';
import { validateDiscountMeta } from '@/lib/utils/discount-utils';
import { useSearchParams, useParams, useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import PatientSearchDropdown from '@/components/shared/PatientSearchDropdown';
import { apiClient } from '@/lib/integrations/api/apiClient';
import ClockTimePicker from '@/components/ui/ClockTimePicker';
import PrintReceiptPreviewModal from '@/components/common/PrintReceiptPreviewModal';

export interface DetailedMedicineItem {
    medicineName: string;
    quantity: number;
    rate: number;
    amount: number;
    batchNo?: string;
    expiryDate?: string;
    invoiceNumber?: string;
    date?: string;
    sourceDesc?: string;
}

interface DoctorCharge { id: string; code?: string; date?: string; doctorName: string; specialization: string; rate: number; visits: number; amount?: number; }
interface AdmissionCharge { id: string; code?: string; date?: string; chargeType: string; description: string; rate: number; days: number | string; amount?: number; }
interface MedCharge { id: string; code?: string; date?: string; medicineName: string; rate: number; quantity: number; amount?: number; prescriptionSource?: 'DOCTOR_DIGITAL' | 'DIRECT_PHARMACY'; invoiceNumber?: string; detailedItems?: DetailedMedicineItem[]; }
interface ServiceCharge { id: string; code?: string; date?: string; serviceName: string; rate: number; quantity: number | string; amount?: number; isMerged?: boolean; rawChargeId?: string; }
interface DiagCharge { id: string; code?: string; date?: string; testName: string; rate: number; quantity: number; amount?: number; category?: 'investigation' | 'radiology'; }
interface Payment { id: string; receiptNo: string; date: string; mode: string; status: string; amount: number; paymentDetails?: { cash?: number; upi?: number; card?: number; bankTransfer?: number; }; }

const uid = () => Math.random().toString(36).slice(2, 9);
const genReceipt = () => 'RCP-' + Date.now().toString().slice(-7);
const fmt = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const parseDurationToMins = (desc: string): { baseName: string; totalMins: number; isQty: boolean; qtyVal: number } => {
    const qtyMatch = desc.match(/\((?:Qty\/Days|Qty|Days):\s*([0-9.]+)\)/i);
    if (qtyMatch) {
        const qty = parseFloat(qtyMatch[1]);
        const base = desc.replace(/\s*\((?:Qty\/Days|Qty|Days):\s*[0-9.]+\)/i, '').trim();
        return { baseName: base, totalMins: qty * 24 * 60, isQty: true, qtyVal: qty };
    }
    const durMatch = desc.match(/\(([^)]+)\)\s*$/);
    if (durMatch) {
        const inner = durMatch[1];
        const days = inner.match(/(\d+)\s*DAYS?/i)?.[1] || '0';
        const hours = inner.match(/(\d+)\s*HOURS?/i)?.[1] || '0';
        const mins = inner.match(/(\d+)\s*MIN/i)?.[1] || '0';
        const totalMins = parseInt(days) * 24 * 60 + parseInt(hours) * 60 + parseInt(mins);
        if (totalMins > 0) {
            const base = desc.replace(/\s*\([^)]+\)\s*$/, '').trim();
            return { baseName: base, totalMins, isQty: false, qtyVal: 0 };
        }
    }
    return { baseName: desc.trim(), totalMins: 0, isQty: false, qtyVal: 0 };
};

export const formatMinsToReadable = (totalMins: number): string => {
    const d = Math.floor(totalMins / (24 * 60));
    const h = Math.floor((totalMins % (24 * 60)) / 60);
    const m = totalMins % 60;
    const parts: string[] = [];
    if (d > 0) parts.push(`${d}DAYS`);
    if (h > 0) parts.push(`${h}HOURS`);
    if (m > 0) parts.push(`${m}MINS`);
    return parts.length > 0 ? parts.join(' ') : '0HOURS';
};

export const formatDateTimeWithBrackets = (d: any): string => formatReportDateTime(d);

export const formatExpiryDisplay = (expiry?: string | Date): string => {
    if (!expiry) return '—';
    try {
        const str = String(expiry).trim();
        if (!str || str === '0' || ['null', 'undefined', 'n/a', '-', '--'].includes(str.toLowerCase())) {
            return '—';
        }
        if (/^\d{1,2}[\/\-]\d{2,4}$/.test(str) || /^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}$/.test(str)) {
            return str;
        }
        const d = new Date(expiry);
        if (isNaN(d.getTime())) {
            return str.replace(/T.*$/, '').trim();
        }
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const day = String(d.getDate()).padStart(2, '0');
        const month = months[d.getMonth()];
        const year = d.getFullYear();
        return `${day} ${month} ${year}`;
    } catch {
        return String(expiry);
    }
};

export const formatBatchDisplay = (batch?: string): string => {
    if (!batch || batch === '0' || ['null', 'undefined', 'n/a', '-', '--'].includes(batch.trim().toLowerCase())) {
        return '—';
    }
    return batch.trim();
};

export const parseRowDate = (val: any, fallback?: any): Date => {
    if (val) {
        if (val instanceof Date && !isNaN(val.getTime())) return val;
        if (typeof val === 'string') {
            const trimmed = val.trim();
            const dmyMatch = trimmed.match(/^(\d{1,2})[-/]([A-Za-z]{3}|\d{1,2})[-/](\d{4})(?:\s*(?:\(?(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?\)?)?)?/i);
            if (dmyMatch) {
                const day = parseInt(dmyMatch[1], 10);
                const monthPart = dmyMatch[2];
                const year = parseInt(dmyMatch[3], 10);
                let monthIdx = -1;
                if (/^[A-Za-z]+$/.test(monthPart)) {
                    const monthNames = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
                    monthIdx = monthNames.indexOf(monthPart.toLowerCase());
                } else {
                    monthIdx = parseInt(monthPart, 10) - 1;
                }
                if (monthIdx >= 0 && monthIdx <= 11) {
                    let h = dmyMatch[4] ? parseInt(dmyMatch[4], 10) : 0;
                    const m = dmyMatch[5] ? parseInt(dmyMatch[5], 10) : 0;
                    const ampm = dmyMatch[6]?.toUpperCase();
                    if (ampm === 'PM' && h < 12) h += 12;
                    if (ampm === 'AM' && h === 12) h = 0;
                    const parsed = new Date(year, monthIdx, day, h, m);
                    if (!isNaN(parsed.getTime())) return parsed;
                }
            }
            const d = new Date(trimmed);
            if (!isNaN(d.getTime())) return d;
        }
    }
    if (fallback) {
        const fb = parseRowDate(fallback, null);
        if (fb && !isNaN(fb.getTime())) return fb;
    }
    return new Date();
};

export const calculateAdmissionStayHelper = (
    startDateStr: string | undefined | null,
    rate: number,
    dischargeDateStr?: string | null
) => {
    if (!startDateStr) return null;
    const start = parseRowDate(startDateStr);
    if (!start || isNaN(start.getTime())) return null;

    const cutoff = dischargeDateStr ? parseRowDate(dischargeDateStr) : new Date();
    const end = cutoff.getTime() > start.getTime() ? cutoff : start;
    const diffMs = Math.max(0, end.getTime() - start.getTime());
    const diffHours = diffMs / (1000 * 60 * 60);
    const fullDays = Math.floor(diffHours / 24);
    const remainingMs = diffMs % (1000 * 60 * 60 * 24);
    const remainingHours = remainingMs / (1000 * 60 * 60);
    const ceilRemainingHours = Math.ceil(remainingHours);

    const safeRate = Number(rate) || 0;
    const hourlyRate = safeRate > 0 ? safeRate / 24 : 0;

    let charge: number;
    if (diffHours < 1) {
        const chargeableHours = Math.max(1, Math.ceil(diffHours));
        charge = Math.round(chargeableHours * hourlyRate);
    } else if (ceilRemainingHours === 24) {
        charge = (fullDays + 1) * safeRate;
    } else {
        const remainderCharge = Math.min(safeRate, Math.round(ceilRemainingHours * hourlyRate));
        charge = (fullDays * safeRate) + remainderCharge;
    }

    let readableDuration: string;
    if (fullDays > 0) {
        readableDuration = `${fullDays} Days${ceilRemainingHours > 0 ? `, ${ceilRemainingHours} Hours` : ''}`;
    } else if (ceilRemainingHours >= 1) {
        readableDuration = `${ceilRemainingHours} Hours`;
    } else {
        readableDuration = `${Math.max(1, Math.ceil(diffMs / (1000 * 60)))} Mins`;
    }

    return {
        readableDuration,
        charge,
        diffHours,
        fullDays,
        ceilRemainingHours,
    };
};

export const parseDaysStringToAmount = (daysStr: string | number, rate: number): { daysDisplay: string | number; amount: number } => {
    const safeRate = Number(rate) || 0;
    if (typeof daysStr === 'number') {
        return { daysDisplay: daysStr, amount: Math.round(safeRate * daysStr) };
    }
    const str = String(daysStr).trim();
    const num = parseFloat(str);
    if (!isNaN(num) && String(num) === str) {
        return { daysDisplay: num, amount: Math.round(safeRate * num) };
    }

    const daysMatch = str.match(/(\d+)\s*Days?/i);
    const hoursMatch = str.match(/(\d+)\s*Hours?/i);
    const minsMatch = str.match(/(\d+)\s*Mins?/i);

    const d = daysMatch ? parseInt(daysMatch[1], 10) : 0;
    const h = hoursMatch ? parseInt(hoursMatch[1], 10) : 0;
    const m = minsMatch ? parseInt(minsMatch[1], 10) : 0;

    if (d === 0 && h === 0 && m === 0) {
        return { daysDisplay: str, amount: safeRate };
    }

    const hourlyRate = safeRate > 0 ? safeRate / 24 : 0;
    const hourCost = Math.min(safeRate, Math.round(h * hourlyRate));
    const minCost = (d === 0 && h === 0 && m > 0) ? Math.round(hourlyRate) : 0;
    const total = (d * safeRate) + hourCost + minCost;

    return { daysDisplay: str, amount: total };
};

interface EditableDateTimeCellProps {
    value?: string;
    fallback?: string;
    onChange: (isoString: string) => void;
}

const EditableDateTimeCell = ({ value, fallback, onChange }: EditableDateTimeCellProps) => {
    const [isClockOpen, setIsClockOpen] = useState(false);
    const dateObj = React.useMemo(() => parseRowDate(value, fallback), [value, fallback]);

    const yyyy = dateObj.getFullYear();
    const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
    const dd = String(dateObj.getDate()).padStart(2, '0');
    const inputDateValue = `${yyyy}-${mm}-${dd}`;

    let hours = dateObj.getHours();
    const minutes = String(dateObj.getMinutes()).padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;
    const timeFormatted = `${String(hours).padStart(2, '0')}:${minutes} ${ampm}`;

    const handleDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!e.target.value) return;
        const [y, m, d] = e.target.value.split('-').map(Number);
        const updated = new Date(y, m - 1, d, dateObj.getHours(), dateObj.getMinutes(), 0);
        onChange(updated.toISOString());
    };

    const handleTimeSave = (h24: number, min: number) => {
        const updated = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate(), h24, min, 0);
        onChange(updated.toISOString());
    };

    return (
        <div className="flex items-center gap-1.5 whitespace-nowrap">
            <input
                type="date"
                value={inputDateValue}
                onChange={handleDateChange}
                className="text-[10px] font-bold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg px-2 py-1 outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer shadow-2xs"
                title="Change Date"
            />
            <button
                type="button"
                onClick={() => setIsClockOpen(true)}
                className="flex items-center gap-1 text-[10px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg px-2 py-1 transition-all shadow-2xs cursor-pointer active:scale-95"
                title="Change Time with Clock Dial"
            >
                <Clock className="w-3 h-3 text-indigo-600 shrink-0" />
                <span>{timeFormatted}</span>
            </button>
            <ClockTimePicker
                isOpen={isClockOpen}
                initialHour24={dateObj.getHours()}
                initialMinute={dateObj.getMinutes()}
                onSave={handleTimeSave}
                onClose={() => setIsClockOpen(false)}
            />
        </div>
    );
};

export const cleanString = (val: any, fallback: string = ''): string => {
    if (!val) return fallback;
    if (typeof val === 'string') {
        const trimmed = val.trim();
        if (trimmed === '[object Object]' || trimmed === 'object Object') return fallback;
        return trimmed;
    }
    if (typeof val === 'object') {
        return (
            cleanString(val.testName) ||
            cleanString(val.name) ||
            cleanString(val.title) ||
            cleanString(val.description) ||
            cleanString(val.serviceName) ||
            cleanString(val.medicineName) ||
            cleanString(val.doctorName) ||
            cleanString(val.chargeType) ||
            fallback
        );
    }
    return String(val);
};

export const normalizeDoctor = (d: any, idx: number = 0): DoctorCharge => {
    let doctorName = cleanString(d?.doctorName || d?.name || d?.serviceName, 'Doctor Consultation');
    let amount = Number(d?.amount !== undefined ? d?.amount : (Number(d?.rate || 0) * Number(d?.visits || d?.quantity || 1)));
    let visits = Number(d?.visits !== undefined && d?.visits > 0 ? d.visits : (d?.quantity || 1));
    let rate = Number(d?.rate !== undefined ? d?.rate : (visits > 0 ? amount / visits : amount));

    const qtyMatch = doctorName.match(/\((?:Qty\/Days|Qty|Days):\s*([0-9.]+)\)/i);
    if (qtyMatch) {
        const parsedQty = parseFloat(qtyMatch[1]);
        if (!isNaN(parsedQty) && parsedQty > 0) {
            visits = parsedQty;
            rate = amount / parsedQty;
            doctorName = doctorName.replace(/\s*\((?:Qty\/Days|Qty|Days):\s*[0-9.]+\)/i, '').trim();
        }
    } else if (d?.quantity && Number(d.quantity) > 1 && visits === 1) {
        visits = Number(d.quantity);
        rate = amount / visits;
    }

    return {
        id: d?.id || d?._id || uid(),
        code: cleanString(d?.code || d?.serviceCode || (d?._id ? `DOC${d._id.toString().slice(-6).toUpperCase()}` : `DOC${idx + 1}`)),
        date: d?.date || d?.dateTime || d?.createdAt || '',
        doctorName,
        specialization: cleanString(d?.specialization, 'Consultant'),
        rate: Math.round(rate * 100) / 100,
        visits,
        amount,
    };
};

export const normalizeAdmission = (a: any, idx: number = 0): AdmissionCharge => {
    let desc = cleanString(a?.description || a?.roomType || a?.bedType, 'Stay Charges');
    let amount = Number(a?.amount !== undefined ? a?.amount : (Number(a?.rate || 0) * (typeof a?.days === 'number' ? a.days : 1)));
    let days: number | string = a?.days !== undefined ? a.days : (a?.quantity || 1);
    let rate = Number(a?.rate !== undefined ? a?.rate : (typeof days === 'number' && days > 0 ? amount / days : (a?.amount || 0)));

    return {
        id: a?.id || a?._id || uid(),
        code: cleanString(a?.code || a?.chargeCode || (a?._id ? `BED${a._id.toString().slice(-6).toUpperCase()}` : `BED${idx + 1}`)),
        date: a?.date || a?.startDate || a?.admissionDate || a?.createdAt || '',
        chargeType: cleanString(a?.chargeType, 'Admission'),
        description: desc,
        rate,
        days,
        amount,
    };
};

export const normalizeMed = (m: any, idx: number = 0): MedCharge => {
    let medicineName = cleanString(m?.medicineName || m?.itemName || m?.productName || m?.name, '');
    let quantity = Number(m?.quantity !== undefined && m?.quantity > 0 ? m.quantity : 1);
    let rawAmount = Number(m?.amount !== undefined ? m?.amount : (Number(m?.rate || 0) * quantity));
    let amount = Math.round(rawAmount * 100) / 100;
    let rawRate = Number(m?.rate !== undefined ? m?.rate : (quantity > 0 ? amount / quantity : amount));
    let rate = Math.round(rawRate * 100) / 100;

    const qtyMatch = medicineName.match(/\((?:Qty\/Days|Qty|Days):\s*([0-9.]+)\)/i);
    if (qtyMatch) {
        const parsedQty = parseFloat(qtyMatch[1]);
        if (!isNaN(parsedQty) && parsedQty > 0) {
            quantity = parsedQty;
            rate = Math.round((amount / parsedQty) * 100) / 100;
            medicineName = medicineName.replace(/\s*\((?:Qty\/Days|Qty|Days):\s*[0-9.]+\)/i, '').trim();
        }
    }

    const hasDoctorOrder = Boolean(m?.orderId || (m?.notes && /PHARMA-\d+/i.test(m.notes)) || (m?.description && /PHARMA-\d+/i.test(m.description)) || (m?.description && m.description.toLowerCase().includes('order')));
    const prescriptionSource = m?.prescriptionSource || (hasDoctorOrder ? 'DOCTOR_DIGITAL' : (m?.prescriptionSource === 'DIRECT_PHARMACY' ? 'DIRECT_PHARMACY' : undefined));

    return {
        id: m?.id || m?._id || uid(),
        code: cleanString(m?.code || m?.itemCode || (m?._id ? `MED${m._id.toString().slice(-6).toUpperCase()}` : `MED${idx + 1}`)),
        date: m?.date || m?.dateTime || m?.createdAt || '',
        medicineName,
        rate,
        quantity,
        amount,
        prescriptionSource,
        invoiceNumber: m?.invoiceNumber,
        detailedItems: m?.detailedItems,
    };
};

export const normalizeService = (s: any, idx: number = 0): ServiceCharge => {
    let serviceName = cleanString(s?.serviceName || s?.name || s?.description, 'Service Charge');
    let amount = Number(s?.amount !== undefined ? s?.amount : (Number(s?.rate || 0) * Number(s?.quantity || 1)));
    let quantity = Number(s?.quantity !== undefined && s?.quantity > 0 ? s.quantity : 1);
    let rate = Number(s?.rate !== undefined ? s?.rate : (quantity > 0 ? amount / quantity : amount));

    const qtyMatch = serviceName.match(/\((?:Qty\/Days|Qty|Days):\s*([0-9.]+)\)/i);
    if (qtyMatch) {
        const parsedQty = parseFloat(qtyMatch[1]);
        if (!isNaN(parsedQty) && parsedQty > 0) {
            quantity = parsedQty;
            rate = amount / parsedQty;
            serviceName = serviceName.replace(/\s*\((?:Qty\/Days|Qty|Days):\s*[0-9.]+\)/i, '').trim();
        }
    } else if (s?.quantity && Number(s.quantity) > 1 && quantity === 1) {
        quantity = Number(s.quantity);
        rate = amount / quantity;
    }

    return {
        id: s?.id || s?._id || uid(),
        code: cleanString(s?.code || s?.serviceCode || (s?._id ? `SVC${s._id.toString().slice(-6).toUpperCase()}` : `SVC${idx + 1}`)),
        date: s?.date || s?.dateTime || s?.createdAt || '',
        serviceName,
        rate: Math.round(rate * 100) / 100,
        quantity,
        amount,
    };
};

export const normalizeDiag = (d: any, idx: number = 0, defaultCategory: 'investigation' | 'radiology' = 'investigation'): DiagCharge => {
    const isRad = defaultCategory === 'radiology' ||
        d?.category === 'radiology' ||
        d?.isRadiology ||
        /x-ray|xray|mri|ct\s|scan|ultrasound|usg|radiology/i.test(d?.testName || d?.name || '');
    return {
        id: d?.id || d?._id || uid(),
        code: cleanString(d?.code || d?.testCode || (d?._id ? (isRad ? `RAD${d._id.toString().slice(-6).toUpperCase()}` : `LAB${d._id.toString().slice(-6).toUpperCase()}`) : (isRad ? `RAD${idx + 1}` : `LAB${idx + 1}`))),
        date: d?.date || d?.dateTime || d?.createdAt || '',
        testName: cleanString(d?.testName || d?.name || d?.description || d?.serviceName || d?.test, isRad ? 'Radiology Scan' : 'Lab Test'),
        rate: Number(d?.rate !== undefined ? d?.rate : (d?.cost !== undefined ? d?.cost : (d?.amount !== undefined ? d?.amount : 0))),
        quantity: Number(d?.quantity !== undefined ? d?.quantity : 1),
        amount: Number(d?.amount !== undefined ? d?.amount : (Number(d?.rate || d?.cost || 0) * Number(d?.quantity || 1))),
        category: isRad ? 'radiology' : 'investigation',
    };
};

export const normalizePayment = (p: any, idx: number = 0): Payment => {
    const rawStatus = String(p?.status || p?.transactionType || '').trim();
    let normStatus = 'Paid';
    if (!rawStatus) {
        normStatus = 'Paid';
    } else if (/pending/i.test(rawStatus)) {
        normStatus = 'Pending';
    } else if (/fail|cancel|reverse/i.test(rawStatus)) {
        normStatus = 'Failed';
    } else {
        normStatus = 'Paid';
    }

    return {
        id: p?.id || p?._id || uid(),
        receiptNo: p?.receiptNo || p?.receiptNumber || p?.reference || `REC${String(idx + 1).padStart(5, '0')}`,
        date: resolveReportTimestamp(p?.date, p?.createdAt, p?.dateTime),
        mode: p?.mode || p?.paymentMode || 'Cash',
        status: normStatus,
        amount: Math.round(Number(p?.amount || 0) * 100) / 100,
        paymentDetails: p?.paymentDetails || undefined,
    };
};

export const mapBillSummaryToState = (summary: any, targetAdmission: any) => {
    if (!summary) return null;
    const extraItems = summary?.extraCharges?.items || [];
    const bedItems = summary?.bedCharges?.items || [];
    const advanceItems = summary?.advances || [];

    const mappedDocs: DoctorCharge[] = [];
    const mappedAdms: AdmissionCharge[] = [];
    const mappedMeds: MedCharge[] = [];
    const mappedSvcs: ServiceCharge[] = [];
    const mappedDiags: DiagCharge[] = [];

    // 1. Bed items
    bedItems.forEach((item: any, idx: number) => {
        let durationQty: string = item.readableDuration || `${Number((item.days || 1).toFixed(2))} Days`;
        durationQty = durationQty
            .replace(/Day\(s\)\s*/gi, 'Days, ')
            .replace(/Hour\(s\)/gi, 'Hours')
            .replace(/Mins/gi, 'Mins')
            .trim();
        if (durationQty.endsWith(',')) durationQty = durationQty.slice(0, -1);

        mappedAdms.push({
            id: uid(),
            code: `BED${idx + 1}`,
            date: item.startDate || targetAdmission?.admissionDate || summary?.admissionDate || '',
            chargeType: item.type || 'Admission',
            description: `${item.type || 'Ward'} Stay Charges`,
            rate: item.rate || 0,
            days: durationQty,
            amount: item.charge || 0,
        });
    });

    // 2. Extra charges
    extraItems.forEach((item: any, idx: number) => {
        if (item.status === 'Reversed') return;
        const itemDate = item.date || item.createdAt || targetAdmission?.admissionDate || '';
        const itemAmount = Number(item.amount || 0);

        // Lab / Diagnostics
        if (['Lab', 'Diagnostics'].includes(item.category)) {
            if (item.tests && Array.isArray(item.tests) && item.tests.length > 0) {
                const testCount = item.tests.length;
                const totalAmount = itemAmount;
                item.tests.forEach((test: any, tIdx: number) => {
                    const testName = typeof test === 'string' ? test : (test.testName || test.test?.testName || test.test?.name || test.name || 'Test');
                    let testPrice = totalAmount / testCount;
                    if (typeof test === 'object') {
                        const possiblePrices = [test.cost, test.price, test.amount, test.testPrice, test.test?.price, test.test?.cost];
                        const found = possiblePrices.find(p => p !== undefined && p !== null);
                        if (found !== undefined) testPrice = Number(found);
                    }
                    const testCode = (typeof test === 'object' && test._id) ? test._id.toString().substring(0, 7).toUpperCase() : `LAB${idx + 1}_${tIdx + 1}`;
                    mappedDiags.push({
                        id: uid(),
                        code: testCode,
                        date: test.date || test.createdAt || itemDate,
                        testName: cleanString(testName, 'Lab Test'),
                        rate: testPrice,
                        quantity: 1,
                        amount: testPrice,
                        category: 'investigation',
                    });
                });
            } else {
                mappedDiags.push({
                    id: uid(),
                    code: item.code || `LAB${idx + 1}`,
                    date: itemDate,
                    testName: cleanString(item.description || item.name, 'Diagnostics'),
                    rate: itemAmount,
                    quantity: 1,
                    amount: itemAmount,
                    category: 'investigation',
                });
            }
            return;
        }

        // Pharmacy
        if (['Pharmacy', 'Medicine'].includes(item.category)) {
            const hasDoctorOrder = Boolean(item.orderId || (item.notes && /PHARMA-\d+/i.test(item.notes)) || (item.description && /PHARMA-\d+/i.test(item.description)) || (item.description && item.description.toLowerCase().includes('order')));
            const resolvedSource = item.prescriptionSource || (hasDoctorOrder ? 'DOCTOR_DIGITAL' : 'DIRECT_PHARMACY');

            const isPharmaInvoiceBill = item.isPharmaOrder || 
                (typeof item.description === 'string' && (item.description.includes('Pharmacy Bill') || item.description.includes('Pharmacy Invoice')));

            if (isPharmaInvoiceBill) {
                const medAmount = Math.round(itemAmount * 100) / 100;
                const itemsCount = (item.medicines && Array.isArray(item.medicines)) ? item.medicines.length : 0;
                const invTitle = cleanString(item.description || item.name || 'Pharmacy Bill', '');
                const displayName = itemsCount > 0 && !invTitle.includes('item(s)') ? `${invTitle} - ${itemsCount} item(s)` : invTitle;

                const detailedItems: DetailedMedicineItem[] = (item.medicines && Array.isArray(item.medicines)) ? item.medicines.map((m: any) => ({
                    medicineName: cleanString(m.medicineName || m.productName || m.name, 'Medicine'),
                    quantity: parseFloat(m.quantity || m.qty || '1') || 1,
                    rate: Number(m.rate || m.unitRate || m.price || 0),
                    amount: Number(m.amount !== undefined ? m.amount : ((parseFloat(m.quantity || m.qty || '1') || 1) * Number(m.rate || m.unitRate || 0))),
                    batchNo: m.batchNo || m.batch || '',
                    expiryDate: m.expiryDate || m.expiry || '',
                    invoiceNumber: item.invoiceNo || (item.description && item.description.match(/\(([^)]+)\)/)?.[1]),
                    date: m.date || m.createdAt || itemDate,
                })) : [];

                mappedMeds.push({
                    id: uid(),
                    code: item._id ? `MED${item._id.toString().slice(-6).toUpperCase()}` : `MED${idx + 1}`,
                    date: itemDate,
                    medicineName: displayName,
                    rate: medAmount,
                    quantity: 1,
                    amount: medAmount,
                    prescriptionSource: resolvedSource,
                    invoiceNumber: item.invoiceNo || (item.description && item.description.match(/\(([^)]+)\)/)?.[1]),
                    detailedItems: detailedItems.length > 0 ? detailedItems : undefined,
                });
                return;
            }

            if (item.medicines && Array.isArray(item.medicines) && item.medicines.length > 0) {
                item.medicines.forEach((med: any, mIdx: number) => {
                    const rawQty = parseFloat(med.quantity || '1') || 1;
                    const rawRate = Number(med.rate || med.price || 0);
                    const rawAmt = Number(med.amount !== undefined ? med.amount : (rawQty * rawRate));
                    const medAmount = Math.round(rawAmt * 100) / 100;
                    const medRate = rawRate ? Math.round(rawRate * 100) / 100 : Math.round((medAmount / rawQty) * 100) / 100;
                    mappedMeds.push({
                        id: uid(),
                        code: item._id ? `MED${item._id.toString().slice(-6).toUpperCase()}_${mIdx + 1}` : `MED${idx + 1}_${mIdx + 1}`,
                        date: med.date || med.createdAt || itemDate,
                        medicineName: cleanString(med.medicineName || med.name || med.itemName || med.productName, ''),
                        rate: medRate,
                        quantity: rawQty,
                        amount: medAmount,
                        prescriptionSource: med.prescriptionSource || resolvedSource,
                    });
                });
            } else {
                const medAmount = Math.round(itemAmount * 100) / 100;
                mappedMeds.push({
                    id: uid(),
                    code: item._id ? `MED${item._id.toString().slice(-6).toUpperCase()}` : `MED${idx + 1}`,
                    date: itemDate,
                    medicineName: cleanString(item.description || item.name || item.itemName || item.medicineName, ''),
                    rate: medAmount,
                    quantity: 1,
                    amount: medAmount,
                    prescriptionSource: resolvedSource,
                });
            }
            return;
        }

        // Doctor / Consultation
        if (['Doctor Fee', 'Consultation'].includes(item.category)) {
            let docName = cleanString(item.description || item.doctorName || item.serviceName, 'Doctor Consultation');
            let docQty = item.quantity || 1;
            let docRate = itemAmount;
            const qtyMatch = docName.match(/\((?:Qty\/Days|Qty|Days):\s*([0-9.]+)\)/i);
            if (qtyMatch) {
                const parsed = parseFloat(qtyMatch[1]);
                if (!isNaN(parsed) && parsed > 0) {
                    docQty = parsed;
                    docRate = itemAmount / parsed;
                    docName = docName.replace(/\s*\((?:Qty\/Days|Qty|Days):\s*[0-9.]+\)/i, '').trim();
                }
            }
            mappedDocs.push({
                id: uid(),
                code: item.code || `DOC${idx + 1}`,
                date: itemDate,
                doctorName: docName,
                specialization: item.specialization || 'Pediatrician',
                rate: docRate,
                visits: docQty,
                amount: itemAmount,
            });
            return;
        }

        // Radiology
        if (['Radiology'].includes(item.category)) {
            mappedDiags.push({
                id: uid(),
                code: item.code || `RAD${idx + 1}`,
                date: itemDate,
                testName: cleanString(item.description || item.name, 'Radiology Procedure'),
                rate: itemAmount,
                quantity: 1,
                amount: itemAmount,
                category: 'radiology',
            });
            return;
        }

        // Service Charges (Default)
        let svcName = cleanString(item.description || item.serviceName || item.category, 'Service');
        let svcQty: number | string = item.quantity || 1;
        let svcRate = itemAmount;
        const qtyMatch = svcName.match(/\((?:Qty\/Days|Qty|Days):\s*([0-9.]+)\)/i);
        if (qtyMatch) {
            const parsed = parseFloat(qtyMatch[1]);
            if (!isNaN(parsed) && parsed > 0) {
                svcQty = parsed;
                svcRate = itemAmount / parsed;
                svcName = svcName.replace(/\s*\((?:Qty\/Days|Qty|Days):\s*[0-9.]+\)/i, '').trim();
            }
        }
        const isItemMerged = Boolean(
            item.isMerged ||
            (Array.isArray(item.mergedFrom) && item.mergedFrom.length > 0)
        );
        mappedSvcs.push({
            id: uid(),
            code: item.code || (item._id ? `SVC${item._id.toString().slice(-6).toUpperCase()}` : `SVC${idx + 1}`),
            date: itemDate,
            serviceName: svcName,
            rate: svcRate,
            quantity: svcQty as any,
            amount: itemAmount,
            isMerged: isItemMerged,
            rawChargeId: item._id,
        });
    });

    // 3. Payments
    const mappedPay: Payment[] = advanceItems
        .map((adv: any, i: number) => normalizePayment(adv, i))
        .filter((p: Payment) => {
            const m = String(p.mode || '').trim().toLowerCase();
            if (m === 'other' || m === 'ipd settled' || m === 'ipd billing' || m === 'credit') return false;
            const r = String(p.receiptNo || '').trim().toUpperCase();
            if (r.startsWith('RAM-114-0029') || r.startsWith('RAM-503-0030') || r.startsWith('RAM-676-0031')) return false;
            if (['REC00146', 'REC00147', 'REC00148'].includes(r)) return false;
            return true;
        });

    return {
        doctors: mappedDocs,
        admissions: mappedAdms,
        meds: mappedMeds,
        services: mappedSvcs,
        diags: mappedDiags,
        payments: mappedPay,
        discount: Number(summary?.financials?.discount || 0),
        discountName: summary?.financials?.discountName || summary?.financials?.discountDetails?.name || '',
        discountReason: summary?.financials?.discountReason || summary?.financials?.discountDetails?.reason || '',
    };
};

// Professional Input Styling for Tables
const tableInputClass = "w-full bg-slate-50 border-0 rounded-lg px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-bold text-slate-700 focus:ring-2 focus:ring-indigo-500/20";
const tableNumberInputClass = "w-full min-w-[70px] sm:min-w-[85px] bg-slate-50 border-0 rounded-lg px-1.5 sm:px-2.5 py-1 sm:py-1.5 text-[11px] sm:text-xs font-bold text-slate-800 text-right focus:ring-2 focus:ring-indigo-500/20";
const thClass = "text-left text-[8px] sm:text-[10px] font-black text-slate-400 uppercase tracking-widest px-2 sm:px-3 py-2 sm:py-3 border-b-2 border-slate-100 whitespace-nowrap";
const tableSelectClass = "w-full bg-slate-50 border-0 rounded-lg px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-bold text-slate-700 focus:ring-2 focus:ring-indigo-500/20";

const DelBtn = ({ onClick }: { onClick(): void }) => (
    <button type="button" onClick={onClick} className="p-1 sm:p-1.5 text-slate-300 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-all print:hidden">
        <Trash2 size={13} />
    </button>
);

const AddBtn = ({ onClick }: { onClick(): void }) => (
    <button
        type="button"
        onClick={onClick}
        className="flex items-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 border-2 border-dashed border-slate-200 text-slate-500 text-[8px] sm:text-[9px] font-black uppercase tracking-widest rounded-lg hover:border-indigo-300 hover:text-indigo-600 hover:bg-indigo-50/30 transition-all group"
    >
        <Plus size={11} className="group-hover:scale-110 transition-transform" />
        Add
    </button>
);

interface CardProps {
    icon: React.ReactNode;
    title: string;
    color: string;
    children: React.ReactNode;
    onAdd: () => void;
    total?: number;
    extraAction?: React.ReactNode;
}

const Card = ({ icon, title, color, children, onAdd, total, extraAction }: CardProps) => {
    const colorMap: any = {
        indigo: 'bg-indigo-50 text-indigo-600 border-indigo-100',
        emerald: 'bg-emerald-50 text-emerald-600 border-emerald-100',
        rose: 'bg-rose-50 text-rose-600 border-rose-100',
        slate: 'bg-slate-50 text-slate-600 border-slate-100',
    };

    return (
        <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm overflow-hidden">
            <div className="p-2.5 sm:p-4 border-b border-slate-100 bg-slate-50/30 flex items-center justify-between gap-2 sm:gap-4">
                <div className="flex items-center gap-2 sm:gap-3">
                    <div className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center shadow-xs border ${colorMap[color] || colorMap.slate}`}>
                        {icon}
                    </div>
                    <div>
                        <h2 className="text-[10px] sm:text-[11px] font-black text-slate-800 uppercase tracking-wider">{title}</h2>
                        {total !== undefined && (
                            <p className="text-[8px] sm:text-[10px] font-bold text-slate-400">Subtotal: <span className="text-indigo-600 font-extrabold">{fmt(total)}</span></p>
                        )}
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    {extraAction}
                    <AddBtn onClick={onAdd} />
                </div>
            </div>
            <div className="overflow-x-auto p-1.5 sm:p-2">
                {children}
            </div>
        </div>
    );
};

export default function TransactionReportsPage() {
    const router = useRouter();
    const params = useParams() as any;
    const searchParams = useSearchParams() as any;
    const patientId = searchParams?.get('patientId') || null;
    const urlLoadReportId = searchParams?.get('loadReport') || null;
    const [loadReportId, setLoadReportId] = useState<string | null>(urlLoadReportId);
    useEffect(() => {
        setLoadReportId(urlLoadReportId);
    }, [urlLoadReportId]);
    const formatParam = (searchParams?.get('format') as ReportTemplateFormat) || null;

    const [reportDate, setReportDate] = useState(new Date().toISOString().split('T')[0]);
    const [printConfig, setPrintConfig] = useState({
        consultations: true,
        investigations: true,
        wards: true,
        radiology: true,
        services: true,
        pharmacy: true,
        receipts: true
    });

    const [doctors, setDoctors] = useState<DoctorCharge[]>([]);
    const [admissions, setAdmis] = useState<AdmissionCharge[]>([]);
    const [meds, setMeds] = useState<MedCharge[]>([]);
    const [services, setServices] = useState<ServiceCharge[]>([]);
    const [diags, setDiags] = useState<DiagCharge[]>([]);
    const [payments, setPay] = useState<Payment[]>([]);
    const [discount, setDiscount] = useState<number>(0);
    const { user } = useAuthStore();
    const {
        discountName,
        setDiscountName,
        discountReason,
        setDiscountReason,
        resetDiscountMeta,
    } = useDiscountMeta(user?.name);
    const [hospital, setHospital] = useState<any>(null);
    const [patient, setPatient] = useState<any>(null);
    const [admission, setAdmission] = useState<any>(null);
    const [savedReports, setSavedReports] = useState<any[]>([]);
    const [isSaving, setIsSaving] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [patientSearchSource, setPatientSearchSource] = useState<'mobile' | 'desktop' | null>(null);
    const [isMobileFiltersOpen, setIsMobileFiltersOpen] = useState(false);
    const [totalAdmissionsCount, setTotalAdmissionsCount] = useState<number>(0);
    const [hasActiveAdmission, setHasActiveAdmission] = useState<boolean>(true);
    const [isLoadingActive, setIsLoadingActive] = useState<boolean>(false);

    // Date Range Filters State
    const [filterStartDate, setFilterStartDate] = useState<string>('');
    const [filterEndDate, setFilterEndDate] = useState<string>('');
    const [dateValidationError, setDateValidationError] = useState<string | null>(null);

    const handleStartDateChange = (val: string) => {
        setFilterStartDate(val);
        if (val && filterEndDate && val > filterEndDate) {
            setDateValidationError("Start date cannot be after End date");
        } else {
            setDateValidationError(null);
        }
    };

    const handleEndDateChange = (val: string) => {
        setFilterEndDate(val);
        if (filterStartDate && val && filterStartDate > val) {
            setDateValidationError("End date cannot be before Start date");
        } else {
            setDateValidationError(null);
        }
    };

    const handleClearDateRange = () => {
        setFilterStartDate('');
        setFilterEndDate('');
        setDateValidationError(null);
    };

    const isDateInRange = useCallback((val: any, fallback?: any): boolean => {
        if (!filterStartDate && !filterEndDate) return true;
        const d = parseRowDate(val, fallback);
        if (!d || isNaN(d.getTime())) return true;

        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        const dateStr = `${y}-${m}-${day}`;

        if (filterStartDate && dateStr < filterStartDate) return false;
        if (filterEndDate && dateStr > filterEndDate) return false;
        return true;
    }, [filterStartDate, filterEndDate]);

    // Itemized Medicines Modal State (Default OFF)
    const [showMedicineDetailsModal, setShowMedicineDetailsModal] = useState<boolean>(false);
    const [medicineSearchTerm, setMedicineSearchTerm] = useState<string>('');
    const [modalFilterInvoice, setModalFilterInvoice] = useState<string | null>(null);

    const allDetailedItems = useMemo<DetailedMedicineItem[]>(() => {
        const items: DetailedMedicineItem[] = [];
        meds.forEach(m => {
            if (m.detailedItems && m.detailedItems.length > 0) {
                m.detailedItems.forEach(item => {
                    items.push({
                        ...item,
                        invoiceNumber: item.invoiceNumber || m.invoiceNumber || (m.medicineName.match(/\(([^)]+)\)/)?.[1]),
                        date: item.date || m.date
                    });
                });
            } else if (m.medicineName && m.medicineName.trim()) {
                items.push({
                    medicineName: m.medicineName,
                    quantity: m.quantity || 1,
                    rate: m.rate || 0,
                    amount: m.amount !== undefined ? m.amount : ((m.rate || 0) * (m.quantity || 1)),
                    invoiceNumber: m.invoiceNumber || (m.medicineName.match(/\(([^)]+)\)/)?.[1]),
                    date: m.date
                });
            }
        });
        return items;
    }, [meds]);

    const totalDetailedMedsCount = useMemo(() => allDetailedItems.length, [allDetailedItems]);

    const filteredDetailedItems = useMemo(() => {
        let list = allDetailedItems;
        if (modalFilterInvoice) {
            const cleanFilter = modalFilterInvoice.trim().toLowerCase();
            list = list.filter(item => {
                const inv = (item.invoiceNumber || '').trim().toLowerCase();
                return inv === cleanFilter || inv.includes(cleanFilter);
            });
        }
        if (medicineSearchTerm.trim()) {
            const q = medicineSearchTerm.trim().toLowerCase();
            list = list.filter(item => 
                (item.medicineName || '').toLowerCase().includes(q) ||
                (item.batchNo || '').toLowerCase().includes(q) ||
                (item.invoiceNumber || '').toLowerCase().includes(q)
            );
        }
        return list;
    }, [allDetailedItems, modalFilterInvoice, medicineSearchTerm]);

    // Template Format & Discharge Summary State
    const [templateFormat, setTemplateFormat] = useState<ReportTemplateFormat>(() => {
        if (formatParam === 'discharge' || formatParam === 'standard') return formatParam;
        if (typeof window !== 'undefined') {
            const saved = (patientId ? localStorage.getItem(`frontdesk_txn_format_${patientId}`) : null) || localStorage.getItem('frontdesk_txn_format_last');
            if (saved === 'discharge' || saved === 'standard') return saved as ReportTemplateFormat;
        }
        return 'standard';
    });

    const [dischargeData, setDischargeData] = useState<DischargeSummaryData>(() => {
        if (typeof window !== 'undefined' && patientId) {
            try {
                const draft = localStorage.getItem(`discharge_draft_${patientId}`);
                if (draft) {
                    const parsed = JSON.parse(draft);
                    if (parsed) return parsed;
                }
            } catch (e) {}
        }
        return { dischargeMedications: [] };
    });

    const [previewHtml, setPreviewHtml] = useState<string | null>(null);
    const [previewTitle, setPreviewTitle] = useState<string>('Document Print Preview');
    const [isSplitPreview, setIsSplitPreview] = useState(false);
    const [splitDimension, setSplitDimension] = useState<SplitDimension>('category');
    const [splitCategory, setSplitCategory] = useState<SplitBillCategory>('all');
    const [splitSections, setSplitSections] = useState<SplitBillSection[]>([]);
    const [selectedModeKey, setSelectedModeKey] = useState<string>('all');
    const [paymentModeSections, setPaymentModeSections] = useState<PaymentModeSplitSection[]>([]);

    const handleFormatChange = useCallback((newFormat: ReportTemplateFormat) => {
        setTemplateFormat(newFormat);
        if (typeof window !== 'undefined') {
            try {
                if (patientId) localStorage.setItem(`frontdesk_txn_format_${patientId}`, newFormat);
                localStorage.setItem('frontdesk_txn_format_last', newFormat);
                const url = new URL(window.location.href);
                url.searchParams.set('format', newFormat);
                window.history.replaceState({}, '', url.toString());
            } catch (e) {}
        }
    }, [patientId]);

    useEffect(() => {
        if (formatParam === 'discharge' || formatParam === 'standard') {
            setTemplateFormat(formatParam);
        } else if (typeof window !== 'undefined') {
            const saved = (patientId ? localStorage.getItem(`frontdesk_txn_format_${patientId}`) : null) || localStorage.getItem('frontdesk_txn_format_last');
            if (saved === 'discharge' || saved === 'standard') {
                setTemplateFormat(saved as ReportTemplateFormat);
            }
        }
    }, [formatParam, patientId]);

    useEffect(() => {
        hospitalAdminService.getHospital()
            .then(res => {
                if (res?.hospital) setHospital(res.hospital);
            })
            .catch(() => {});
    }, []);

    // Keep draft saved in real-time so page refresh NEVER erases entered text
    useEffect(() => {
        if (!patientId || !dischargeData) return;
        try {
            localStorage.setItem(`discharge_draft_${patientId}`, JSON.stringify(dischargeData));
        } catch (e) {}
    }, [patientId, dischargeData]);

    // Pre-fetch available doctors for instant modal display
    useEffect(() => {
        hospitalAdminService.getDoctors()
            .then((res: any) => {
                const docs = res.doctors || res.data || res || [];
                setAvailableDoctors(docs);
            })
            .catch(() => {});
    }, []);

    // Edit Encounter & Patient Details Modal State
    const [showEditDetailsModal, setShowEditDetailsModal] = useState(false);
    const [availableDoctors, setAvailableDoctors] = useState<any[]>([]);
    const [editDoctorId, setEditDoctorId] = useState('');
    const [editGuardianName, setEditGuardianName] = useState('');
    const [editGuardianMobile, setEditGuardianMobile] = useState('');
    const [editDoctorReference, setEditDoctorReference] = useState('');
    const [isSavingDetails, setIsSavingDetails] = useState(false);

    const openEditDetailsModal = async () => {
        if (!patientId) {
            toast.error("Please select a patient first.");
            return;
        }

        const baseAdm = activeEncounterType === 'IPD' ? (admission || availableEncounters.ipd || {}) : (admission || {});
        const currentAdm = {
            ...(availableEncounters.ipd || {}),
            ...(baseAdm || {}),
            status: (availableEncounters.ipd?.status && /discharged/i.test(availableEncounters.ipd.status))
                ? availableEncounters.ipd.status
                : (baseAdm?.status || availableEncounters.ipd?.status),
            dischargeDate: availableEncounters.ipd?.dischargeDate || baseAdm?.dischargeDate || dischargeData?.dischargeDate || (baseAdm?.status === 'Discharged' ? baseAdm?.updatedAt : undefined),
            dischargeType: availableEncounters.ipd?.dischargeType || baseAdm?.dischargeType || dischargeData?.dischargeType || 'Regular',
        };

        const cleanField = (val: any): string => {
            if (!val) return '';
            const str = String(val).trim();
            if (['na', 'n/a', 'null', 'undefined', 'none', '-', '--', 'not available'].includes(str.toLowerCase())) {
                return '';
            }
            return str;
        };

        const cleanMobile = (val: any): string => {
            const str = cleanField(val);
            if (!str) return '';
            const digits = str.replace(/\D/g, '');
            if (digits.length < 5) return '';
            return str;
        };

        // 1. Resolve Guardian Name
        const rawGName =
            patient?.guardianName ||
            patient?.GuardianName ||
            patient?.profile?.GuardianName ||
            patient?.profile?.guardianName ||
            patient?.user?.guardianName ||
            patient?.user?.GuardianName ||
            patient?.patientDetails?.guardianName ||
            currentAdm?.guardianName ||
            '';
        setEditGuardianName(cleanField(rawGName));

        // 2. Resolve Guardian Mobile
        const rawGMob =
            patient?.guardianMobile ||
            patient?.GuardianMobile ||
            patient?.profile?.GuardianMobile ||
            patient?.profile?.guardianMobile ||
            patient?.user?.guardianMobile ||
            currentAdm?.guardianMobile ||
            '';
        setEditGuardianMobile(cleanMobile(rawGMob));

        // 3. Resolve Doctor Reference / Referred By
        const rawDocRef =
            patient?.doctorReference ||
            patient?.referredBy ||
            patient?.profile?.doctorReference ||
            patient?.profile?.referredBy ||
            currentAdm?.doctorReference ||
            currentAdm?.referredBy ||
            '';
        setEditDoctorReference(cleanField(rawDocRef));

        // 4. Ensure Doctors List is Loaded
        let docs = availableDoctors;
        if (!docs || docs.length === 0) {
            try {
                const res = await hospitalAdminService.getDoctors() as any;
                docs = res.doctors || res.data || res || [];
                setAvailableDoctors(docs);
            } catch (error) {
                console.error("Failed to fetch doctors:", error);
                docs = [];
            }
        }

        // 5. Multi-Source Auto-Selection of Previous Doctor
        const candidateDoctorIds = new Set<string>();
        const addCandidateId = (val: any) => {
            if (!val) return;
            if (typeof val === 'string' && val.length > 5) candidateDoctorIds.add(val.trim());
            if (typeof val === 'object') {
                if (val._id) candidateDoctorIds.add(String(val._id));
                if (val.id) candidateDoctorIds.add(String(val.id));
                if (val.user?._id) candidateDoctorIds.add(String(val.user._id));
                if (typeof val.user === 'string' && val.user.length > 5) candidateDoctorIds.add(val.user);
            }
        };

        addCandidateId(currentAdm?.primaryDoctor);
        addCandidateId(currentAdm?.doctor);
        addCandidateId(availableEncounters.ipd?.primaryDoctor);
        addCandidateId(availableEncounters.ipd?.doctor);
        addCandidateId(availableEncounters.opd?.doctor);
        addCandidateId(patient?.assignedDoctor);
        addCandidateId(patient?.doctor);
        addCandidateId(patient?.primaryDoctor);

        const candidateDoctorNames: string[] = [];
        const addCandidateName = (val: any) => {
            if (!val) return;
            if (typeof val === 'string') {
                const trimmed = val.trim();
                if (trimmed && !['doctor consultation', 'consultant', 'n/a', 'na', 'null', 'undefined', 'general'].includes(trimmed.toLowerCase())) {
                    candidateDoctorNames.push(trimmed);
                }
            } else if (typeof val === 'object') {
                if (val.doctorName) addCandidateName(val.doctorName);
                if (val.name) addCandidateName(val.name);
                if (val.user?.name) addCandidateName(val.user.name);
            }
        };

        // Highest priority: doctors listed in consultation charges table
        doctors.forEach(d => addCandidateName(d.doctorName));
        addCandidateName(currentAdm?.primaryDoctor);
        addCandidateName(currentAdm?.doctor);
        addCandidateName(currentAdm?.doctorName);
        addCandidateName(availableEncounters.ipd?.primaryDoctor);
        addCandidateName(availableEncounters.ipd?.doctor);
        addCandidateName(availableEncounters.ipd?.doctorName);
        addCandidateName(availableEncounters.opd?.doctor);
        addCandidateName(availableEncounters.opd?.doctorName);
        addCandidateName(patient?.assignedDoctor);
        addCandidateName(patient?.doctor);
        addCandidateName(patient?.primaryDoctor);

        if (loadReportId) {
            const loaded = savedReports.find((x: any) => x._id === loadReportId);
            if (loaded) {
                if (Array.isArray(loaded.reportData?.doctors)) {
                    loaded.reportData.doctors.forEach((d: any) => addCandidateName(d.doctorName || d.name));
                }
                addCandidateName(loaded.reportData?.admission?.primaryDoctor);
                addCandidateName(loaded.reportData?.admission?.doctor);
                addCandidateName(loaded.reportData?.admission?.doctorName);
            }
        }

        let selectedId = '';

        // Match Strategy A: ID Match
        if (candidateDoctorIds.size > 0 && docs.length > 0) {
            const idMatched = docs.find((d: any) => {
                const dId = String(d._id || d.id || '');
                const uId = String(d.user?._id || (typeof d.user === 'string' ? d.user : '') || '');
                const customId = String(d.doctorId || '');
                return (
                    (dId && candidateDoctorIds.has(dId)) ||
                    (uId && candidateDoctorIds.has(uId)) ||
                    (customId && candidateDoctorIds.has(customId))
                );
            });
            if (idMatched) selectedId = idMatched._id || idMatched.id;
        }

        // Match Strategy B: Normalized Bidirectional Name Match
        if (!selectedId && candidateDoctorNames.length > 0 && docs.length > 0) {
            const cleanNameForCompare = (s: string) =>
                String(s || '')
                    .toLowerCase()
                    .replace(/^(dr\.?|doctor)\s+/i, '')
                    .replace(/[-–—/\\,()]/g, ' ')
                    .replace(/[^a-z0-9\s]/g, '')
                    .trim();

            for (const candidate of candidateDoctorNames) {
                const targetClean = cleanNameForCompare(candidate);
                if (!targetClean || targetClean.length < 2) continue;

                const targetTokens = targetClean.split(/\s+/).filter(w => w.length >= 3 && !['surgeon', 'physician', 'consultant', 'doctor'].includes(w));

                const nameMatched = docs.find((d: any) => {
                    const docNameClean = cleanNameForCompare(d.user?.name || d.name || '');
                    if (!docNameClean) return false;

                    // Direct equal or substring in either direction
                    if (targetClean === docNameClean) return true;
                    if (targetClean.includes(docNameClean) || docNameClean.includes(targetClean)) return true;

                    // Meaningful word match (e.g. "sukumar")
                    const docTokens = docNameClean.split(/\s+/).filter(w => w.length >= 3);
                    if (targetTokens.some(tok => docTokens.includes(tok) || docNameClean.includes(tok))) return true;

                    return false;
                });

                if (nameMatched) {
                    selectedId = nameMatched._id || nameMatched.id;
                    break;
                }
            }
        }

        // Strategy C: If only 1 doctor in hospital, auto-select
        if (!selectedId && docs.length === 1) {
            selectedId = docs[0]._id || docs[0].id;
        }

        setEditDoctorId(selectedId || '');
        setShowEditDetailsModal(true);
    };

    const handleSaveDetails = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        if (!patientId) return;

        setIsSavingDetails(true);
        try {
            const currentAdm = activeEncounterType === 'IPD' ? (admission || availableEncounters.ipd) : admission;
            const currentDocObj = currentAdm?.primaryDoctor || currentAdm?.doctor;
            const currentDocId = typeof currentDocObj === 'object' && currentDocObj !== null ? (currentDocObj._id || currentDocObj.id) : (currentDocObj || '');

            // 1. Update Doctor on Admission/Appointment if changed
            const selectedDoc = availableDoctors.find((d: any) => (d._id || d.id) === editDoctorId);
            if (editDoctorId && editDoctorId !== currentDocId && currentAdm?._id) {
                if (patientType === 'IPD') {
                    await apiClient(`/ipd/admissions/${currentAdm._id}`, { method: 'PATCH', body: JSON.stringify({ primaryDoctor: editDoctorId }) });
                } else if (patientType === 'OPD') {
                    await apiClient(`/appointments/${currentAdm._id}/doctor`, { method: 'PATCH', body: JSON.stringify({ doctorId: editDoctorId }) });
                }

                if (selectedDoc) {
                    const newDocName = selectedDoc.user?.name || selectedDoc.name;
                    setDoctors(prev => {
                        const newDocs = [...prev];
                        if (newDocs.length > 0) {
                            newDocs[0].doctorName = newDocName;
                            newDocs[0].specialization = selectedDoc.specialization || newDocs[0].specialization;
                        }
                        return newDocs;
                    });
                }
            }

            // 2. Update Patient Profile (Guardian & Doctor Reference) in Database
            const payload = {
                guardianName: editGuardianName.trim(),
                GuardianName: editGuardianName.trim(),
                fatherName: editGuardianName.trim(),
                guardianMobile: editGuardianMobile.trim(),
                GuardianMobile: editGuardianMobile.trim(),
                doctorReference: editDoctorReference.trim(),
                referredBy: editDoctorReference.trim(),
            };
            await helpdeskService.updatePatient(patientId, payload);

            // 3. Update Local Patient State
            setPatient((prev: any) => ({
                ...(prev || {}),
                guardianName: editGuardianName.trim(),
                GuardianName: editGuardianName.trim(),
                fatherName: editGuardianName.trim(),
                guardianMobile: editGuardianMobile.trim(),
                GuardianMobile: editGuardianMobile.trim(),
                doctorReference: editDoctorReference.trim(),
                referredBy: editDoctorReference.trim(),
                profile: {
                    ...(prev?.profile || {}),
                    GuardianName: editGuardianName.trim(),
                    GuardianMobile: editGuardianMobile.trim(),
                    doctorReference: editDoctorReference.trim(),
                    referredBy: editDoctorReference.trim(),
                },
                user: {
                    ...(prev?.user || {}),
                    guardianName: editGuardianName.trim(),
                    GuardianName: editGuardianName.trim(),
                    fatherName: editGuardianName.trim(),
                    guardianMobile: editGuardianMobile.trim(),
                    GuardianMobile: editGuardianMobile.trim(),
                    doctorReference: editDoctorReference.trim(),
                    referredBy: editDoctorReference.trim(),
                }
            }));

            // 4. Update Local Admission State
            if (currentAdm) {
                setAdmission((prev: any) => ({
                    ...(prev || {}),
                    guardianName: editGuardianName.trim(),
                    guardianMobile: editGuardianMobile.trim(),
                    doctorReference: editDoctorReference.trim(),
                    referredBy: editDoctorReference.trim(),
                    ...(selectedDoc ? { primaryDoctor: selectedDoc, doctor: selectedDoc } : {})
                }));
            }

            // 5. Update Saved Manual Report if Loaded
            if (loadReportId && !loadReportId.startsWith('AUTO_BILL_')) {
                try {
                    const reportData = {
                        doctors, admissions, meds, services, diags, payments,
                        isOPD: patientType === 'OPD',
                        printConfig,
                        doctorReference: editDoctorReference.trim(),
                        referredBy: editDoctorReference.trim(),
                        guardianName: editGuardianName.trim(),
                        GuardianName: editGuardianName.trim(),
                        guardianMobile: editGuardianMobile.trim(),
                        GuardianMobile: editGuardianMobile.trim(),
                        templateFormat,
                        dischargeData,
                        admission: currentAdm,
                        admissionId: currentAdm?.admissionId || currentAdm?._id || '',
                    };
                    const totals = {
                        grandTotal: grand,
                        totalPaid: activeTotPaid,
                        balance: balance,
                        discount: discount,
                        discountName: discount > 0 ? discountName.trim() : undefined,
                        discountReason: discount > 0 ? (discountReason.trim() || undefined) : undefined,
                    };
                    await helpdeskService.updateTransactionReport(loadReportId, {
                        reportData,
                        totals,
                        admissionId: currentAdm?.admissionId || currentAdm?._id,
                        admission: currentAdm?._id,
                        templateFormat,
                    });
                } catch (reportErr) {
                    console.error("Error syncing report data with new details:", reportErr);
                }
            }

            toast.success("Details updated successfully in database!");
            setShowEditDetailsModal(false);
            fetchHistory();
        } catch (error) {
            console.error("Failed to update details:", error);
            toast.error("Failed to update details");
        } finally {
            setIsSavingDetails(false);
        }
    };
    const [patientType, setPatientType] = useState<'IPD' | 'OPD' | null>(null);
    const [availableEncounters, setAvailableEncounters] = useState<{
        ipd: any | null;
        opd: any | null;
    }>({ ipd: null, opd: null });
    const availableEncountersRef = useRef<{ ipd: any | null; opd: any | null }>({ ipd: null, opd: null });
    availableEncountersRef.current = availableEncounters;
    const [activeEncounterType, setActiveEncounterType] = useState<'IPD' | 'OPD'>('IPD');

    const handleClearPatient = useCallback(() => {
        if (patientId) {
            try {
                localStorage.removeItem(`txn_report_${patientId}`);
                localStorage.removeItem(`txn_report_${patientId}_OPD`);
                localStorage.removeItem(`discharge_draft_${patientId}`);
                localStorage.removeItem(`discharge_data_${patientId}`);
            } catch (e) {}
        }
        try {
            localStorage.removeItem('txn_report_draft');
            localStorage.removeItem('txn_report_draft_OPD');
        } catch (e) {}
        setPatientSearchSource(null);
        setPatient(null);
        setAdmission(null);
        setDoctors([]);
        setAdmis([]);
        setMeds([]);
        setServices([]);
        setDiags([]);
        setPay([]);
        setDiscount(0);
        resetDiscountMeta();
        setTotalAdmissionsCount(0);
        setPatientType(null);
        setLoadReportId(null);
        setAvailableEncounters({ ipd: null, opd: null });
        router.push(`/${params.hospitalId}/frontdesk/transaction-reports`);
    }, [patientId, params.hospitalId, router, resetDiscountMeta]);

    const handleSelectPatient = useCallback((selected: any) => {
        setPatientSearchSource(null);
        const nextId = String(selected?._id || selected?.user?._id || selected?.id || '').trim();
        if (!nextId) return;

        // Immediately display selected patient's name/MRN badge in the header without waiting for network calls
        setPatient(selected);
        if (nextId !== patientId) {
            setAdmission(null);
            setDoctors([]);
            setAdmis([]);
            setMeds([]);
            setServices([]);
            setDiags([]);
            setPay([]);
            setDiscount(0);
            resetDiscountMeta();
            setTotalAdmissionsCount(0);
            setPatientType(null);
            setLoadReportId(null);
            setAvailableEncounters({ ipd: null, opd: null });
            setHasActiveAdmission(true);
            setIsLoadingActive(true);
        }
        router.push(`/${params.hospitalId}/frontdesk/transaction-reports?patientId=${nextId}`);
    }, [patientId, params.hospitalId, router, resetDiscountMeta]);

    // Persistence: Load from localStorage
    useEffect(() => {
        if (!patientId) {
            setDoctors([]);
            setAdmis([]);
            setMeds([]);
            setServices([]);
            setDiags([]);
            setPay([]);
            setDiscount(0);
            resetDiscountMeta();
            setPatient(null);
            setAdmission(null);
            setLoadReportId(null);
            setTotalAdmissionsCount(0);
            setPatientType(null);
            try {
                localStorage.removeItem('txn_report_draft');
                localStorage.removeItem('txn_report_draft_OPD');
            } catch (e) {}
            return;
        }

        try {
            const cachedDischarge = localStorage.getItem(`discharge_data_${patientId}`);
            if (cachedDischarge) {
                const parsed = JSON.parse(cachedDischarge);
                if (Array.isArray(parsed?.dischargeMedications)) {
                    parsed.dischargeMedications = parsed.dischargeMedications.filter((m: any) =>
                        !['Tab. Paracetamol 650 mg', 'Tab. Amoxicillin + Clavulanate 625 mg', 'Tab. Pantoprazole 40 mg'].includes(m.medicineName) || m.id?.startsWith('custom_')
                    );
                }
                setDischargeData(parsed);
            }
        } catch (e) {
            console.error("Failed to parse cached discharge data:", e);
        }

        const saved = localStorage.getItem(`txn_report_${patientId}`);
        if (saved) {
            try {
                const data = JSON.parse(saved);
                if (data && (data.doctors?.length || data.admissions?.length || data.meds?.length || data.services?.length || data.payments?.length)) {
                    setDoctors((data.doctors || []).map(normalizeDoctor));
                    setAdmis((data.admissions || []).map(normalizeAdmission));
                    setMeds((data.meds || []).map(normalizeMed));
                    setServices((data.services || []).map(normalizeService));
                    setDiags([...(data.diags || []), ...(data.rads || [])].map((x: any, i: number) => normalizeDiag(x, i, x.category || 'investigation')));
                    setPay((data.payments || []).map(normalizePayment));
                    setDiscount(data.discount || 0);
                    resetDiscountMeta(data.discountName || data.totals?.discountName, data.discountReason || data.totals?.discountReason);
                    if (data.printConfig) setPrintConfig(prev => ({ ...prev, ...data.printConfig }));
                }
            } catch (e) { console.error("Failed to parse saved draft", e); }
        }
    }, [patientId, resetDiscountMeta]);

    // Persistence: Save to localStorage (only when patientId is present)
    useEffect(() => {
        if (!patientId) return;
        const data = { doctors, admissions, meds, services, diags, payments, discount, discountName, discountReason, printConfig, activeEncounterType };
        const key = activeEncounterType === 'OPD' ? `txn_report_${patientId}_OPD` : `txn_report_${patientId}`;
        localStorage.setItem(key, JSON.stringify(data));
    }, [doctors, admissions, meds, services, diags, payments, discount, discountName, discountReason, printConfig, patientId, activeEncounterType]);

    const loadEncounterData = useCallback(async (type: 'IPD' | 'OPD', ipdRecord?: any, prefetchedReports?: any[]) => {
        if (!patientId) return;
        setIsLoadingActive(true);
        setActiveEncounterType(type);
        setPatientType(type);

        if (type === 'OPD') {
            setAdmission(null);
            setLoadReportId(null);

            // Check if there is an OPD-specific draft in localStorage
            try {
                const localDraftStr = localStorage.getItem(`txn_report_${patientId}_OPD`);
                if (localDraftStr) {
                    const localDraft = JSON.parse(localDraftStr);
                    if (localDraft && (localDraft.doctors?.length || localDraft.meds?.length || localDraft.services?.length || localDraft.payments?.length)) {
                        setDoctors((localDraft.doctors || []).map(normalizeDoctor));
                        setAdmis([]);
                        setMeds((localDraft.meds || []).map(normalizeMed));
                        setServices((localDraft.services || []).map(normalizeService));
                        setDiags([...(localDraft.diags || []), ...(localDraft.rads || [])].map((x: any, i: number) => normalizeDiag(x, i, x.category || 'investigation')));
                        setPay((localDraft.payments || []).map(normalizePayment));
                        setDiscount(localDraft.discount || localDraft.totals?.discount || 0);
                        resetDiscountMeta(localDraft.discountName || localDraft.totals?.discountName, localDraft.discountReason || localDraft.totals?.discountReason);
                        if (localDraft.loadReportId) setLoadReportId(localDraft.loadReportId);
                        setIsLoadingActive(false);
                        return;
                    }
                }
            } catch (draftErr) {
                console.warn("Could not load local OPD draft:", draftErr);
            }

            // Fetch clean OPD bills strictly for OPD
            try {
                const opdBill = await helpdeskService.getOPDFinalBill(patientId, true);
                if (Array.isArray(opdBill) && opdBill.length > 0) {
                    const r = opdBill[0];
                    setDoctors((r.reportData?.doctors || []).map(normalizeDoctor));
                    setAdmis([]);
                    setMeds((r.reportData?.meds || []).map(normalizeMed));
                    setServices((r.reportData?.services || []).map(normalizeService));
                    setDiags([
                        ...(r.reportData?.diags || []).map((x: any, i: number) => normalizeDiag(x, i, 'investigation')),
                        ...(r.reportData?.rads || []).map((x: any, i: number) => normalizeDiag(x, i, 'radiology'))
                    ]);
                    setPay((r.reportData?.payments || []).map(normalizePayment));
                    setDiscount(r.totals?.discount || 0);
                    resetDiscountMeta(r.totals?.discountName, r.totals?.discountReason);
                    if (r._id) setLoadReportId(r._id);
                } else {
                    setDoctors([]);
                    setAdmis([]);
                    setMeds([]);
                    setServices([]);
                    setDiags([]);
                    setPay([]);
                    setDiscount(0);
                    resetDiscountMeta();
                }
            } catch (err) {
                console.error("Failed to load OPD bill:", err);
                setDoctors([]);
                setAdmis([]);
                setMeds([]);
                setServices([]);
                setDiags([]);
                setPay([]);
                setDiscount(0);
                resetDiscountMeta();
            } finally {
                setIsLoadingActive(false);
            }
            return;
        }

        // --- IPD Encounter Loading ---

        const targetAdmission = ipdRecord || availableEncountersRef.current.ipd;
        const admId = targetAdmission?._id || targetAdmission?.admissionId;

        // Fetch live admission details and advances so status (Discharged vs Active) and settlement payments are real-time
        let liveAdmission: any = targetAdmission ? { ...targetAdmission } : null;
        let liveAdvances: Payment[] = [];
        let liveSummaryMapped: any = null;

        if (admId) {
            try {
                const billSummary = await ipdService.getBillSummary(admId);
                if (billSummary) {
                    if (billSummary.status) {
                        liveAdmission = { ...(liveAdmission || {}), status: billSummary.status, dischargeDate: billSummary.admission?.dischargeDate || liveAdmission?.dischargeDate };
                    }
                    if (Array.isArray(billSummary.advances)) {
                        liveAdvances = billSummary.advances.map((adv: any, i: number) => normalizePayment(adv, i));
                    }
                    liveSummaryMapped = mapBillSummaryToState(billSummary, targetAdmission);
                }
            } catch (summaryErr) {
                console.warn("Could not fetch live bill summary:", summaryErr);
            }
        }

        if (liveAdmission) {
            setAdmission(liveAdmission);
        }

        const isInternalIssuance = (p: Payment) => {
            const m = String(p.mode || '').trim().toLowerCase();
            if (m === 'other' || m === 'ipd settled' || m === 'ipd billing' || m === 'credit') return true;
            const r = String(p.receiptNo || '').trim().toUpperCase();
            if (r.startsWith('RAM-114-0029') || r.startsWith('RAM-503-0030') || r.startsWith('RAM-676-0031')) return true;
            if (['REC00146', 'REC00147', 'REC00148'].includes(r)) return true;
            return false;
        };

        const mergePaymentsWithLive = (basePayments: Payment[]): Payment[] => {
            const cleanBase = (basePayments || []).filter(p => !isInternalIssuance(p));
            if (liveAdvances.length === 0) return cleanBase;

            const merged: Payment[] = [...liveAdvances.filter(p => !isInternalIssuance(p))];
            cleanBase.forEach(bp => {
                const bpNo = (bp.receiptNo || '').trim().toUpperCase();
                const bpRef = ((bp as any).reference || '').trim().toUpperCase();
                const exists = merged.some(lp => {
                    const lpNo = (lp.receiptNo || '').trim().toUpperCase();
                    const lpRef = ((lp as any).reference || '').trim().toUpperCase();
                    if (bpNo && lpNo && bpNo === lpNo) return true;
                    if (bpNo && lpRef && bpNo === lpRef) return true;
                    if (bpRef && lpNo && bpRef === lpNo) return true;
                    if (bpRef && lpRef && bpRef === lpRef) return true;
                    if (bp.id && lp.id && bp.id === lp.id) return true;
                    if ((bpNo === 'REC00264' && lpNo === 'RAM-727-0039') || (bpNo === 'RAM-727-0039' && lpNo === 'REC00264')) return true;
                    // Deduplicate identical amounts collected for the same encounter
                    if (bp.amount > 0 && bp.amount === lp.amount && Math.abs(new Date(bp.date).getTime() - new Date(lp.date).getTime()) < 86400000) return true;
                    return false;
                });
                if (!exists) {
                    merged.push(bp);
                }
            });
            return merged;
        };

        const mergeMedsWithLive = (baseMeds: MedCharge[]): MedCharge[] => {
            if (!liveSummaryMapped || !Array.isArray(liveSummaryMapped.meds) || liveSummaryMapped.meds.length === 0) {
                return baseMeds;
            }
            const liveMeds: MedCharge[] = liveSummaryMapped.meds;
            const hasGroupedBills = liveMeds.some(lm => (lm.medicineName || '').includes('Pharmacy Bill') || (lm.detailedItems && lm.detailedItems.length > 0));
            if (hasGroupedBills) {
                const customMeds = (baseMeds || []).filter(bm => 
                    !(bm.medicineName || '').includes('Pharmacy Bill') && 
                    !liveMeds.some(lm => (lm.medicineName || '').toLowerCase() === (bm.medicineName || '').toLowerCase())
                );
                return [...liveMeds, ...customMeds];
            }

            const merged = [...baseMeds];
            liveMeds.forEach(lm => {
                const lmName = (lm.medicineName || '').trim().toLowerCase();
                const exists = merged.some(bm => {
                    const bmName = (bm.medicineName || '').trim().toLowerCase();
                    return bmName && lmName && (bmName === lmName || bmName.includes(lmName) || lmName.includes(bmName));
                });
                if (!exists) {
                    merged.push(lm);
                }
            });
            return merged;
        };

        // First check local draft for instant persistence across page navigation
        try {
            const localDraftStr = localStorage.getItem(`txn_report_${patientId}`);
            if (localDraftStr) {
                const localDraft = JSON.parse(localDraftStr);
                if (localDraft && Array.isArray(localDraft.admissions) && localDraft.admissions.length > 0) {
                    setDoctors((localDraft.doctors || []).map(normalizeDoctor));
                    setAdmis((localDraft.admissions || []).map(normalizeAdmission));
                    setMeds(mergeMedsWithLive((localDraft.meds || []).map(normalizeMed)));
                    setServices((localDraft.services || []).map(normalizeService));
                    setDiags([...(localDraft.diags || []), ...(localDraft.rads || [])].map((x: any, i: number) => normalizeDiag(x, i, x.category || 'investigation')));
                    setPay(mergePaymentsWithLive((localDraft.payments || []).map(normalizePayment)));
                    setDiscount(localDraft.discount || localDraft.totals?.discount || 0);
                    resetDiscountMeta(localDraft.discountName || localDraft.totals?.discountName, localDraft.discountReason || localDraft.totals?.discountReason);
                    if (localDraft.loadReportId) setLoadReportId(localDraft.loadReportId);
                    if (liveAdmission) setAdmission(liveAdmission);
                    else if (localDraft.admission) setAdmission(localDraft.admission);
                    setIsLoadingActive(false);
                    return;
                }
            }
        } catch (draftErr) {
            console.warn("Could not load local draft:", draftErr);
        }

        // Prefer patient's latest saved report over raw data so edited dates and amounts are preserved
        try {
            const savedList = Array.isArray(prefetchedReports)
                ? prefetchedReports
                : await helpdeskService.getPatientTransactionReports(patientId);
            if (Array.isArray(savedList) && savedList.length > 0) {
                const r = urlLoadReportId ? (savedList.find((x: any) => x._id === urlLoadReportId) || savedList[0]) : savedList[0];
                setDoctors((r.reportData?.doctors || []).map(normalizeDoctor));
                setAdmis((r.reportData?.admissions || []).map(normalizeAdmission));
                setMeds(mergeMedsWithLive((r.reportData?.meds || []).map(normalizeMed)));
                setServices((r.reportData?.services || []).map(normalizeService));
                setDiags([
                    ...(r.reportData?.diags || []).map((x: any, i: number) => normalizeDiag(x, i, 'investigation')),
                    ...(r.reportData?.rads || []).map((x: any, i: number) => normalizeDiag(x, i, 'radiology'))
                ]);
                setPay(mergePaymentsWithLive((r.reportData?.payments || []).map(normalizePayment)));
                setDiscount(r.totals?.discount || 0);
                resetDiscountMeta(r.totals?.discountName, r.totals?.discountReason);
                if (liveAdmission) setAdmission(liveAdmission);
                else if (r.admission) setAdmission(r.admission);
                else if (r.reportData?.admission) setAdmission(r.reportData.admission);
                if (r.reportData?.dischargeData) setDischargeData(r.reportData.dischargeData);
                else if (r.dischargeData) setDischargeData(r.dischargeData);
                if (!loadReportId) setLoadReportId(r._id);
                setIsLoadingActive(false);
                return;
            }
        } catch (e) {
            console.warn("Could not check saved reports before loading encounter:", e);
        }

        if (type === 'IPD') {
            const targetAdmission = ipdRecord || availableEncountersRef.current.ipd;
            if (targetAdmission) setAdmission(targetAdmission);
            try {
                const admId = targetAdmission?._id || targetAdmission?.admissionId;
                let loaded = false;
                if (admId) {
                    try {
                        const billSummary = await ipdService.getBillSummary(admId);
                        if (billSummary && (billSummary.extraCharges || billSummary.bedCharges)) {
                            const mapped = mapBillSummaryToState(billSummary, targetAdmission);
                            if (mapped) {
                                setDoctors(mapped.doctors);
                                setAdmis(mapped.admissions);
                                setMeds(mapped.meds);
                                setServices(mapped.services);
                                setDiags(mapped.diags);
                                setPay((mapped.payments || []).map(normalizePayment));
                                setDiscount(mapped.discount);
                                resetDiscountMeta(mapped.discountName, mapped.discountReason);
                                loaded = true;
                            }
                        }
                    } catch (e) {
                        console.warn("Failed to get billSummary directly:", e);
                    }
                }
                if (!loaded) {
                    const ipdBill = await helpdeskService.getIPDFinalBill(patientId);
                    if (Array.isArray(ipdBill) && ipdBill.length > 0) {
                        const r = ipdBill[0];
                        setDoctors((r.reportData?.doctors || []).map(normalizeDoctor));
                        setAdmis((r.reportData?.admissions || []).map(normalizeAdmission));
                        setMeds((r.reportData?.meds || []).map(normalizeMed));
                        setServices((r.reportData?.services || []).map(normalizeService));
                        setDiags([
                            ...(r.reportData?.diags || []).map((x: any, i: number) => normalizeDiag(x, i, 'investigation')),
                            ...(r.reportData?.rads || []).map((x: any, i: number) => normalizeDiag(x, i, 'radiology'))
                        ]);
                        setPay((r.reportData?.payments || []).map(normalizePayment));
                        setDiscount(r.totals?.discount || 0);
                        resetDiscountMeta(r.totals?.discountName, r.totals?.discountReason);
                        if (r.admission) setAdmission(r.admission);
                    } else {
                        setDoctors([]);
                        setAdmis([]);
                        setMeds([]);
                        setServices([]);
                        setDiags([]);
                        setPay([]);
                        setDiscount(0);
                        resetDiscountMeta();
                    }
                }

                // Query dedicated DischargeSummary database model for this patient and admission
                const targetAdm = ipdRecord || availableEncountersRef.current.ipd;
                helpdeskService.getDischargeSummary(patientId, targetAdm?._id || targetAdm?.admissionId)
                    .then(res => {
                        if (res?.data && (res.data.dischargeMedications?.length || res.data.finalDiagnosis || res.data.treatmentAndCourse)) {
                            setDischargeData(prev => {
                                const draftStr = typeof window !== 'undefined' ? localStorage.getItem(`discharge_draft_${patientId}`) : null;
                                if (draftStr) {
                                    try {
                                        const draft = JSON.parse(draftStr);
                                        return { ...res.data, ...draft };
                                    } catch (e) {}
                                }
                                return res.data;
                            });
                        }
                    })
                    .catch(() => {});
            } catch (err) {
                console.error("Failed to load IPD bill:", err);
        } finally {
                setIsLoadingActive(false);
            }
        }
    }, [patientId, urlLoadReportId, resetDiscountMeta]);

    useEffect(() => {
        if (!patientId) return;

        let cancelled = false;
        setIsLoadingActive(true);
        setHasActiveAdmission(true);

        Promise.allSettled([
            helpdeskService.getPatientById(patientId),
            helpdeskService.getPatientIPDAdmissions(patientId),
            helpdeskService.getPatientVisitHistory(patientId),
            helpdeskService.getPatientTransactionReports(patientId),
        ]).then(([patRes, ipdRes, opdRes, repRes]) => {
            if (cancelled) return;

            if (patRes.status === 'fulfilled' && patRes.value) {
                setPatient((prev: any) => ({ ...(prev || {}), ...patRes.value }));
            } else if (patRes.status === 'rejected') {
                console.error("Failed to fetch patient:", patRes.reason);
                toast.error("Could not load patient details");
            }

            const ipds = ipdRes.status === 'fulfilled' ? (ipdRes.value?.admissions || (Array.isArray(ipdRes.value) ? ipdRes.value : [])) : [];
            const opds = opdRes.status === 'fulfilled' ? (opdRes.value?.data || (Array.isArray(opdRes.value) ? opdRes.value : [])) : [];
            const prefetchedReports = repRes.status === 'fulfilled' && Array.isArray(repRes.value) ? repRes.value : undefined;
            if (prefetchedReports) {
                setSavedReports(prefetchedReports);
            }

            setTotalAdmissionsCount(ipds.length + opds.length);

            let latestIPD: any = null;
            if (ipds.length > 0) {
                latestIPD = ipds.sort((a: any, b: any) => {
                    const dateB = b.createdAt ? new Date(b.createdAt).getTime() : new Date(b.admissionDate).getTime();
                    const dateA = a.createdAt ? new Date(a.createdAt).getTime() : new Date(a.admissionDate).getTime();
                    return dateB - dateA;
                })[0];
            }

            let latestOPD: any = null;
            if (opds.length > 0) {
                latestOPD = opds.sort((a: any, b: any) => {
                    const dateB = b.date ? new Date(b.date).getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
                    const dateA = a.date ? new Date(a.date).getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
                    return dateB - dateA;
                })[0];
            }

            const nextEncounters = { ipd: latestIPD, opd: latestOPD };
            availableEncountersRef.current = nextEncounters;
            setAvailableEncounters(nextEncounters);
            if (latestIPD) {
                setAdmission((prev: any) => ({
                    ...(latestIPD || {}),
                    ...(prev || {}),
                    status: (/discharged/i.test(latestIPD.status || '')) ? latestIPD.status : (prev?.status || latestIPD.status),
                    dischargeDate: latestIPD.dischargeDate || prev?.dischargeDate,
                    dischargeType: latestIPD.dischargeType || prev?.dischargeType || 'Regular',
                }));
            }

            if (!urlLoadReportId) {
                initialLoadedRef.current = patientId;
                if (latestIPD) {
                    loadEncounterData('IPD', latestIPD, prefetchedReports);
                } else {
                    loadEncounterData('OPD', undefined, prefetchedReports);
                }
            } else {
                setIsLoadingActive(false);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [patientId, urlLoadReportId, loadEncounterData]);

    const fetchHistory = useCallback((shouldPopulateForm: boolean = false) => {
        if (!patientId) return;

        const fetchStandard = helpdeskService.getPatientTransactionReports(patientId);
        const fetchAuto = loadReportId?.startsWith('AUTO_BILL_')
            ? helpdeskService.getIPDFinalBill(patientId).catch(() => [])
            : Promise.resolve([]);

        Promise.all([fetchStandard, fetchAuto])
            .then(([standardReports, autoReports]) => {
                const combinedReports = [...standardReports, ...(autoReports as any[])];
                setSavedReports(combinedReports);

                if (shouldPopulateForm) {
                    const activeReport = loadReportId
                        ? combinedReports.find((x: any) => x._id === loadReportId)
                        : (standardReports && standardReports.length > 0 ? standardReports[0] : null);

                    if (activeReport) {
                        const r = activeReport;
                        setDoctors((r.reportData?.doctors || []).map(normalizeDoctor));
                        setAdmis((r.reportData?.admissions || []).map(normalizeAdmission));
                        setMeds((r.reportData?.meds || []).map(normalizeMed));
                        setServices((r.reportData?.services || []).map(normalizeService));
                        setDiags([
                            ...(r.reportData?.diags || []).map((x: any, i: number) => normalizeDiag(x, i, 'investigation')),
                            ...(r.reportData?.rads || []).map((x: any, i: number) => normalizeDiag(x, i, 'radiology'))
                        ]);
                        setPay((r.reportData?.payments || []).map(normalizePayment));
                        setDiscount(r.totals?.discount || 0);
                        resetDiscountMeta(r.totals?.discountName, r.totals?.discountReason);
                        if (r.reportData?.dischargeData) {
                            setDischargeData(r.reportData.dischargeData);
                        } else if (r.dischargeData) {
                            setDischargeData(r.dischargeData);
                        }
                        const isIPD = Boolean(r.admission || r.reportData?.admission || (r.reportData?.admissions && r.reportData.admissions.length > 0) || !r.reportData?.isOPD);
                        setPatientType(isIPD ? 'IPD' : 'OPD');
                        setActiveEncounterType(isIPD ? 'IPD' : 'OPD');

                        const rawAdm = r.admission || r.reportData?.admission;
                        if (rawAdm) {
                            setAdmission((prev: any) => ({
                                ...(prev || {}),
                                ...rawAdm,
                                status: (prev?.status && /discharged/i.test(prev.status)) ? prev.status : (rawAdm.status || prev?.status),
                                dischargeDate: prev?.dischargeDate || rawAdm.dischargeDate || r.reportData?.dischargeData?.dischargeDate,
                                dischargeType: prev?.dischargeType || rawAdm.dischargeType || r.reportData?.dischargeData?.dischargeType || 'Regular',
                            }));
                        }
                        if (!loadReportId) setLoadReportId(r._id);

                        const admId = rawAdm?._id || rawAdm?.admissionId || r.admission?._id || r.admissionId || r.reportData?.admissionId || r.reportData?.admission?._id;
                        if (admId) {
                            ipdService.getBillSummary(admId).then((summary: any) => {
                                if (summary) {
                                    setAdmission((curr: any) => ({
                                        ...(curr || {}),
                                        status: summary.status || curr?.status,
                                        dischargeDate: summary.admission?.dischargeDate || summary.dischargeDate || curr?.dischargeDate,
                                        dischargeType: summary.admission?.dischargeType || summary.dischargeType || curr?.dischargeType || 'Regular',
                                    }));
                                }
                            }).catch(() => {});
                        }
                        if (patientId) {
                            helpdeskService.getDischargeSummary(patientId, admId)
                                .then(res => {
                                    if (res?.data && (res.data.dischargeMedications?.length || res.data.finalDiagnosis || res.data.treatmentAndCourse || res.data.dischargeDate)) {
                                        setDischargeData(res.data);
                                        if (res.data.dischargeDate) {
                                            setAdmission((curr: any) => ({
                                                ...(curr || {}),
                                                status: 'Discharged',
                                                dischargeDate: res.data.dischargeDate || curr?.dischargeDate,
                                                dischargeType: res.data.dischargeType || curr?.dischargeType || 'Regular',
                                            }));
                                        }
                                    } else {
                                        try {
                                            const cached = (admId && localStorage.getItem(`discharge_data_${admId}`)) || localStorage.getItem(`discharge_data_${patientId}`);
                                            if (cached) setDischargeData(JSON.parse(cached));
                                        } catch (e) {}
                                    }
                                })
                                .catch(() => {
                                    try {
                                        const cached = (admId && localStorage.getItem(`discharge_data_${admId}`)) || localStorage.getItem(`discharge_data_${patientId}`);
                                        if (cached) setDischargeData(JSON.parse(cached));
                                    } catch (e) {}
                                });
                        }
                        if (!formatParam) {
                            if (r.reportData?.templateFormat) setTemplateFormat(r.reportData.templateFormat);
                            else if (r.templateFormat) setTemplateFormat(r.templateFormat);
                        }
                    } else if (urlLoadReportId) {
                        setLoadReportId(null);
                        const fallbackAdm = availableEncountersRef.current.ipd;
                        if (fallbackAdm) {
                            loadEncounterData('IPD', fallbackAdm);
                        } else if (availableEncountersRef.current.opd) {
                            loadEncounterData('OPD');
                        }
                    }
                }
            })
            .catch(err => console.error("Failed to fetch history:", err));
    }, [patientId, urlLoadReportId, formatParam, loadEncounterData, resetDiscountMeta]);

    const initialLoadedRef = useRef<string | null>(null);
    useEffect(() => {
        if (!patientId) return;
        if (urlLoadReportId && initialLoadedRef.current !== `${patientId}:${urlLoadReportId}`) {
            initialLoadedRef.current = `${patientId}:${urlLoadReportId}`;
            fetchHistory(true);
        }
    }, [patientId, urlLoadReportId, fetchHistory]);

    const totDoc = doctors.reduce((s, r) => s + (r.amount != null ? r.amount : r.rate * r.visits), 0);
    const totAdm = admissions.reduce((s, r) => s + (r.amount != null ? r.amount : (r.rate * (typeof r.days === 'number' ? r.days : 1))), 0);
    const totMed = meds.reduce((s, r) => s + (r.amount != null ? r.amount : r.rate * r.quantity), 0);
    const totSvc = services.reduce((s, r) => s + (r.amount != null ? r.amount : r.rate * (Number(r.quantity) || 1)), 0);
    const isPaymentPaid = (p: Payment): boolean => {
        if (!p) return false;
        const st = String(p.status || '').trim().toLowerCase();
        if (!st || st === 'paid' || st === 'completed' || st === 'settlement' || st === 'advance' || st === 'success' || st === 'cleared') {
            return true;
        }
        if (st.includes('fail') || st.includes('cancel') || st.includes('reverse') || st.includes('pend')) {
            return false;
        }
        return true;
    };

    const totPaid = payments.filter(isPaymentPaid).reduce((s, r) => s + Number(r.amount || 0), 0);

    const visibleDiags = diags.filter(d =>
        d.category === 'radiology' ? printConfig.radiology : printConfig.investigations
    );
    const totDiagActive = visibleDiags.reduce((s, r) => s + (r.amount != null ? r.amount : r.rate * r.quantity), 0);

    const activeTotDoc = printConfig.consultations ? totDoc : 0;
    const activeTotAdm = (patientType !== 'OPD' && printConfig.wards) ? totAdm : 0;
    const activeTotMed = printConfig.pharmacy ? totMed : 0;
    const activeTotSvc = printConfig.services ? totSvc : 0;
    const activeTotDiag = totDiagActive;
    const activeTotPaid = printConfig.receipts ? totPaid : 0;

    const grand = activeTotDoc + activeTotAdm + activeTotMed + activeTotSvc + activeTotDiag;
    const rawBalance = grand - discount - activeTotPaid;
    const balance = (rawBalance < 0 && rawBalance > -1) ? 0 : rawBalance;

    // Date Range Filtered Calculations
    const isDateFilterActive = Boolean(filterStartDate || filterEndDate);

    const rangeDoctors = useMemo(() => isDateFilterActive ? doctors.filter(d => isDateInRange(d.date)) : doctors, [doctors, isDateInRange, isDateFilterActive]);
    const rangeAdmissions = useMemo(() => isDateFilterActive ? admissions.filter(a => isDateInRange(a.date, admission?.admissionDate)) : admissions, [admissions, isDateInRange, admission, isDateFilterActive]);
    const rangeMeds = useMemo(() => isDateFilterActive ? meds.filter(m => isDateInRange(m.date, admission?.admissionDate)) : meds, [meds, isDateInRange, admission, isDateFilterActive]);
    const rangeServices = useMemo(() => isDateFilterActive ? services.filter(s => isDateInRange(s.date, admission?.admissionDate)) : services, [services, isDateInRange, admission, isDateFilterActive]);
    const rangeDiags = useMemo(() => isDateFilterActive ? visibleDiags.filter(d => isDateInRange(d.date, admission?.admissionDate)) : visibleDiags, [visibleDiags, isDateInRange, admission, isDateFilterActive]);
    const rangePayments = useMemo(() => isDateFilterActive ? payments.filter(p => isPaymentPaid(p) && isDateInRange(p.date, admission?.admissionDate)) : payments.filter(isPaymentPaid), [payments, isDateInRange, admission, isDateFilterActive]);
    const uiRangePayments = useMemo(() => isDateFilterActive ? payments.filter(p => isDateInRange(p.date, admission?.admissionDate)) : payments, [payments, isDateInRange, admission, isDateFilterActive]);

    const rangeTotDoc = rangeDoctors.reduce((s, r) => s + (r.amount != null ? r.amount : r.rate * r.visits), 0);
    const rangeTotAdm = rangeAdmissions.reduce((s, r) => s + (r.amount != null ? r.amount : (r.rate * (typeof r.days === 'number' ? r.days : 1))), 0);
    const rangeTotMed = rangeMeds.reduce((s, r) => s + (r.amount != null ? r.amount : r.rate * r.quantity), 0);
    const rangeTotSvc = rangeServices.reduce((s, r) => s + (r.amount != null ? r.amount : r.rate * (Number(r.quantity) || 1)), 0);
    const rangeTotDiag = rangeDiags.reduce((s, r) => s + (r.amount != null ? r.amount : r.rate * r.quantity), 0);

    const rangeActiveTotDoc = printConfig.consultations ? rangeTotDoc : 0;
    const rangeActiveTotAdm = (patientType !== 'OPD' && printConfig.wards) ? rangeTotAdm : 0;
    const rangeActiveTotMed = printConfig.pharmacy ? rangeTotMed : 0;
    const rangeActiveTotSvc = printConfig.services ? rangeTotSvc : 0;
    const rangeActiveTotDiag = rangeTotDiag;
    const rangeActiveTotPaid = rangePayments.reduce((s, r) => s + Number(r.amount || 0), 0);

    const rangeGrand = rangeActiveTotDoc + rangeActiveTotAdm + rangeActiveTotMed + rangeActiveTotSvc + rangeActiveTotDiag;
    const rangeRawBalance = rangeGrand - (isDateFilterActive ? 0 : discount) - rangeActiveTotPaid;
    const rangeBalance = (rangeRawBalance < 0 && rangeRawBalance > -1) ? 0 : rangeRawBalance;

    const buildPrintPayload = () => {
        const h = hospital || { name: 'Hospital Name', address: 'Hospital Address', phone: 'Contact Info' };

        const baseAdm = activeEncounterType === 'IPD' ? (admission || availableEncounters.ipd || {}) : (admission || {});
        const currentAdm = {
            ...(availableEncounters.ipd || {}),
            ...(baseAdm || {}),
            status: (availableEncounters.ipd?.status && /discharged/i.test(availableEncounters.ipd.status))
                ? availableEncounters.ipd.status
                : (baseAdm?.status || availableEncounters.ipd?.status),
            dischargeDate: availableEncounters.ipd?.dischargeDate || baseAdm?.dischargeDate || dischargeData?.dischargeDate || (baseAdm?.status === 'Discharged' ? baseAdm?.updatedAt : undefined),
            dischargeType: availableEncounters.ipd?.dischargeType || baseAdm?.dischargeType || dischargeData?.dischargeType || 'Regular',
        };

        const docRef =
            patient?.doctorReference ||
            patient?.referredBy ||
            patient?.profile?.doctorReference ||
            patient?.profile?.referredBy ||
            patient?.lastVisit?.doctorReference ||
            patient?.lastVisit?.patientDetails?.doctorReference ||
            patient?.patientDetails?.doctorReference ||
            currentAdm?.doctorReference ||
            currentAdm?.referredBy ||
            '';

        const gName =
            patient?.guardianName ||
            patient?.GuardianName ||
            patient?.profile?.GuardianName ||
            patient?.profile?.guardianName ||
            patient?.user?.guardianName ||
            patient?.user?.GuardianName ||
            currentAdm?.guardianName ||
            '';
        const gMob =
            patient?.guardianMobile ||
            patient?.GuardianMobile ||
            patient?.profile?.GuardianMobile ||
            patient?.profile?.guardianMobile ||
            patient?.user?.guardianMobile ||
            currentAdm?.guardianMobile ||
            '';

        const activeDiags = (isDateFilterActive ? rangeDiags : diags).filter(d =>
            d.category === 'radiology' ? printConfig.radiology : printConfig.investigations
        );
        const reportData = {
            doctors: printConfig.consultations ? (isDateFilterActive ? rangeDoctors : doctors) : [],
            admissions: (patientType !== 'OPD' && printConfig.wards) ? (isDateFilterActive ? rangeAdmissions : admissions) : [],
            meds: printConfig.pharmacy ? (isDateFilterActive ? rangeMeds : meds) : [],
            services: printConfig.services ? (isDateFilterActive ? rangeServices : services) : [],
            diags: printConfig.investigations ? activeDiags.filter(d => d.category !== 'radiology') : [],
            rads: printConfig.radiology ? activeDiags.filter(d => d.category === 'radiology') : [],
            payments: printConfig.receipts ? (isDateFilterActive ? rangePayments : payments) : [],
            isOPD: patientType === 'OPD',
            doctorReference: docRef,
            referredBy: docRef,
            guardianName: gName,
            GuardianName: gName,
            guardianMobile: gMob,
            GuardianMobile: gMob,
            allDetailedItems,
            dischargeData,
        };
        const totals = isDateFilterActive
            ? { grandTotal: rangeGrand, totalPaid: rangeActiveTotPaid, balance: rangeBalance, discount: 0 }
            : {
                grandTotal: grand,
                totalPaid: activeTotPaid,
                balance: balance,
                discount: discount,
                discountName: discount > 0 ? discountName.trim() : undefined,
                discountReason: discount > 0 ? (discountReason.trim() || undefined) : undefined,
              };

        const isActuallyDischarged = /discharged/i.test(currentAdm?.status || '') && !/active|admitted/i.test(currentAdm?.status || '');
        return { h, currentAdm, reportData, totals, isActuallyDischarged };
    };

    const handlePrint = () => {
        if (dateValidationError) {
            toast.error(dateValidationError);
            return;
        }
        const discErr = validateDiscountMeta(isDateFilterActive ? 0 : discount, discountName);
        if (discErr) {
            toast.error(discErr);
            return;
        }
        const { h, currentAdm, reportData, totals, isActuallyDischarged } = buildPrintPayload();
        setIsSplitPreview(false);
        const html = templateFormat === 'discharge'
            ? generateDischargeSummaryHTML(h, patient || {}, currentAdm, reportData, dischargeData)
            : generateTransactionReportHTML(h, patient || {}, currentAdm, reportData, totals, printConfig, {
                isHistory: Boolean(loadReportId),
                isFinalBill: isActuallyDischarged
            });

        setPreviewTitle(templateFormat === 'discharge' ? 'Discharge Summary - Print Preview' : 'Detailed Financial Statement - Print Preview');
        setPreviewHtml(html);
    };

    const handleSplitPrint = (
        category: SplitBillCategory = 'all',
        dim: SplitDimension = splitDimension,
        modeKey: string = selectedModeKey
    ) => {
        if (dateValidationError) {
            toast.error(dateValidationError);
            return;
        }
        const discErr = validateDiscountMeta(isDateFilterActive ? 0 : discount, discountName);
        if (discErr) {
            toast.error(discErr);
            return;
        }
        if (!patientId) {
            toast.error('Please select a patient first');
            return;
        }
        const { h, currentAdm, reportData, totals, isActuallyDischarged } = buildPrintPayload();
        const sections = getSplitBillSections(reportData, totals, printConfig, {
            isFinalBill: isActuallyDischarged,
            isOPD: patientType === 'OPD',
        });
        const modeSecs = getPaymentModeSplitSections(reportData.payments || []);
        if (sections.length === 0 && modeSecs.length === 0) {
            toast.error('No billable items or receipts available to split');
            return;
        }
        setSplitSections(sections);
        setPaymentModeSections(modeSecs);
        setSplitDimension(dim);
        setSplitCategory(category);
        setSelectedModeKey(modeKey);
        setIsSplitPreview(true);
        const html = dim === 'paymentMode'
            ? generatePaymentModeSplitBillsHTML(h, patient || {}, currentAdm, reportData, totals, printConfig, {
                isHistory: Boolean(loadReportId),
                isFinalBill: isActuallyDischarged,
                isOPD: patientType === 'OPD',
                selectedModeKey: modeKey,
            })
            : generateSplitBillsHTML(h, patient || {}, currentAdm, reportData, totals, printConfig, {
                isHistory: Boolean(loadReportId),
                isFinalBill: isActuallyDischarged,
                isOPD: patientType === 'OPD',
                splitCategory: category,
            });
        setPreviewTitle(dim === 'paymentMode' ? 'Payment Mode Split Bills (Cash / UPI / Card) - Print Preview' : 'Insurance Split Bills - Print Preview');
        setPreviewHtml(html);
    };

    const isManualReport = loadReportId && !loadReportId.startsWith('AUTO_BILL_');

    const handleSaveReport = async () => {
        if (!patientId) {
            toast.error("Please select a patient first");
            return;
        }
        const discErr = validateDiscountMeta(discount, discountName);
        if (discErr) {
            toast.error(discErr);
            return;
        }

        try {
            setIsSaving(true);
            const docRef =
                patient?.doctorReference ||
                patient?.referredBy ||
                patient?.profile?.doctorReference ||
                patient?.profile?.referredBy ||
                patient?.lastVisit?.doctorReference ||
                patient?.lastVisit?.patientDetails?.doctorReference ||
                patient?.patientDetails?.doctorReference ||
                admission?.doctorReference ||
                admission?.referredBy ||
                '';

            const gName =
                patient?.guardianName ||
                patient?.GuardianName ||
                patient?.profile?.GuardianName ||
                patient?.profile?.guardianName ||
                patient?.user?.guardianName ||
                patient?.user?.GuardianName ||
                admission?.guardianName ||
                '';
            const gMob =
                patient?.guardianMobile ||
                patient?.GuardianMobile ||
                patient?.profile?.GuardianMobile ||
                patient?.profile?.guardianMobile ||
                patient?.user?.guardianMobile ||
                admission?.guardianMobile ||
                '';

            const currentAdm = admission || availableEncounters.ipd;
            const reportData = {
                doctors, admissions, meds, services, diags, payments,
                isOPD: patientType === 'OPD',
                printConfig,
                doctorReference: docRef,
                referredBy: docRef,
                guardianName: gName,
                GuardianName: gName,
                guardianMobile: gMob,
                GuardianMobile: gMob,
                templateFormat,
                dischargeData,
                admission: currentAdm,
                admissionId: currentAdm?.admissionId || currentAdm?._id || '',
            };
            const totals = {
                grandTotal: grand,
                totalPaid: activeTotPaid,
                balance: balance,
                discount: discount,
                discountName: discount > 0 ? discountName.trim() : undefined,
                discountReason: discount > 0 ? (discountReason.trim() || undefined) : undefined,
            };

            if (isManualReport) {
                await helpdeskService.updateTransactionReport(loadReportId, {
                    reportData,
                    totals,
                    admissionId: currentAdm?.admissionId || currentAdm?._id,
                    admission: currentAdm?._id,
                    templateFormat,
                });
                toast.success("Transaction report updated successfully!");
            } else {
                const saveRes: any = await helpdeskService.saveTransactionReport({
                    patientId,
                    admissionId: currentAdm?.admissionId || currentAdm?._id,
                    admission: currentAdm?._id,
                    reportData,
                    totals,
                    templateFormat,
                    generatedBy: "frontdesk"
                });
                if (saveRes?.report?._id) {
                    setLoadReportId(saveRes.report._id);
                }
                toast.success("Transaction report saved successfully!");
            }

            // Store discharge summary in dedicated DischargeSummary database model
            try {
                await helpdeskService.saveDischargeSummary({
                    patientId,
                    admissionId: currentAdm?.admissionId || currentAdm?._id,
                    admission: currentAdm?._id,
                    reportId: isManualReport ? loadReportId : undefined,
                    dischargeData,
                    savedBy: "frontdesk"
                });
            } catch (summaryErr) {
                console.error("Failed to save to separate DischargeSummary model:", summaryErr);
            }

            // Cache per admission and patient for instant retrieval
            if (currentAdm?._id) {
                try {
                    localStorage.setItem(`discharge_data_${currentAdm._id}`, JSON.stringify(dischargeData));
                    if (currentAdm.admissionId) {
                        localStorage.setItem(`discharge_data_${currentAdm.admissionId}`, JSON.stringify(dischargeData));
                    }
                } catch (e) {}
            }

            fetchHistory();
        } catch (error) {
            console.error("Failed to save report:", error);
            toast.error("Failed to store report in database");
        } finally {
            setIsSaving(false);
        }
    };

    const handleDeleteReport = async () => {
        if (!isManualReport) return;
        if (!confirm("Are you sure you want to delete this manual report? This cannot be undone.")) return;

        try {
            setIsDeleting(true);
            await helpdeskService.deleteTransactionReport(loadReportId);
            toast.success("Report deleted successfully!");
            router.push(`/${params.hospitalId}/frontdesk/transaction-history`);
        } catch (error) {
            console.error("Failed to delete report:", error);
            toast.error("Failed to delete report");
        } finally {
            setIsDeleting(false);
        }
    };

    // Auto-Save / Real-Time Database Sync Engine
    const autoSaveTimerRef = useRef<NodeJS.Timeout | null>(null);
    const [autoSaveStatus, setAutoSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');

    const stateRef = useRef({
        doctors, admissions, meds, services, diags, payments, discount, discountName, discountReason,
        patientId, admission, availableEncounters, loadReportId,
        patientType, printConfig, templateFormat, dischargeData, patient,
        grand, activeTotPaid, balance
    });

    useEffect(() => {
        stateRef.current = {
            doctors, admissions, meds, services, diags, payments, discount, discountName, discountReason,
            patientId, admission, availableEncounters, loadReportId,
            patientType, printConfig, templateFormat, dischargeData, patient,
            grand, activeTotPaid, balance
        };
    }, [doctors, admissions, meds, services, diags, payments, discount, discountName, discountReason, patientId, admission, availableEncounters, loadReportId, patientType, printConfig, templateFormat, dischargeData, patient, grand, activeTotPaid, balance]);

    const performAutoSave = useCallback(async () => {
        const snap = stateRef.current;
        if (!snap.patientId || snap.admissions.length === 0) return;
        if (snap.discount > 0 && !snap.discountName.trim()) return;

        try {
            setAutoSaveStatus('saving');
            const docRef =
                snap.patient?.doctorReference ||
                snap.patient?.referredBy ||
                snap.patient?.profile?.doctorReference ||
                snap.patient?.profile?.referredBy ||
                snap.admission?.doctorReference ||
                snap.admission?.referredBy ||
                '';

            const gName =
                snap.patient?.guardianName ||
                snap.patient?.GuardianName ||
                snap.patient?.profile?.GuardianName ||
                snap.admission?.guardianName ||
                '';
            const gMob =
                snap.patient?.guardianMobile ||
                snap.patient?.GuardianMobile ||
                snap.admission?.guardianMobile ||
                '';

            const currentAdm = snap.admission || snap.availableEncounters.ipd;
            const reportData = {
                doctors: snap.doctors,
                admissions: snap.admissions,
                meds: snap.meds,
                services: snap.services,
                diags: snap.diags,
                payments: snap.payments,
                isOPD: snap.patientType === 'OPD',
                printConfig: snap.printConfig,
                doctorReference: docRef,
                referredBy: docRef,
                guardianName: gName,
                GuardianName: gName,
                guardianMobile: gMob,
                GuardianMobile: gMob,
                templateFormat: snap.templateFormat,
                dischargeData: snap.dischargeData,
                admission: currentAdm,
                admissionId: currentAdm?.admissionId || currentAdm?._id || '',
            };
            const totals = {
                grandTotal: snap.grand,
                totalPaid: snap.activeTotPaid,
                balance: snap.balance,
                discount: snap.discount,
                discountName: snap.discount > 0 ? snap.discountName.trim() : undefined,
                discountReason: snap.discount > 0 ? (snap.discountReason.trim() || undefined) : undefined,
            };

            const isManual = !!(snap.loadReportId && !snap.loadReportId.startsWith('AUTO_BILL_'));
            if (isManual && snap.loadReportId) {
                await helpdeskService.updateTransactionReport(snap.loadReportId, {
                    reportData,
                    totals,
                    admissionId: currentAdm?.admissionId || currentAdm?._id,
                    admission: currentAdm?._id,
                    templateFormat: snap.templateFormat,
                });
            } else {
                const saveRes: any = await helpdeskService.saveTransactionReport({
                    patientId: snap.patientId,
                    admissionId: currentAdm?.admissionId || currentAdm?._id,
                    admission: currentAdm?._id,
                    reportData,
                    totals,
                    templateFormat: snap.templateFormat,
                    generatedBy: "frontdesk"
                });
                if (saveRes?.report?._id) {
                    setLoadReportId(saveRes.report._id);
                    stateRef.current.loadReportId = saveRes.report._id;
                }
            }

            localStorage.setItem(`txn_report_${snap.patientId}`, JSON.stringify({
                ...reportData,
                totals,
                loadReportId: stateRef.current.loadReportId
            }));

            setAutoSaveStatus('saved');
            setTimeout(() => setAutoSaveStatus('idle'), 2500);
        } catch (err) {
            console.warn("[AutoSave] Auto-sync to database error:", err);
            setAutoSaveStatus('idle');
        }
    }, []);

    const scheduleAutoSave = useCallback(() => {
        if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
        setAutoSaveStatus('saving');
        autoSaveTimerRef.current = setTimeout(() => {
            performAutoSave();
        }, 500);
    }, [performAutoSave]);

    const updD = (idOrIdx: any, k: keyof DoctorCharge, v: any) => {
        setDoctors(p => p.map((x, j) => {
            const match = typeof idOrIdx === 'string' ? x.id === idOrIdx : j === idOrIdx;
            if (!match) return x;
            const nx = { ...x, [k]: v };
            if (k === 'rate' || k === 'visits') nx.amount = nx.rate * nx.visits;
            return nx;
        }));
        scheduleAutoSave();
    };
    const updA = (idOrIdx: any, k: keyof AdmissionCharge, v: any) => {
        setAdmis(p => p.map((x, j) => {
            const match = typeof idOrIdx === 'string' ? x.id === idOrIdx : j === idOrIdx;
            if (!match) return x;
            const nx = { ...x, [k]: v };

            if (k === 'date') {
                const dischargeCutoff = admission?.dischargeDate || null;
                const stayCalc = calculateAdmissionStayHelper(v, nx.rate, dischargeCutoff);
                if (stayCalc) {
                    nx.days = stayCalc.readableDuration;
                    nx.amount = stayCalc.charge;
                }
                if (j === 0) {
                    setAdmission((prev: any) => prev ? { ...prev, admissionDate: v } : prev);
                }
            } else if (k === 'rate') {
                const newRate = Number(v) || 0;
                const dischargeCutoff = admission?.dischargeDate || null;
                if (nx.date) {
                    const stayCalc = calculateAdmissionStayHelper(nx.date, newRate, dischargeCutoff);
                    if (stayCalc) {
                        nx.amount = stayCalc.charge;
                    } else {
                        const parsed = parseDaysStringToAmount(nx.days, newRate);
                        nx.amount = parsed.amount;
                    }
                } else {
                    const parsed = parseDaysStringToAmount(nx.days, newRate);
                    nx.amount = parsed.amount;
                }
            } else if (k === 'days') {
                const parsed = parseDaysStringToAmount(v, nx.rate);
                nx.days = parsed.daysDisplay;
                nx.amount = parsed.amount;
            }

            return nx;
        }));
        scheduleAutoSave();
    };
    const updM = (idOrIdx: any, k: keyof MedCharge, v: any) => {
        setMeds(p => p.map((x, j) => {
            const match = typeof idOrIdx === 'string' ? x.id === idOrIdx : j === idOrIdx;
            if (!match) return x;
            const nx = { ...x, [k]: v };
            if (k === 'rate' || k === 'quantity') nx.amount = nx.rate * nx.quantity;
            return nx;
        }));
        scheduleAutoSave();
    };
    const updS = (idOrIdx: any, k: keyof ServiceCharge, v: any) => {
        setServices(p => p.map((x, j) => {
            const match = typeof idOrIdx === 'string' ? x.id === idOrIdx : j === idOrIdx;
            if (!match) return x;
            const nx = { ...x, [k]: v };
            if (k === 'rate' || k === 'quantity') nx.amount = nx.rate * (Number(nx.quantity) || 1);
            return nx;
        }));
        scheduleAutoSave();
    };
    const updDiag = (idOrIdx: any, k: keyof DiagCharge, v: any) => {
        setDiags(p => p.map((x, j) => {
            const match = typeof idOrIdx === 'string' ? x.id === idOrIdx : j === idOrIdx;
            if (!match) return x;
            const nx = { ...x, [k]: v };
            if (k === 'rate' || k === 'quantity') nx.amount = nx.rate * nx.quantity;
            return nx;
        }));
        scheduleAutoSave();
    };
    const updP = (idOrIdx: any, k: keyof Payment, v: any) => {
        setPay(p => p.map((x, j) => {
            const match = typeof idOrIdx === 'string' ? x.id === idOrIdx : j === idOrIdx;
            return match ? { ...x, [k]: v } : x;
        }));
        scheduleAutoSave();
    };

    // Detect duplicate services that can be merged
    const mergeableServicesGroups = React.useMemo(() => {
        const map: Record<string, ServiceCharge[]> = {};
        services.forEach(s => {
            const { baseName } = parseDurationToMins(s.serviceName || '');
            if (!baseName) return;
            const key = baseName.toUpperCase();
            if (!map[key]) map[key] = [];
            map[key].push(s);
        });
        return Object.entries(map).filter(([_, items]) => items.length > 1);
    }, [services]);

    const [isMergingServices, setIsMergingServices] = useState(false);
    const [unmergingSvcId, setUnmergingSvcId] = useState<string | null>(null);

    const handleMergeSimilarServices = async () => {
        if (mergeableServicesGroups.length === 0 || isMergingServices) return;
        setIsMergingServices(true);
        try {
            const targetAdm = admission || availableEncounters.ipd;
            const admId = targetAdm?._id || targetAdm?.admissionId;

            if (admId) {
                const billSummary = await ipdService.getBillSummary(admId);
                const extraItems = billSummary?.extraCharges?.items || [];
                let backendMerged = false;

                for (const [key] of mergeableServicesGroups) {
                    const matched = extraItems.filter((i: any) => {
                        const { baseName } = parseDurationToMins(i.description || '');
                        return baseName.toUpperCase() === key && i.status !== 'Reversed';
                    });
                    if (matched.length > 1) {
                        const [primary, ...secondaries] = matched;
                        const totalAmt = matched.reduce((s: number, i: any) => s + Number(i.amount || 0), 0);
                        const { baseName, isQty } = parseDurationToMins(primary.description || '');
                        let mergedDesc: string;
                        if (isQty) {
                            const totalQty = matched.reduce((s: number, i: any) => s + (parseDurationToMins(i.description || '').qtyVal || 1), 0);
                            mergedDesc = `${baseName} (Qty/Days: ${totalQty})`;
                        } else {
                            const totalMins = matched.reduce((s: number, i: any) => s + parseDurationToMins(i.description || '').totalMins, 0);
                            mergedDesc = totalMins > 0 ? `${baseName} (${formatMinsToReadable(totalMins)})` : `${baseName} (Qty/Days: ${matched.length})`;
                        }
                        await ipdService.mergeExtraCharges({
                            primaryChargeId: primary._id,
                            mergeChargeIds: secondaries.map((s: any) => s._id),
                            mergedDescription: mergedDesc,
                            mergedAmount: totalAmt,
                        });
                        backendMerged = true;
                    }
                }

                if (backendMerged) {
                    toast.success("Charges merged successfully!");
                    loadEncounterData('IPD', targetAdm);
                    return;
                }
            }
        } catch (e: any) {
            console.warn("Backend merge sync:", e);
        } finally {
            setIsMergingServices(false);
        }

        // Local state fallback if not linked to active DB admission
        const newSvcs: ServiceCharge[] = [];
        const processed = new Set<string>();
        services.forEach(s => {
            const { baseName, isQty } = parseDurationToMins(s.serviceName || '');
            const key = baseName.toUpperCase();
            const group = mergeableServicesGroups.find(([k]) => k === key);
            if (!group) {
                newSvcs.push(s);
                return;
            }
            if (processed.has(key)) return;
            processed.add(key);

            const items = group[1];
            const totalAmt = items.reduce((s, i) => s + (i.amount != null ? i.amount : (i.rate * (Number(i.quantity) || 1))), 0);
            let mergedName: string;
            let resolvedQty = 1;
            let resolvedRate = totalAmt;
            if (isQty) {
                const totalQty = items.reduce((s, i) => s + (parseDurationToMins(i.serviceName || '').qtyVal || Number(i.quantity) || 1), 0);
                mergedName = `${baseName} (Qty/Days: ${totalQty})`;
                resolvedQty = totalQty;
                resolvedRate = Math.round((totalAmt / (totalQty || 1)) * 100) / 100;
            } else {
                const totalMins = items.reduce((s, i) => s + parseDurationToMins(i.serviceName || '').totalMins, 0);
                if (totalMins > 0) {
                    mergedName = `${baseName} (${formatMinsToReadable(totalMins)})`;
                } else {
                    mergedName = `${baseName} (Qty/Days: ${items.length})`;
                    resolvedQty = items.length;
                    resolvedRate = Math.round((totalAmt / items.length) * 100) / 100;
                }
            }
            newSvcs.push({
                ...items[0],
                serviceName: mergedName,
                quantity: resolvedQty,
                rate: resolvedRate,
                amount: totalAmt,
                isMerged: true,
            });
        });
        setServices(newSvcs);
        toast.success(`Merged ${mergeableServicesGroups.length} duplicate service group(s)!`);
        setIsMergingServices(false);
    };

    const handleUnmergeReportService = async (service: ServiceCharge) => {
        if (!service.rawChargeId) {
            toast.error("Original charge reference not found in database");
            return;
        }
        try {
            setUnmergingSvcId(service.id);
            await ipdService.unmergeExtraCharges(service.rawChargeId);
            toast.success("Charges unmerged successfully! Restoring individual items...");
            const targetAdm = admission || availableEncounters.ipd;
            if (targetAdm) {
                loadEncounterData('IPD', targetAdm);
            }
        } catch (e: any) {
            toast.error(e.response?.data?.message || e.message || "Failed to unmerge charges");
        } finally {
            setUnmergingSvcId(null);
        }
    };

    return (
        <div className="w-full max-w-[98%] mx-auto space-y-4 pb-20 animate-in fade-in slide-in-from-bottom-4 duration-700">
            {/* Header */}
            <div className="bg-white p-2.5 sm:p-3 rounded-xl border border-slate-200/80 shadow-2xs space-y-2">
                {/* Header Title & Status Row */}
                <div className="flex flex-col gap-1.5">
                    {/* Line 1: Title + Patient Name */}
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                            <div className="w-6 h-6 sm:w-8 sm:h-8 bg-indigo-600 rounded-lg flex items-center justify-center text-white shrink-0 shadow-2xs">
                                <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                            </div>
                            <h1 className="text-xs sm:text-base font-black text-slate-900 tracking-tight leading-none whitespace-nowrap">
                                {templateFormat === 'discharge' ? 'Discharge Summary' : 'Financial Statement'}
                            </h1>
                            {patient && (
                                <span className="bg-indigo-50 text-indigo-700 px-1.5 sm:px-2 py-0.5 rounded-md text-[8.5px] sm:text-[10px] font-black uppercase tracking-wider border border-indigo-100/80 truncate max-w-[160px] sm:max-w-none">
                                    {formatPatientDisplayName(patient)}
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Line 2: OPD, Active, Visits: 2 AND Mode: Detailed Bill in the EXACT SAME ROW */}
                    <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                        {patientType && (
                            <span className={`px-1.5 py-0.5 rounded-md text-[8px] sm:text-[9px] font-black uppercase tracking-wider border ${patientType === 'IPD' ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-orange-50 text-orange-700 border-orange-200'}`}>
                                {patientType}
                            </span>
                        )}
                        {Boolean(
                            /discharged/i.test(admission?.status || '') ||
                            /discharged/i.test(availableEncounters.ipd?.status || '') ||
                            admission?.dischargeDate ||
                            availableEncounters.ipd?.dischargeDate ||
                            dischargeData?.dischargeDate
                        ) ? (
                            <span className="bg-emerald-100 text-emerald-800 border border-emerald-300 px-1.5 py-0.5 rounded-md text-[8px] sm:text-[9px] font-black uppercase tracking-wider flex items-center gap-1">
                                <CheckCircle className="w-2.5 h-2.5 text-emerald-600" />
                                <span>Discharged</span>
                            </span>
                        ) : (
                            <span className="bg-teal-50 text-teal-800 border border-teal-200 px-1.5 py-0.5 rounded-md text-[8px] sm:text-[9px] font-black uppercase tracking-wider flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-teal-500 animate-pulse" />
                                <span>Active</span>
                            </span>
                        )}
                        {totalAdmissionsCount > 0 && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] sm:text-[9px] font-bold text-slate-600 bg-slate-50 border border-slate-200/80">
                                <span>Visits: <strong className="font-black text-slate-800">{totalAdmissionsCount}</strong></span>
                            </span>
                        )}

                        {/* Mode: Detailed Bill right-aligned on the EXACT SAME ROW */}
                        <span className="text-[9px] sm:text-xs font-bold text-slate-400 ml-auto whitespace-nowrap">
                            Mode: <strong className="text-indigo-600">{templateFormat === 'discharge' ? 'Discharge Summary' : 'Detailed Bill'}</strong>
                        </span>
                    </div>
                </div>

                {/* Mobile Default Actions Bar (sm:hidden): ONLY Select/Change Patient, Clear, and Filters toggle */}
                <div className="sm:hidden w-full flex items-center justify-between gap-1.5 pt-1.5 border-t border-slate-100/80">
                    <div className="flex items-center gap-1.5">
                        <div className="relative shrink-0">
                            <button
                                onClick={() => setPatientSearchSource(prev => prev === 'mobile' ? null : 'mobile')}
                                className="h-7 px-2.5 bg-indigo-600 text-white font-bold text-[10px] rounded-lg hover:bg-indigo-700 transition-all flex items-center gap-1 cursor-pointer shadow-xs"
                            >
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>{patient ? "Change" : "Select"} Patient</span>
                            </button>
                            {patientSearchSource === 'mobile' && (
                                <PatientSearchDropdown
                                    onSelect={handleSelectPatient}
                                    onCancel={() => setPatientSearchSource(null)}
                                />
                            )}
                        </div>

                        {patientId && (
                            <button
                                onClick={handleClearPatient}
                                className="h-7 px-2.5 bg-white text-rose-600 font-bold text-[10px] rounded-lg border border-rose-200 hover:bg-rose-50 transition-all flex items-center gap-1 shrink-0 cursor-pointer shadow-xs"
                            >
                                <RefreshCw className="w-3 h-3" />
                                <span>Clear</span>
                            </button>
                        )}
                    </div>

                    {/* Filter Toggle Button for Mobile */}
                    <button
                        onClick={() => setIsMobileFiltersOpen(!isMobileFiltersOpen)}
                        className={`h-7 px-2.5 rounded-lg border text-[10px] font-bold uppercase tracking-wider transition-all flex items-center gap-1 shrink-0 ${
                            isMobileFiltersOpen || isDateFilterActive
                                ? 'bg-teal-50 border-teal-300 text-teal-700 shadow-xs'
                                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                        title="Toggle Filters & Report Options"
                    >
                        <SlidersHorizontal className="w-3 h-3" />
                        <span>Filters</span>
                        {isDateFilterActive && (
                            <span className="w-1.5 h-1.5 rounded-full bg-teal-600 animate-pulse" />
                        )}
                        <ChevronDown className={`w-3 h-3 transition-transform duration-200 ${isMobileFiltersOpen ? 'rotate-180' : ''}`} />
                    </button>
                </div>

                {/* Mobile Filter Pop-up Dropdown Modal (Overlay, NOT in-page extension) */}
                {isMobileFiltersOpen && (
                    <>
                        {/* Backdrop */}
                        <div
                            className="fixed inset-0 bg-slate-900/40 backdrop-blur-2xs z-[9998] animate-in fade-in duration-150"
                            onClick={() => setIsMobileFiltersOpen(false)}
                        />

                        {/* Modal Pop-up Card */}
                        <div className="fixed inset-x-3.5 top-20 max-h-[82vh] z-[9999] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                            {/* Modal Header */}
                            <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-100 bg-slate-50/70">
                                <div className="flex items-center gap-1.5">
                                    <SlidersHorizontal className="w-3.5 h-3.5 text-teal-600" />
                                    <span className="text-[11px] font-black text-slate-800 uppercase tracking-wider">Report Options & Filters</span>
                                </div>
                                <button
                                    onClick={() => setIsMobileFiltersOpen(false)}
                                    className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-all"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            {/* Modal Body */}
                            <div className="overflow-y-auto p-3.5 space-y-3 max-h-[calc(82vh-45px)]">
                                {/* Format Switcher */}
                                <div className="w-full">
                                    <ReportFormatToggle
                                        format={templateFormat}
                                        onChange={handleFormatChange}
                                    />
                                </div>

                                {/* SAME ROW for Edit Details, History, Save, and Print! */}
                                <div className="grid grid-cols-4 gap-1.5 w-full">
                                    {patientId ? (
                                        <button
                                            onClick={() => { setIsMobileFiltersOpen(false); openEditDetailsModal(); }}
                                            className="h-8 px-1 bg-white text-emerald-700 font-bold text-[9px] rounded-lg border border-emerald-200 hover:bg-emerald-50 transition-all flex items-center justify-center gap-1 shadow-2xs"
                                            title="Edit Doctor, Guardian Name, Phone"
                                        >
                                            <UserCog className="w-3 h-3 shrink-0 text-emerald-600" />
                                            <span className="truncate">Edit</span>
                                        </button>
                                    ) : (
                                        <div />
                                    )}

                                    <button
                                        onClick={() => { setIsMobileFiltersOpen(false); router.push(`/${params.hospitalId}/frontdesk/transaction-history`); }}
                                        className="h-8 px-1 bg-white text-slate-700 font-bold text-[9px] rounded-lg border border-slate-200 hover:bg-slate-50 transition-all flex items-center justify-center gap-1 shadow-2xs"
                                        title="Transaction History"
                                    >
                                        <Search className="w-3 h-3 shrink-0 text-slate-500" />
                                        <span className="truncate">History</span>
                                    </button>

                                    <button
                                        onClick={() => { handleSaveReport(); setIsMobileFiltersOpen(false); }}
                                        disabled={isSaving}
                                        className="h-8 px-1 bg-emerald-600 text-white hover:bg-emerald-700 font-bold text-[9px] rounded-lg transition-all flex items-center justify-center gap-1 shadow-2xs disabled:opacity-50"
                                    >
                                        {isSaving ? <RefreshCw className="w-3 h-3 animate-spin shrink-0" /> : <Save className="w-3 h-3 shrink-0" />}
                                        <span className="truncate">{isManualReport ? "Update" : "Save"}</span>
                                    </button>

                                    <button
                                        onClick={() => { handlePrint(); setIsMobileFiltersOpen(false); }}
                                        className="h-8 px-1 bg-indigo-600 text-white hover:bg-indigo-700 font-bold text-[9px] rounded-lg shadow-2xs transition-all flex items-center justify-center gap-1"
                                    >
                                        <Printer className="w-3 h-3 shrink-0" />
                                        <span className="truncate">Print</span>
                                    </button>
                                </div>

                                <button
                                    onClick={() => { handleSplitPrint('all', 'category', 'all'); setIsMobileFiltersOpen(false); }}
                                    className="w-full h-8 px-2 bg-teal-600 text-white hover:bg-teal-700 font-bold text-[9.5px] rounded-lg shadow-2xs transition-all flex items-center justify-center gap-1.5"
                                >
                                    <Layers className="w-3 h-3 shrink-0" />
                                    <span>Split Bills (Insurance TPA)</span>
                                </button>

                                {isManualReport && (
                                    <button
                                        onClick={handleDeleteReport}
                                        disabled={isDeleting}
                                        className="w-full h-7 bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 font-bold text-[9.5px] rounded-lg transition-all flex items-center justify-center gap-1"
                                    >
                                        {isDeleting ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                                        <span>Delete Saved Report</span>
                                    </button>
                                )}

                                {/* Encounter Switcher ONLY if BOTH IPD and OPD exist (No redundant OPD Visit display) */}
                                {patientId && availableEncounters.ipd && availableEncounters.opd && (
                                    <div className="space-y-1 pt-1.5 border-t border-slate-100">
                                        <span className="text-[8px] font-extrabold text-slate-400 uppercase tracking-widest block">Switch Stay:</span>
                                        <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg border border-slate-200 shadow-xs w-full">
                                            <button
                                                type="button"
                                                onClick={() => loadEncounterData('IPD', availableEncounters.ipd)}
                                                className={`flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded-md text-[9px] font-black uppercase tracking-wider transition-all ${activeEncounterType === 'IPD' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-600 hover:bg-white'}`}
                                            >
                                                <span className={`w-1.5 h-1.5 rounded-full ${activeEncounterType === 'IPD' ? 'bg-white animate-pulse' : 'bg-rose-500'}`} />
                                                <span>IPD Stay</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => loadEncounterData('OPD')}
                                                className={`flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded-md text-[9px] font-black uppercase tracking-wider transition-all ${activeEncounterType === 'OPD' ? 'bg-orange-600 text-white shadow-xs' : 'text-slate-600 hover:bg-white'}`}
                                            >
                                                <span className={`w-1.5 h-1.5 rounded-full ${activeEncounterType === 'OPD' ? 'bg-white animate-pulse' : 'bg-orange-500'}`} />
                                                <span>OPD Visit</span>
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {/* Date Range Filter & Balances */}
                                {patientId && (
                                    <div className="space-y-1.5 pt-2 border-t border-slate-100">
                                        <div className="flex items-center justify-between text-[9px] font-black text-slate-400 uppercase tracking-widest">
                                            <span>Date Filter</span>
                                            {isDateFilterActive && (
                                                <button
                                                    type="button"
                                                    onClick={handleClearDateRange}
                                                    className="text-rose-600 hover:underline flex items-center gap-0.5 text-[8.5px] font-bold"
                                                >
                                                    <X className="w-2.5 h-2.5" /> Reset
                                                </button>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <div className="flex-1 flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1">
                                                <Calendar className="w-3 h-3 text-indigo-600 shrink-0" />
                                                <span className="text-[8px] font-bold text-slate-400 shrink-0">From</span>
                                                <input
                                                    type="date"
                                                    value={filterStartDate}
                                                    onChange={(e) => handleStartDateChange(e.target.value)}
                                                    className="bg-transparent text-[9px] font-bold text-slate-800 outline-none w-full cursor-pointer"
                                                />
                                            </div>
                                            <div className="flex-1 flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1">
                                                <span className="text-[8px] font-bold text-slate-400 shrink-0">To</span>
                                                <input
                                                    type="date"
                                                    value={filterEndDate}
                                                    onChange={(e) => handleEndDateChange(e.target.value)}
                                                    className="bg-transparent text-[9px] font-bold text-slate-800 outline-none w-full cursor-pointer"
                                                />
                                            </div>
                                        </div>
                                        {dateValidationError && (
                                            <span className="text-[8px] font-extrabold text-rose-600 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded flex items-center gap-1">
                                                ⚠️ {dateValidationError}
                                            </span>
                                        )}
                                        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                                            <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1">
                                                <span className="text-[8px] font-bold uppercase text-emerald-800">{isDateFilterActive ? "Paid (Range):" : "Paid:"}</span>
                                                <span className="text-[10px] font-black text-emerald-700">
                                                    ₹{(isDateFilterActive ? rangeActiveTotPaid : activeTotPaid).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </span>
                                            </div>
                                            <div className="flex items-center justify-between bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                                                <span className="text-[8px] font-bold uppercase text-rose-800">{isDateFilterActive ? "Rem (Range):" : "Remaining:"}</span>
                                                <span className="text-[10px] font-black text-rose-700">
                                                    ₹{(isDateFilterActive ? rangeBalance : balance).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* Visible Sections Config */}
                                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                                    <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">Visible Sections</span>
                                    <div className="flex flex-wrap gap-1">
                                        {[
                                            { key: 'consultations', label: 'Consultations' },
                                            { key: 'investigations', label: 'Investigations' },
                                            { key: 'wards', label: 'Wards' },
                                            { key: 'radiology', label: 'Radiology' },
                                            { key: 'services', label: 'Services' },
                                            { key: 'pharmacy', label: 'Pharmacy' },
                                            { key: 'receipts', label: 'Receipts' },
                                        ].map(opt => {
                                            const isChecked = printConfig[opt.key as keyof typeof printConfig];
                                            return (
                                                <label
                                                    key={opt.key}
                                                    className={`flex items-center gap-1 cursor-pointer px-2 py-1 rounded-md border text-[9px] select-none transition-all ${
                                                        isChecked
                                                            ? 'bg-indigo-50 border-indigo-200 text-indigo-900 font-bold shadow-2xs'
                                                            : 'bg-white border-slate-200 text-slate-400 font-medium'
                                                    }`}
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={isChecked}
                                                        onChange={(e) => setPrintConfig(prev => ({ ...prev, [opt.key]: e.target.checked }))}
                                                        className="w-2.5 h-2.5 rounded text-indigo-600 border-slate-300"
                                                    />
                                                    <span>{opt.label}</span>
                                                </label>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </>
                )}

                {/* Desktop Row 2: Action Buttons (hidden on mobile, shown on sm+) */}
                <div className="hidden sm:flex w-full flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100/80">
                    {/* Left: Patient Management Actions */}
                    <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
                        {patientId && (
                            <button
                                onClick={handleClearPatient}
                                className="h-7 px-2.5 bg-white text-rose-600 font-bold text-[9px] sm:text-xs rounded-lg border border-rose-200 hover:bg-rose-50 transition-all flex items-center gap-1 shrink-0 cursor-pointer shadow-2xs"
                            >
                                <RefreshCw className="w-3 h-3" />
                                <span>Clear</span>
                            </button>
                        )}
                        <div className="relative shrink-0">
                            <button
                                onClick={() => setPatientSearchSource(prev => prev === 'desktop' ? null : 'desktop')}
                                className="h-7 px-2.5 bg-white text-indigo-600 font-bold text-[9px] sm:text-xs rounded-lg border border-indigo-200 hover:bg-indigo-50 transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
                            >
                                <UserCheck className="w-3 h-3" />
                                <span>{patient ? "Change" : "Select"}</span>
                                <span className="hidden sm:inline">Patient</span>
                            </button>
                            {patientSearchSource === 'desktop' && (
                                <PatientSearchDropdown
                                    onSelect={handleSelectPatient}
                                    onCancel={() => setPatientSearchSource(null)}
                                />
                            )}
                        </div>
                        {patientId && (
                            <button
                                onClick={openEditDetailsModal}
                                className="h-7 px-2.5 bg-white text-emerald-600 font-bold text-[9px] sm:text-xs rounded-lg border border-emerald-200 hover:bg-emerald-50 transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
                                title="Edit Doctor, Guardian Name, Phone and Referred By"
                            >
                                <UserCog className="w-3 h-3" />
                                <span>Edit Details</span>
                            </button>
                        )}
                        <button
                            onClick={() => router.push(`/${params.hospitalId}/frontdesk/transaction-history`)}
                            className="h-7 px-2.5 bg-white text-slate-700 font-bold text-[9px] sm:text-xs rounded-lg border border-slate-200 hover:border-indigo-200 hover:bg-indigo-50/50 transition-all flex items-center gap-1 shrink-0 cursor-pointer shadow-2xs"
                        >
                            <Search className="w-3 h-3" />
                            <span>History</span>
                        </button>
                        {isManualReport && (
                            <button
                                onClick={handleDeleteReport}
                                disabled={isDeleting}
                                className="h-7 px-2 bg-white border border-red-200 text-red-600 hover:bg-red-50 font-bold text-[9px] sm:text-xs rounded-lg transition-all flex items-center gap-1 shrink-0 cursor-pointer shadow-2xs"
                            >
                                {isDeleting ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                                <span>Delete</span>
                            </button>
                        )}
                    </div>

                    {/* Right: Output and Save Actions placed at the right side */}
                    <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                        <ReportFormatToggle
                            format={templateFormat}
                            onChange={handleFormatChange}
                        />
                        {autoSaveStatus === 'saving' && (
                            <span className="text-[9px] text-amber-600 font-bold flex items-center gap-1 bg-amber-50 border border-amber-200/80 px-1.5 py-0.5 rounded">
                                <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                                <span className="hidden sm:inline">Saving</span>
                            </span>
                        )}
                        {autoSaveStatus === 'saved' && (
                            <span className="text-[9px] text-emerald-600 font-bold flex items-center gap-1 bg-emerald-50 border border-emerald-200/80 px-1.5 py-0.5 rounded">
                                <Check className="w-2.5 h-2.5 text-emerald-600" />
                                <span className="hidden sm:inline">Saved</span>
                            </span>
                        )}
                        <button
                            onClick={handleSaveReport}
                            disabled={isSaving}
                            className="h-7 px-3 bg-emerald-600 text-white hover:bg-emerald-700 font-bold text-[9px] sm:text-xs rounded-lg transition-all flex items-center gap-1 shrink-0 shadow-2xs shadow-emerald-600/20 cursor-pointer"
                        >
                            {isSaving ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                            <span>{isManualReport ? "Update" : "Save"}</span>
                        </button>
                        <button
                            onClick={handlePrint}
                            className="h-7 px-3.5 bg-indigo-600 text-white hover:bg-indigo-700 font-bold text-[9px] sm:text-xs rounded-lg shadow-2xs shadow-indigo-600/20 transition-all flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                            <Printer className="w-3 h-3" />
                            <span>Print</span>
                        </button>
                        <button
                            onClick={() => handleSplitPrint('all', 'category', 'all')}
                            className="h-7 px-3 bg-teal-600 text-white hover:bg-teal-700 font-bold text-[9px] sm:text-xs rounded-lg shadow-2xs shadow-teal-600/20 transition-all flex items-center gap-1 shrink-0 cursor-pointer"
                            title="Split Final Bill by Department or Payment Mode (Cash / UPI / Card)"
                        >
                            <Layers className="w-3 h-3" />
                            <span>Split Bills</span>
                        </button>
                    </div>
                </div>

                {/* Row 3: Encounter Switcher + Date Range Filter + Live Paid/Remaining (hidden on mobile, shown on sm+) */}
                {patientId && (
                    <div className="hidden sm:flex w-full pt-1.5 border-t border-slate-100 flex-wrap items-center justify-between gap-2">
                        {/* Left: Encounter Switcher */}
                        <div className="flex flex-wrap items-center gap-1 sm:gap-2">
                            <span className="text-[8px] sm:text-[9px] font-extrabold text-slate-400 uppercase tracking-widest">Encounter:</span>
                            {availableEncounters.ipd && availableEncounters.opd ? (
                                <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg border border-slate-200/80 shadow-2xs">
                                    <button
                                        type="button"
                                        onClick={() => loadEncounterData('IPD', availableEncounters.ipd)}
                                        className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[8px] sm:text-[9px] font-black uppercase tracking-wider transition-all cursor-pointer ${activeEncounterType === 'IPD'
                                                ? 'bg-rose-600 text-white shadow-2xs'
                                                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                                            }`}
                                    >
                                        <span className={`w-1 h-1 rounded-full ${activeEncounterType === 'IPD' ? 'bg-white animate-pulse' : 'bg-rose-500'}`} />
                                        <span>IPD Stay <span className="hidden sm:inline">({availableEncounters.ipd.admissionId || 'Admission'})</span></span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => loadEncounterData('OPD')}
                                        className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[8px] sm:text-[9px] font-black uppercase tracking-wider transition-all cursor-pointer ${activeEncounterType === 'OPD'
                                                ? 'bg-orange-600 text-white shadow-2xs'
                                                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                                            }`}
                                    >
                                        <span className={`w-1 h-1 rounded-full ${activeEncounterType === 'OPD' ? 'bg-white animate-pulse' : 'bg-orange-500'}`} />
                                        <span>OPD Visit ({new Date(availableEncounters.opd.date || availableEncounters.opd.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })})</span>
                                    </button>
                                </div>
                            ) : availableEncounters.ipd ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[8px] sm:text-[9px] font-black uppercase tracking-wider bg-rose-50 text-rose-800 border border-rose-200">
                                    <span className="w-1 h-1 rounded-full bg-rose-500" />
                                    <span>IPD Stay ({availableEncounters.ipd.admissionId || 'Admission'})</span>
                                </span>
                            ) : availableEncounters.opd ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[8px] sm:text-[9px] font-black uppercase tracking-wider bg-orange-50 text-orange-800 border border-orange-200">
                                    <span className="w-1 h-1 rounded-full bg-orange-500" />
                                    <span>OPD Visit ({new Date(availableEncounters.opd.date || availableEncounters.opd.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })})</span>
                                </span>
                            ) : null}
                        </div>

                        {/* Right: Date Range Filter + Paid / Remaining Mini Badges */}
                        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 ml-auto">
                            <div className="flex items-center gap-1 bg-slate-50 border border-slate-200/80 rounded-md px-1.5 py-0.5 shadow-2xs">
                                <Calendar className="w-3 h-3 text-indigo-600" />
                                <span className="text-[8px] font-bold text-slate-400">From</span>
                                <input
                                    type="date"
                                    value={filterStartDate}
                                    onChange={(e) => handleStartDateChange(e.target.value)}
                                    className="bg-transparent text-[10px] font-bold text-slate-800 outline-none cursor-pointer"
                                />
                            </div>

                            <div className="flex items-center gap-1 bg-slate-50 border border-slate-200/80 rounded-md px-1.5 py-0.5 shadow-2xs">
                                <span className="text-[8px] font-bold text-slate-400">To</span>
                                <input
                                    type="date"
                                    value={filterEndDate}
                                    onChange={(e) => handleEndDateChange(e.target.value)}
                                    className="bg-transparent text-[10px] font-bold text-slate-800 outline-none cursor-pointer"
                                />
                            </div>

                            {isDateFilterActive && (
                                <button
                                    type="button"
                                    onClick={handleClearDateRange}
                                    className="h-6 px-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 text-[8px] font-extrabold rounded flex items-center gap-0.5 transition-all cursor-pointer"
                                    title="Clear date filter"
                                >
                                    <X className="w-2.5 h-2.5" />
                                    <span>Clear</span>
                                </button>
                            )}

                            {dateValidationError && (
                                <span className="text-[9px] font-extrabold text-rose-600 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded flex items-center gap-1">
                                    ⚠️ {dateValidationError}
                                </span>
                            )}

                            <div className="flex items-center gap-1 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-0.5 shadow-2xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                <span className="text-[8px] font-bold uppercase text-emerald-800">{isDateFilterActive ? "Paid (Range):" : "Paid:"}</span>
                                <span className="text-[10px] sm:text-xs font-black text-emerald-700">
                                    ₹{(isDateFilterActive ? rangeActiveTotPaid : activeTotPaid).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>

                            <div className="flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-2 py-0.5 shadow-2xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                                <span className="text-[8px] font-bold uppercase text-rose-800">{isDateFilterActive ? "Rem (Range):" : "Remaining:"}</span>
                                <span className="text-[10px] sm:text-xs font-black text-rose-700">
                                    ₹{(isDateFilterActive ? rangeBalance : balance).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* Compact Notice Strip (hidden on mobile, shown on sm+) */}
            {patient && !isLoadingActive && (
                <div className="hidden sm:flex bg-emerald-50/80 border border-emerald-200/90 rounded-lg px-2.5 py-1 shadow-2xs items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 text-emerald-900 font-semibold truncate text-[10px] sm:text-[11px]">
                        <Save className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span><strong>Save Report:</strong> Remember to click <strong className="underline decoration-emerald-500 font-bold">Save</strong> to permanently record finalized charges under <strong>History</strong>.</span>
                    </div>
                    <span className="shrink-0 px-1.5 py-0.5 bg-emerald-200/70 text-emerald-900 text-[8px] font-black rounded uppercase">
                        Archive
                    </span>
                </div>
            )}

            {!hasActiveAdmission && patientId && !isLoadingActive && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 sm:p-6 text-center animate-in fade-in mt-4 sm:mt-6">
                    <div className="w-9 h-9 sm:w-12 sm:h-12 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-2 sm:mb-3">
                        <UserCheck className="w-4 h-4 sm:w-6 sm:h-6 text-amber-600" />
                    </div>
                    <h3 className="text-sm sm:text-lg font-black text-amber-800 mb-0.5">No Admission Found</h3>
                    <p className="text-xs sm:text-sm font-bold text-amber-600">
                        No IPD admission found, but you can add OPD charges below.
                    </p>
                </div>
            )}

            {isLoadingActive && (
                <div className="py-12 sm:py-20 flex flex-col items-center justify-center mt-4 sm:mt-6">
                    <RefreshCw className="w-6 h-6 sm:w-8 sm:h-8 text-indigo-400 animate-spin mb-2 sm:mb-3" />
                    <p className="text-[10px] sm:text-xs font-bold text-slate-500 uppercase tracking-widest">Fetching active charges...</p>
                </div>
            )}

            {(hasActiveAdmission || !patientId) && !isLoadingActive && (
                templateFormat === 'discharge' ? (
                    <DischargeSummaryView
                        data={dischargeData}
                        onChange={(updated) => {
                            setDischargeData(updated);
                            if (patientId) {
                                try {
                                    localStorage.setItem(`discharge_data_${patientId}`, JSON.stringify(updated));
                                } catch (e) {}
                            }
                        }}
                        patient={patient}
                        admission={admission || availableEncounters.ipd}
                        reportData={{ doctors, admissions, meds, services, diags, allDetailedItems }}
                    />
                ) : (
                    <div className="space-y-3 sm:space-y-4">
                    {/* Print Configuration Panel (hidden on mobile, available in mobile filters dropdown) */}
                    <div className="hidden sm:flex bg-white p-2 sm:p-3 rounded-xl border border-slate-200/60 shadow-2xs flex-wrap gap-1.5 sm:gap-3 items-center">
                        <div className="text-[8px] sm:text-[9px] font-black text-slate-400 uppercase tracking-widest">Config:</div>
                        {[
                            { key: 'consultations', label: 'Consultations' },
                            { key: 'investigations', label: 'Investigations' },
                            { key: 'wards', label: 'Wards' },
                            { key: 'radiology', label: 'Radiology' },
                            { key: 'services', label: 'Services' },
                            { key: 'pharmacy', label: 'Pharmacy' },
                            { key: 'receipts', label: 'Receipts' },
                        ].map(opt => {
                            const isChecked = printConfig[opt.key as keyof typeof printConfig];
                            return (
                                <label
                                    key={opt.key}
                                    className={`flex items-center gap-1 sm:gap-1.5 cursor-pointer px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg border transition-all select-none ${isChecked
                                            ? 'bg-indigo-50/80 border-indigo-200 text-indigo-900 shadow-2xs font-bold'
                                            : 'bg-slate-50 border-slate-200/60 text-slate-400 hover:text-slate-600 hover:bg-slate-100/60 font-medium'
                                        }`}
                                >
                                    <input
                                        type="checkbox"
                                        checked={isChecked}
                                        onChange={(e) => setPrintConfig(prev => ({ ...prev, [opt.key]: e.target.checked }))}
                                        className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded text-indigo-600 border-slate-300 focus:ring-indigo-500/20"
                                    />
                                    <span className="text-[9px] sm:text-[10px]">{opt.label}</span>
                                </label>
                            );
                        })}
                    </div>

                    <div className="grid grid-cols-1 gap-4">
                        {printConfig.consultations && (
                            <Card icon={<Stethoscope className="w-4 h-4" />} title="Doctor Consultation Charges" color="indigo" total={isDateFilterActive ? rangeTotDoc : totDoc} onAdd={() => setDoctors(p => [...p, { id: uid(), code: `DOC${p.length + 1}`, date: new Date().toISOString(), doctorName: '', specialization: '', rate: 0, visits: 1 }])}>
                                <table className="w-full min-w-[700px] text-left">
                                    <thead><tr>{['Doctor Name', 'Date / Time', 'Specialization', 'Rate (₹)', 'Visits', 'Amount', ''].map(h => <th key={h} className={thClass}>{h}</th>)}</tr></thead>
                                    <tbody>
                                        {(isDateFilterActive ? rangeDoctors : doctors).map((d, i) => (
                                            <tr key={i}>
                                                <td className="p-1 min-w-[160px]"><input value={d.doctorName || ''} onChange={(e) => updD(i, 'doctorName', e.target.value)} className={tableInputClass} placeholder="Doctor Name" /></td>
                                                <td className="p-1 whitespace-nowrap min-w-[170px]"><EditableDateTimeCell value={d.date} fallback={admission?.admissionDate} onChange={(newDate) => updD(i, 'date', newDate)} /></td>
                                                <td className="p-1 min-w-[130px]"><input value={d.specialization || ''} onChange={(e) => updD(i, 'specialization', e.target.value)} className={tableInputClass} placeholder="Specialization" /></td>
                                                <td className="p-1 min-w-[85px]"><input type="number" min={0} value={d.rate === 0 ? '' : d.rate} onChange={(e) => updD(i, 'rate', e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)))} onWheel={(e) => e.currentTarget.blur()} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }} onFocus={(e) => e.target.select()} className={tableNumberInputClass} placeholder="0" /></td>
                                                <td className="p-1 min-w-[65px]"><input type="number" min={0} value={d.visits === 0 ? '' : d.visits} onChange={(e) => updD(i, 'visits', e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)))} onWheel={(e) => e.currentTarget.blur()} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }} onFocus={(e) => e.target.select()} className={tableNumberInputClass} placeholder="1" /></td>
                                                <td className="p-1 px-3 text-xs font-black text-slate-700 whitespace-nowrap min-w-[85px] text-right">{fmt(d.amount != null ? d.amount : d.rate * d.visits)}</td>
                                                <td className="p-1 text-right w-8"><DelBtn onClick={() => setDoctors(p => p.filter((x, j) => (d.id ? x.id !== d.id : j !== i)))} /></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </Card>
                        )}

                        {patientType !== 'OPD' && printConfig.wards && (
                            <Card icon={<Bed className="w-4 h-4" />} title="Admission & ICU Stay" color="indigo" total={isDateFilterActive ? rangeTotAdm : totAdm} onAdd={() => setAdmis(p => [...p, { id: uid(), code: `BED${p.length + 1}`, date: new Date().toISOString(), chargeType: 'Stay', description: '', rate: 0, days: 1 }])}>
                                <table className="w-full min-w-[700px] text-left">
                                    <thead><tr>{['Charge Type', 'Date / Time', 'Description', 'Rate (₹)', 'Days', 'Amount', ''].map(h => <th key={h} className={thClass}>{h}</th>)}</tr></thead>
                                    <tbody>
                                        {(isDateFilterActive ? rangeAdmissions : admissions).map((a, i) => (
                                            <tr key={i}>
                                                <td className="p-1 min-w-[110px]">
                                                    <select value={a.chargeType || 'Admission'} onChange={(e) => updA(i, 'chargeType', e.target.value)} className={tableSelectClass}>
                                                        {['Admission', 'ICU', 'Ward', 'Emergency', 'OT'].map(c => <option key={c} value={c}>{c}</option>)}
                                                    </select>
                                                </td>
                                                <td className="p-1 whitespace-nowrap min-w-[170px]"><EditableDateTimeCell value={a.date} fallback={admission?.admissionDate} onChange={(newDate) => updA(i, 'date', newDate)} /></td>
                                                <td className="p-1 min-w-[160px]"><input value={a.description || ''} onChange={(e) => updA(i, 'description', e.target.value)} className={tableInputClass} placeholder="Description" /></td>
                                                <td className="p-1 min-w-[85px]"><input type="number" min={0} value={a.rate === 0 ? '' : a.rate} onChange={(e) => updA(i, 'rate', e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)))} onWheel={(e) => e.currentTarget.blur()} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }} onFocus={(e) => e.target.select()} className={tableNumberInputClass} placeholder="0" /></td>
                                                <td className="p-1 min-w-[75px]">
                                                    <input 
                                                        type="text" 
                                                        value={a.days === 0 ? '' : (a.days ?? '')} 
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            const numVal = parseFloat(val);
                                                            updA(i, 'days', (!isNaN(numVal) && String(numVal) === val.trim()) ? numVal : val);
                                                        }} 
                                                        className={tableNumberInputClass} 
                                                        placeholder="1" 
                                                    />
                                                </td>
                                                <td className="p-1 px-3 text-xs font-black text-slate-700 whitespace-nowrap min-w-[85px] text-right">{fmt(a.amount != null ? a.amount : (a.rate * (typeof a.days === 'number' ? a.days : 1)))}</td>
                                                <td className="p-1 text-right w-8"><DelBtn onClick={() => setAdmis(p => p.filter((x, j) => (a.id ? x.id !== a.id : j !== i)))} /></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </Card>
                        )}

                        {printConfig.pharmacy && (
                            <Card 
                                icon={<Pill className="w-4 h-4" />} 
                                title="Pharmacy" 
                                color="indigo" 
                                total={isDateFilterActive ? rangeTotMed : totMed} 
                                onAdd={() => setMeds(p => [...p, { id: uid(), code: `MED${p.length + 1}`, date: new Date().toISOString(), medicineName: '', rate: 0, quantity: 1 }])}
                                extraAction={
                                    totalDetailedMedsCount > 0 ? (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setModalFilterInvoice(null);
                                                setShowMedicineDetailsModal(true);
                                            }}
                                            className="flex items-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[8px] sm:text-[9px] font-black uppercase tracking-wider rounded-lg transition-all cursor-pointer"
                                            title="View itemized medicines list"
                                        >
                                            <Eye className="w-3.5 h-3.5" />
                                            <span>View Medicine Details ({totalDetailedMedsCount})</span>
                                        </button>
                                    ) : undefined
                                }
                            >
                                <table className="w-full min-w-[720px] text-left">
                                    <thead><tr>{['Medicine Name', 'Date / Time', 'Rate (₹)', 'Quantity', 'Amount', ''].map(h => <th key={h} className={thClass}>{h}</th>)}</tr></thead>
                                    <tbody>
                                        {(isDateFilterActive ? rangeMeds : meds).map((m, i) => (
                                            <tr key={i}>
                                                <td className="p-1 min-w-[240px] sm:min-w-[280px]">
                                                    <div className="flex flex-col gap-1">
                                                        <div className="flex items-center gap-1.5">
                                                            <input value={m.medicineName || ''} onChange={(e) => updM(i, 'medicineName', e.target.value)} className={`${tableInputClass} flex-1 min-w-[120px]`} placeholder="Medicine Name" />
                                                            {m.detailedItems && m.detailedItems.length > 0 && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setModalFilterInvoice(m.invoiceNumber || (m.medicineName.match(/\(([^)]+)\)/)?.[1]) || null);
                                                                        setShowMedicineDetailsModal(true);
                                                                    }}
                                                                    className="shrink-0 flex items-center gap-1 px-2 py-1 text-[9px] font-extrabold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-md shadow-2xs transition-all cursor-pointer whitespace-nowrap"
                                                                    title="View individual medicines in this bill"
                                                                >
                                                                    <Eye className="w-3 h-3" />
                                                                    <span>{m.detailedItems.length} SKUs</span>
                                                                </button>
                                                            )}
                                                        </div>
                                                        {m.prescriptionSource && (
                                                            <div className="flex items-center">
                                                                {m.prescriptionSource === 'DOCTOR_DIGITAL' ? (
                                                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                                                                        🩺 Doctor Prescription
                                                                    </span>
                                                                ) : (
                                                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-bold bg-amber-50 text-amber-700 border border-amber-200/60">
                                                                        📝 Direct Pharmacy (Paper Slip)
                                                                    </span>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="p-1 whitespace-nowrap min-w-[170px]"><EditableDateTimeCell value={m.date} fallback={admission?.admissionDate} onChange={(newDate) => updM(i, 'date', newDate)} /></td>
                                                <td className="p-1 min-w-[85px]"><input type="number" step="any" min={0} value={m.rate === 0 ? '' : Math.round(Number(m.rate) * 100) / 100} onChange={(e) => updM(i, 'rate', e.target.value === '' ? 0 : Math.round(Math.max(0, Number(e.target.value)) * 100) / 100)} onWheel={(e) => e.currentTarget.blur()} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E' || e.key === '+') e.preventDefault(); }} onFocus={(e) => e.target.select()} className={tableNumberInputClass} placeholder="0" /></td>
                                                <td className="p-1 min-w-[70px]"><input type="number" step="any" min={0} value={m.quantity === 0 ? '' : m.quantity} onChange={(e) => updM(i, 'quantity', e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)))} onWheel={(e) => e.currentTarget.blur()} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E' || e.key === '+') e.preventDefault(); }} onFocus={(e) => e.target.select()} className={tableNumberInputClass} placeholder="1" /></td>
                                                <td className="p-1 px-3 text-xs font-black text-slate-700 whitespace-nowrap min-w-[90px] text-right">{fmt(m.amount != null ? Math.round(Number(m.amount) * 100) / 100 : Math.round(Number(m.rate) * Number(m.quantity) * 100) / 100)}</td>
                                                <td className="p-1 text-right w-8"><DelBtn onClick={() => setMeds(p => p.filter((x, j) => (m.id ? x.id !== m.id : j !== i)))} /></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </Card>
                        )}

                        {printConfig.services && (
                            <Card 
                                icon={<Wrench className="w-4 h-4" />} 
                                title="Services" 
                                color="indigo" 
                                total={isDateFilterActive ? rangeTotSvc : totSvc} 
                                onAdd={() => setServices(p => [...p, { id: uid(), code: `SVC${p.length + 1}`, date: new Date().toISOString(), serviceName: '', rate: 0, quantity: 1 }])}
                                extraAction={
                                    mergeableServicesGroups.length > 0 ? (
                                        <button
                                            type="button"
                                            onClick={handleMergeSimilarServices}
                                            disabled={isMergingServices}
                                            className="flex items-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 bg-amber-500 hover:bg-amber-600 text-white text-[8px] sm:text-[9px] font-black uppercase tracking-widest rounded-lg shadow-sm transition-all disabled:opacity-50"
                                            title="Consolidate duplicate charges sharing the same service name into single rows"
                                        >
                                            <ArrowRightLeft size={11} />
                                            <span>{isMergingServices ? 'Merging...' : `Merge Similar (${mergeableServicesGroups.length})`}</span>
                                        </button>
                                    ) : null
                                }
                            >
                                <table className="w-full min-w-[720px] text-left">
                                    <thead><tr>{['Service Name', 'Date / Time', 'Rate (₹)', 'Quantity', 'Amount', ''].map(h => <th key={h} className={thClass}>{h}</th>)}</tr></thead>
                                    <tbody>
                                        {(isDateFilterActive ? rangeServices : services).map((s, i) => (
                                            <tr key={i}>
                                                <td className="p-1 min-w-[200px]">
                                                    <div className="flex items-center gap-1.5">
                                                        <input value={s.serviceName || ''} onChange={(e) => updS(i, 'serviceName', e.target.value)} className={tableInputClass} placeholder="Service Name" />
                                                        {s.isMerged && (
                                                            <span className="px-1.5 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded text-[8px] font-black uppercase shrink-0">
                                                                Merged
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="p-1 whitespace-nowrap min-w-[170px]"><EditableDateTimeCell value={s.date} fallback={admission?.admissionDate} onChange={(newDate) => updS(i, 'date', newDate)} /></td>
                                                <td className="p-1 min-w-[85px]"><input type="number" min={0} value={s.rate === 0 ? '' : s.rate} onChange={(e) => updS(i, 'rate', e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)))} onWheel={(e) => e.currentTarget.blur()} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }} onFocus={(e) => e.target.select()} className={tableNumberInputClass} placeholder="0" /></td>
                                                <td className="p-1 min-w-[80px]"><input type="number" min={0} value={s.quantity === 0 ? '' : s.quantity} onChange={(e) => updS(i, 'quantity', e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)))} onWheel={(e) => e.currentTarget.blur()} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }} onFocus={(e) => e.target.select()} className={tableNumberInputClass} placeholder="1" /></td>
                                                <td className="p-1 px-3 text-xs font-black text-slate-700 whitespace-nowrap min-w-[85px] text-right">{fmt(s.amount != null ? s.amount : Number(s.rate) * Number(s.quantity))}</td>
                                                <td className="p-1 text-right whitespace-nowrap w-8">
                                                    <div className="flex items-center justify-end gap-1">
                                                        {s.isMerged && s.rawChargeId && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleUnmergeReportService(s)}
                                                                disabled={unmergingSvcId === s.id}
                                                                className="px-2 py-1 text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-all print:hidden flex items-center gap-1 text-[8px] font-black uppercase tracking-wider disabled:opacity-50"
                                                                title="Unmerge this charge back into original separate charges"
                                                            >
                                                                <ArrowRightLeft size={10} />
                                                                <span>{unmergingSvcId === s.id ? '...' : 'Unmerge'}</span>
                                                            </button>
                                                        )}
                                                        <DelBtn onClick={() => setServices(p => p.filter((x, j) => (s.id ? x.id !== s.id : j !== i)))} />
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </Card>
                        )}

                        {(printConfig.investigations || printConfig.radiology) && (
                            <Card icon={<FlaskConical className="w-4 h-4" />} title={`Diagnostics ${!printConfig.investigations ? '(Radiology Only)' : !printConfig.radiology ? '(Investigations Only)' : ''}`} color="indigo" total={isDateFilterActive ? rangeTotDiag : totDiagActive} onAdd={() => setDiags(p => [...p, { id: uid(), code: printConfig.investigations ? `LAB${p.length + 1}` : `RAD${p.length + 1}`, date: new Date().toISOString(), testName: '', rate: 0, quantity: 1, category: printConfig.investigations ? 'investigation' : 'radiology' }])}>
                                <table className="w-full min-w-[720px] text-left">
                                    <thead><tr>{['Test / Scan Name', 'Date / Time', 'Type', 'Rate (₹)', 'Quantity', 'Amount', ''].map(h => <th key={h} className={thClass}>{h}</th>)}</tr></thead>
                                    <tbody>
                                        {(isDateFilterActive ? rangeDiags : visibleDiags).map((d, i) => {
                                            const realIndex = diags.findIndex(item => item.id === d.id);
                                            const idx = realIndex >= 0 ? realIndex : i;
                                            return (
                                                <tr key={d.id || i}>
                                                    <td className="p-1 min-w-[180px]"><input value={d.testName || ''} onChange={(e) => updDiag(idx, 'testName', e.target.value)} className={tableInputClass} placeholder="Test Name" /></td>
                                                    <td className="p-1 whitespace-nowrap min-w-[170px]"><EditableDateTimeCell value={d.date} fallback={admission?.admissionDate} onChange={(newDate) => updDiag(idx, 'date', newDate)} /></td>
                                                    <td className="p-1 min-w-[110px]">
                                                        <span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase ${d.category === 'radiology' ? 'bg-purple-50 text-purple-600 border border-purple-100' : 'bg-blue-50 text-blue-600 border border-blue-100'}`}>
                                                            {d.category === 'radiology' ? 'Radiology' : 'Investigation'}
                                                        </span>
                                                    </td>
                                                    <td className="p-1 min-w-[85px]"><input type="number" min={0} value={d.rate === 0 ? '' : d.rate} onChange={(e) => updDiag(idx, 'rate', e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)))} onWheel={(e) => e.currentTarget.blur()} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }} onFocus={(e) => e.target.select()} className={tableNumberInputClass} placeholder="0" /></td>
                                                    <td className="p-1 min-w-[65px]"><input type="number" min={0} value={d.quantity === 0 ? '' : d.quantity} onChange={(e) => updDiag(idx, 'quantity', e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)))} onWheel={(e) => e.currentTarget.blur()} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }} onFocus={(e) => e.target.select()} className={tableNumberInputClass} placeholder="1" /></td>
                                                    <td className="p-1 px-3 text-xs font-black text-slate-700 whitespace-nowrap min-w-[85px] text-right">{fmt(d.amount != null ? d.amount : d.rate * d.quantity)}</td>
                                                    <td className="p-1 text-right w-8"><DelBtn onClick={() => setDiags(p => p.filter(item => item.id !== d.id))} /></td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </Card>
                        )}

                        {printConfig.receipts && (
                            <Card icon={<CreditCard className="w-4 h-4" />} title="Payments" color="emerald" total={isDateFilterActive ? rangeActiveTotPaid : totPaid} onAdd={() => setPay(p => [...p, { id: uid(), receiptNo: genReceipt(), date: new Date().toISOString(), amount: 0, mode: 'Cash', status: 'Paid' }])}>
                                <table className="w-full min-w-[680px] text-left">
                                    <thead><tr>{['Receipt No.', 'Date / Time', 'Payment Mode', 'Status', 'Amount', ''].map(h => <th key={h} className={thClass}>{h}</th>)}</tr></thead>
                                    <tbody>
                                        {(isDateFilterActive ? uiRangePayments : payments).map((p, i) => (
                                            <tr key={i}>
                                                <td className="p-1 min-w-[120px]"><span className="px-2 py-1.5 bg-indigo-50 text-indigo-700 rounded-lg text-xs font-black font-mono tracking-tight border border-indigo-100 flex items-center justify-center">{p.receiptNo}</span></td>
                                                <td className="p-1 whitespace-nowrap min-w-[170px]"><EditableDateTimeCell value={p.date} fallback={admission?.admissionDate} onChange={(newDate) => updP(i, 'date', newDate)} /></td>
                                                <td className="p-1 min-w-[100px]">
                                                    <select value={p.mode} onChange={(e) => updP(i, 'mode', e.target.value)} className={tableSelectClass}>
                                                        {['Cash', 'Card', 'UPI', 'Bank', 'Mixed'].map(m => <option key={m}>{m}</option>)}
                                                    </select>
                                                </td>
                                                <td className="p-1 min-w-[90px]">
                                                    <select value={p.status} onChange={(e) => updP(i, 'status', e.target.value)} className={tableSelectClass}>
                                                        {['Paid', 'Pending', 'Failed'].map(s => <option key={s}>{s}</option>)}
                                                    </select>
                                                </td>
                                                <td className="p-1 min-w-[95px] align-top">
                                                    <input type="number" min={0} value={p.amount === 0 ? '' : p.amount} onChange={(e) => updP(i, 'amount', e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)))} onWheel={(e) => e.currentTarget.blur()} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }} onFocus={(e) => e.target.select()} className={tableNumberInputClass} placeholder="0" />
                                                    {p.mode === 'Mixed' && (
                                                        <div className="grid grid-cols-2 gap-1 mt-1 p-1 bg-slate-50 border border-slate-100 rounded-md">
                                                            <div><label className="text-[8px] text-slate-400 font-bold ml-0.5">CASH</label><input type="number" value={p.paymentDetails?.cash || ''} onChange={(e) => { const nd = { ...(p.paymentDetails || { cash: 0, upi: 0, card: 0, bankTransfer: 0 }), cash: e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)) }; setPay(prev => prev.map((x, j) => j === i ? { ...x, paymentDetails: nd, amount: (nd.cash || 0) + (nd.upi || 0) + (nd.card || 0) + (nd.bankTransfer || 0) } : x)); }} onWheel={(e) => e.currentTarget.blur()} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }} className="w-full text-[10px] font-bold bg-white border border-slate-200 rounded px-1.5 py-1 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" placeholder="0" /></div>
                                                            <div><label className="text-[8px] text-slate-400 font-bold ml-0.5">UPI</label><input type="number" value={p.paymentDetails?.upi || ''} onChange={(e) => { const nd = { ...(p.paymentDetails || { cash: 0, upi: 0, card: 0, bankTransfer: 0 }), upi: e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)) }; setPay(prev => prev.map((x, j) => j === i ? { ...x, paymentDetails: nd, amount: (nd.cash || 0) + (nd.upi || 0) + (nd.card || 0) + (nd.bankTransfer || 0) } : x)); }} onWheel={(e) => e.currentTarget.blur()} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }} className="w-full text-[10px] font-bold bg-white border border-slate-200 rounded px-1.5 py-1 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" placeholder="0" /></div>
                                                            <div><label className="text-[8px] text-slate-400 font-bold ml-0.5">CARD</label><input type="number" value={p.paymentDetails?.card || ''} onChange={(e) => { const nd = { ...(p.paymentDetails || { cash: 0, upi: 0, card: 0, bankTransfer: 0 }), card: e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)) }; setPay(prev => prev.map((x, j) => j === i ? { ...x, paymentDetails: nd, amount: (nd.cash || 0) + (nd.upi || 0) + (nd.card || 0) + (nd.bankTransfer || 0) } : x)); }} onWheel={(e) => e.currentTarget.blur()} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }} className="w-full text-[10px] font-bold bg-white border border-slate-200 rounded px-1.5 py-1 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" placeholder="0" /></div>
                                                            <div><label className="text-[8px] text-slate-400 font-bold ml-0.5">BANK</label><input type="number" value={p.paymentDetails?.bankTransfer || ''} onChange={(e) => { const nd = { ...(p.paymentDetails || { cash: 0, upi: 0, card: 0, bankTransfer: 0 }), bankTransfer: e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)) }; setPay(prev => prev.map((x, j) => j === i ? { ...x, paymentDetails: nd, amount: (nd.cash || 0) + (nd.upi || 0) + (nd.card || 0) + (nd.bankTransfer || 0) } : x)); }} onWheel={(e) => e.currentTarget.blur()} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }} className="w-full text-[10px] font-bold bg-white border border-slate-200 rounded px-1.5 py-1 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" placeholder="0" /></div>
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="p-1 text-right w-8 align-top"><DelBtn onClick={() => setPay(prev => prev.filter((x, j) => (p.id ? x.id !== p.id : j !== i)))} /></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </Card>
                        )}

                        {!printConfig.consultations && !(patientType !== 'OPD' && printConfig.wards) && !printConfig.pharmacy && !printConfig.services && !(printConfig.investigations || printConfig.radiology) && !printConfig.receipts && (
                            <div className="bg-white rounded-2xl p-8 border border-dashed border-slate-200 text-center">
                                <p className="text-sm font-bold text-slate-500">All charge categories are currently turned off in Config.</p>
                                <p className="text-xs text-slate-400 mt-1">Check one or more categories above to display charges and compute statement totals.</p>
                            </div>
                        )}

                        <div className="bg-white rounded-2xl p-3.5 sm:p-6 border border-slate-200/60 shadow-sm relative overflow-hidden">
                            <div className="absolute top-0 right-0 w-64 h-64 bg-slate-50 rounded-full -mr-32 -mt-32 transition-transform hover:scale-110 duration-700 opacity-50"></div>
                            <div className="relative space-y-3 sm:space-y-4">
                                <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-7 gap-1.5 sm:gap-3">
                                    {[
                                        ['Doctors', isDateFilterActive ? rangeTotDoc : totDoc, 'indigo', printConfig.consultations],
                                        ['Admissions', isDateFilterActive ? rangeTotAdm : totAdm, 'emerald', patientType !== 'OPD' && printConfig.wards],
                                        ['Pharmacy', isDateFilterActive ? rangeTotMed : totMed, 'rose', printConfig.pharmacy],
                                        ['Services', isDateFilterActive ? rangeTotSvc : totSvc, 'slate', printConfig.services],
                                        ['Lab & Radio', isDateFilterActive ? rangeTotDiag : totDiagActive, 'indigo', printConfig.investigations || printConfig.radiology],
                                        ['Discount', isDateFilterActive ? 0 : discount, 'rose', true],
                                        ['Total Paid', isDateFilterActive ? rangeActiveTotPaid : totPaid, 'emerald', printConfig.receipts]
                                    ].map(([l, v, c, isIncluded]) => (
                                        <div key={l as string} className={`p-2 sm:p-3 rounded-xl border transition-all ${isIncluded ? 'bg-slate-50 border-slate-100 group hover:bg-white hover:border-indigo-100' : 'bg-slate-100/40 border-dashed border-slate-200/80 opacity-50'}`}>
                                            <div className="flex items-center justify-between mb-1">
                                                <p className="text-[8px] sm:text-[9px] text-slate-400 font-black uppercase tracking-widest leading-none">{l as string}</p>
                                                {!isIncluded && <span className="text-[7px] font-bold text-slate-400 uppercase bg-slate-200/60 px-1 py-0.5 rounded leading-none">Off</span>}
                                            </div>
                                            <p className={`text-xs sm:text-sm font-black transition-colors ${isIncluded ? 'text-slate-700' : 'line-through text-slate-400'}`}>{fmt(v as number)}</p>
                                        </div>
                                    ))}
                                </div>
                                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4 pt-3 sm:pt-6 border-t border-slate-100">
                                    <div className="flex flex-wrap items-center gap-4 sm:gap-6">
                                        <div>
                                            <p className="text-[9px] sm:text-[10px] text-slate-400 font-black mb-1 uppercase tracking-widest leading-none">Discount / Adjustment (₹)</p>
                                            <input
                                                type="number"
                                                min={0}
                                                value={discount === 0 ? '' : discount}
                                                onChange={(e) => setDiscount(e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)))}
                                                onWheel={(e) => e.currentTarget.blur()}
                                                onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }}
                                                onFocus={(e) => e.target.select()}
                                                className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-bold text-slate-700 focus:ring-2 focus:ring-indigo-500/20 w-28 sm:w-32 animate-in fade-in"
                                                placeholder="0"
                                            />
                                        </div>
                                        <DiscountMetaFields
                                            discountAmount={discount}
                                            discountName={discountName}
                                            onDiscountNameChange={setDiscountName}
                                            discountReason={discountReason}
                                            onDiscountReasonChange={setDiscountReason}
                                            alwaysVisible={true}
                                        />
                                        <div>
                                            <p className="text-[9px] sm:text-[10px] text-slate-400 font-black mb-1 uppercase tracking-widest leading-none">Final Balance Amount</p>
                                            <p className={`text-2xl sm:text-4xl font-black tracking-tighter ${(isDateFilterActive ? rangeBalance : balance) > 0 ? 'text-rose-600' : 'text-slate-900'}`}>{fmt(isDateFilterActive ? rangeBalance : balance)}</p>
                                        </div>
                                    </div>
                                    <div className="flex flex-col sm:items-end text-left sm:text-right">
                                        <p className="text-[8px] sm:text-[9px] text-slate-400 font-bold uppercase tracking-widest">Statement Reconciliation Summary</p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                    </div>
                )
            )}
            
            {/* Unified Edit Encounter & Patient Details Modal */}
            {showEditDetailsModal && (
                <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
                    <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
                        <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                            <h3 className="font-bold text-slate-800 flex items-center gap-2">
                                <UserCog className="w-4 h-4 text-emerald-600" />
                                Edit Details
                            </h3>
                            <button
                                onClick={() => setShowEditDetailsModal(false)}
                                className="text-slate-400 hover:text-slate-600 font-bold text-lg leading-none cursor-pointer"
                            >
                                ×
                            </button>
                        </div>
                        <form onSubmit={handleSaveDetails} className="p-4 space-y-3.5">
                            <p className="text-xs text-slate-500 font-medium">
                                Updates are saved directly to the database and will reflect on all print receipts, bills, and future reports.
                            </p>

                            <div className="space-y-3">
                                <div>
                                    <label className="block text-[10px] sm:text-xs font-black text-slate-600 uppercase tracking-wider mb-1">
                                        Attending Doctor
                                    </label>
                                    <select
                                        value={editDoctorId}
                                        onChange={(e) => setEditDoctorId(e.target.value)}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold text-slate-800 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all cursor-pointer"
                                    >
                                        <option value="">-- Select Doctor --</option>
                                        {availableDoctors.map((doc: any) => {
                                            const docId = doc._id || doc.id;
                                            const docName = doc.user?.name || doc.name;
                                            const spec = doc.specialization ? ` (${doc.specialization})` : '';
                                            return (
                                                <option key={docId} value={docId}>
                                                    {docName}{spec}
                                                </option>
                                            );
                                        })}
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-[10px] sm:text-xs font-black text-slate-600 uppercase tracking-wider mb-1">
                                        Guardian / Father Name (S/W/D)
                                    </label>
                                    <input
                                        type="text"
                                        value={editGuardianName}
                                        onChange={(e) => setEditGuardianName(e.target.value)}
                                        placeholder="e.g. C.SIVAJI"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold text-slate-800 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all"
                                    />
                                </div>

                                <div>
                                    <label className="block text-[10px] sm:text-xs font-black text-slate-600 uppercase tracking-wider mb-1">
                                        Guardian Phone Number
                                    </label>
                                    <input
                                        type="tel"
                                        value={editGuardianMobile}
                                        onChange={(e) => setEditGuardianMobile(e.target.value)}
                                        placeholder="e.g. 9876543210"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold text-slate-800 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all"
                                    />
                                </div>

                                <div>
                                    <label className="block text-[10px] sm:text-xs font-black text-slate-600 uppercase tracking-wider mb-1">
                                        Referred By / Doctor Reference
                                    </label>
                                    <input
                                        type="text"
                                        value={editDoctorReference}
                                        onChange={(e) => setEditDoctorReference(e.target.value)}
                                        placeholder="e.g. Dr. John Doe / Self"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold text-slate-800 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all"
                                    />
                                </div>
                            </div>

                            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setShowEditDetailsModal(false)}
                                    className="px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-all cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSavingDetails}
                                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                    {isSavingDetails ? (
                                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                        <Save className="w-3.5 h-3.5" />
                                    )}
                                    <span>{isSavingDetails ? "Saving..." : "Save to Database"}</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}


            {/* Itemized Medicine Details Modal */}
            {showMedicineDetailsModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl max-w-5xl w-full shadow-2xl border border-slate-200/90 flex flex-col max-h-[88vh] overflow-hidden animate-in zoom-in-95 duration-200">
                        {/* Header */}
                        <div className="bg-gradient-to-r from-slate-50 via-indigo-50/20 to-blue-50/30 px-3.5 sm:px-6 py-3 sm:py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
                            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                                <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-blue-600 flex items-center justify-center text-white shadow-md shadow-indigo-500/20 shrink-0">
                                    <Pill className="w-4 h-4 sm:w-5 sm:h-5" />
                                </div>
                                <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                                        <h3 className="text-xs sm:text-base font-black text-slate-900 tracking-tight whitespace-nowrap">
                                            Itemized Medicine Details
                                        </h3>
                                        {modalFilterInvoice ? (
                                            <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] px-2 sm:px-2.5 py-0.5 bg-indigo-100 text-indigo-700 rounded-full border border-indigo-200 font-extrabold shadow-2xs whitespace-nowrap">
                                                <span>Invoice:</span>
                                                <span className="font-mono">{modalFilterInvoice}</span>
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] px-2 sm:px-2.5 py-0.5 bg-emerald-100 text-emerald-800 rounded-full border border-emerald-200 font-extrabold shadow-2xs whitespace-nowrap">
                                                All Invoices Consolidated
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-[10px] sm:text-[11px] text-slate-500 font-semibold mt-0.5 truncate">
                                        Showing <span className="font-bold text-slate-800">{filteredDetailedItems.length}</span> of <span className="font-bold text-slate-800">{totalDetailedMedsCount}</span> medicine line items
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowMedicineDetailsModal(false)}
                                className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-white border border-transparent hover:border-slate-200 transition-all cursor-pointer shadow-2xs shrink-0 ml-2"
                                title="Close"
                            >
                                <X className="w-4 h-4 sm:w-5 sm:h-5" />
                            </button>
                        </div>

                        {/* Search and Filters Bar */}
                        <div className="bg-white px-3.5 sm:px-6 py-2.5 sm:py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 sm:gap-3 shrink-0">
                            <div className="relative flex-1 min-w-[180px] max-w-md">
                                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                                <input
                                    type="text"
                                    value={medicineSearchTerm}
                                    onChange={(e) => setMedicineSearchTerm(e.target.value)}
                                    placeholder="Search medicine name, batch, invoice..."
                                    className="w-full bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 rounded-xl pl-9 pr-8 py-1.5 sm:py-2 text-[11px] sm:text-xs font-bold text-slate-800 placeholder-slate-400 outline-none transition-all shadow-2xs"
                                />
                                {medicineSearchTerm && (
                                    <button
                                        type="button"
                                        onClick={() => setMedicineSearchTerm('')}
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer"
                                    >
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>

                            <div className="flex items-center gap-2">
                                {modalFilterInvoice && (
                                    <button
                                        type="button"
                                        onClick={() => setModalFilterInvoice(null)}
                                        className="flex items-center gap-1 px-2.5 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl shadow-2xs transition-all cursor-pointer whitespace-nowrap"
                                    >
                                        <ArrowRightLeft className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                                        <span>Show All Invoices</span>
                                    </button>
                                )}
                                <div className="hidden sm:flex items-center gap-2 text-[11px] font-bold text-slate-500 bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-200/60">
                                    <span>Items: <strong className="text-slate-800">{filteredDetailedItems.length}</strong></span>
                                    <span className="text-slate-300">•</span>
                                    <span>Total Qty: <strong className="text-slate-800">{filteredDetailedItems.reduce((sum, item) => sum + Number(item.quantity || 0), 0)}</strong></span>
                                </div>
                            </div>
                        </div>

                        {/* Table */}
                        <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50/40 p-2 sm:p-4">
                            <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-x-auto">
                                {filteredDetailedItems.length === 0 ? (
                                    <div className="text-center py-12 px-4">
                                        <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                                            <Search className="w-5 h-5" />
                                        </div>
                                        <p className="text-xs font-bold text-slate-700">No medicines found</p>
                                        <p className="text-[11px] text-slate-400 mt-1">
                                            Try searching with a different medicine name, batch number, or invoice.
                                        </p>
                                        {modalFilterInvoice && (
                                            <button
                                                type="button"
                                                onClick={() => setModalFilterInvoice(null)}
                                                className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg border border-indigo-200 cursor-pointer"
                                            >
                                                Show All Invoices
                                            </button>
                                        )}
                                    </div>
                                ) : (
                                    <table className="w-full min-w-[680px] sm:min-w-[740px] text-left border-collapse text-[10px] sm:text-xs">
                                    <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-slate-600 shadow-2xs">
                                        <tr>
                                            <th className="py-2 sm:py-2.5 px-2 sm:px-3 text-center w-8 sm:w-10 whitespace-nowrap">#</th>
                                            <th className="py-2 sm:py-2.5 px-2 sm:px-3 min-w-[160px] sm:min-w-[180px]">Medicine Name</th>
                                            <th className="py-2 sm:py-2.5 px-2 sm:px-3 whitespace-nowrap">Invoice</th>
                                            <th className="py-2 sm:py-2.5 px-2 sm:px-3 whitespace-nowrap">Batch & Expiry</th>
                                            <th className="py-2 sm:py-2.5 px-2 sm:px-3 text-right whitespace-nowrap">Qty</th>
                                            <th className="py-2 sm:py-2.5 px-2 sm:px-3 text-right whitespace-nowrap">Rate (₹)</th>
                                            <th className="py-2 sm:py-2.5 px-2 sm:px-3 text-right whitespace-nowrap">Amount (₹)</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 font-medium">
                                        {filteredDetailedItems.map((item, idx) => (
                                            <tr key={idx} className="hover:bg-indigo-50/25 transition-colors">
                                                <td className="py-1.5 sm:py-2 px-2 sm:px-3 text-slate-400 text-[10px] font-bold text-center whitespace-nowrap">
                                                    {idx + 1}
                                                </td>
                                                <td className="py-1.5 sm:py-2 px-2 sm:px-3 min-w-[160px] sm:min-w-[180px]">
                                                    <span className="font-bold text-slate-800 text-[11px] sm:text-xs block leading-tight">
                                                        {item.medicineName}
                                                    </span>
                                                </td>
                                                <td className="py-1.5 sm:py-2 px-2 sm:px-3 whitespace-nowrap">
                                                    <span className="inline-flex items-center font-mono text-[10px] sm:text-[11px] font-bold text-indigo-700 bg-indigo-50/80 px-2 py-0.5 rounded-md border border-indigo-200/80">
                                                        {item.invoiceNumber || '—'}
                                                    </span>
                                                </td>
                                                <td className="py-1.5 sm:py-2 px-2 sm:px-3 whitespace-nowrap">
                                                    <div className="inline-flex items-center gap-1.5 text-[10px] leading-tight">
                                                        <span className="font-mono font-bold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                                                            B: {formatBatchDisplay(item.batchNo)}
                                                        </span>
                                                        {formatExpiryDisplay(item.expiryDate) !== '—' && (
                                                            <span className="font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/80">
                                                                Exp: {formatExpiryDisplay(item.expiryDate)}
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="py-1.5 sm:py-2 px-2 sm:px-3 text-right whitespace-nowrap">
                                                    <span className="inline-block bg-slate-100 px-1.5 sm:px-2 py-0.5 rounded font-bold text-slate-800 text-[10px] sm:text-xs">
                                                        {item.quantity}
                                                    </span>
                                                </td>
                                                <td className="py-1.5 sm:py-2 px-2 sm:px-3 text-right text-slate-600 font-semibold whitespace-nowrap text-[10px] sm:text-xs">
                                                    ₹{Number(item.rate || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </td>
                                                <td className="py-1.5 sm:py-2 px-2 sm:px-3 text-right font-black text-slate-900 whitespace-nowrap text-[11px] sm:text-xs">
                                                    ₹{Number(item.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                    <tfoot className="sticky bottom-0 z-10 bg-slate-100 border-t-2 border-slate-300 shadow-md">
                                        <tr>
                                            <td colSpan={4} className="py-2.5 sm:py-3 px-2 sm:px-3 text-right uppercase tracking-wider text-[9px] sm:text-[10px] font-black text-slate-700 whitespace-nowrap">
                                                Subtotal ({filteredDetailedItems.length} items):
                                            </td>
                                            <td className="py-2.5 sm:py-3 px-2 sm:px-3 text-right whitespace-nowrap">
                                                <span className="inline-block bg-slate-800 text-white px-2 py-0.5 rounded font-black text-[10px] sm:text-xs">
                                                    {filteredDetailedItems.reduce((sum, item) => sum + Number(item.quantity || 0), 0)}
                                                </span>
                                            </td>
                                            <td className="py-2.5 sm:py-3 px-2 sm:px-3"></td>
                                            <td className="py-2.5 sm:py-3 px-2 sm:px-3 text-right text-xs sm:text-sm font-black text-indigo-700 whitespace-nowrap">
                                                ₹{filteredDetailedItems.reduce((sum, item) => sum + Number(item.amount || 0), 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </td>
                                        </tr>
                                    </tfoot>
                                </table>
                                )}
                            </div>
                        </div>

                        {/* Footer */}
                        <div className="bg-white px-5 sm:px-6 py-3.5 border-t border-slate-200 flex items-center justify-between shrink-0">
                            <div className="flex items-center gap-2 text-[11px] font-bold text-slate-500">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block"></span>
                                <span>IPD Consolidated Medicines Ledger • Verified Sync</span>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowMedicineDetailsModal(false)}
                                className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer active:scale-95"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Print & Document Live Preview Modal */}
            <PrintReceiptPreviewModal
                isOpen={Boolean(previewHtml)}
                onClose={() => { setPreviewHtml(null); setIsSplitPreview(false); }}
                htmlContent={previewHtml}
                title={previewTitle}
                subtitle={isSplitPreview ? (splitDimension === 'paymentMode' ? 'Separate Bills by Payment Mode (Cash / UPI / Card) • Insurance & Audit Format' : 'Separate Department Bills • Insurance TPA Format') : 'A4 Standard Layout • Live Document Preview'}
                buttonText={isSplitPreview ? ((splitDimension === 'category' ? splitCategory === 'all' : selectedModeKey === 'all') ? 'Print All Split Bills' : 'Print Selected Split Bill') : undefined}
                toolbar={isSplitPreview ? (
                    <SplitBillToolbar
                        dimension={splitDimension}
                        onChangeDimension={(dim) => handleSplitPrint('all', dim, 'all')}
                        sections={splitSections}
                        selectedCategory={splitCategory}
                        onSelectCategory={(cat) => handleSplitPrint(cat, 'category', selectedModeKey)}
                        paymentModeSections={paymentModeSections}
                        selectedModeKey={selectedModeKey}
                        onSelectModeKey={(mk) => handleSplitPrint(splitCategory, 'paymentMode', mk)}
                    />
                ) : undefined}
            />

        </div>
    );
}
