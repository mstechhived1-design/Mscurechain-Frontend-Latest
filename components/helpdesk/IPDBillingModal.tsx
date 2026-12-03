'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
    X,
    Receipt,
    Plus,
    CreditCard,
    Tag,
    Lock,
    LockOpen,
    CheckCircle2,
    ArrowDownCircle,
    ArrowUpCircle,
    History,
    Wallet,
    Info,
    Bed as BedIcon,
    Printer,
    ChevronDown,
    TestTube,
    Microscope,
    Stethoscope,
    IndianRupee,
    ArrowRightLeft,
    Clock,
    Check
} from 'lucide-react';
import { ipdService } from '@/lib/integrations/services/ipd.service';
import { toast } from 'react-hot-toast';
import { format } from 'date-fns';
import { useRouter } from 'next/navigation';
import { printIPDLedger, generateIPDLedgerHTML } from '@/lib/utils/print-ipd-ledger';
import { printPaymentReceipt, generatePaymentReceiptHTML } from '@/lib/utils/print-payment-receipt';
import PrintReceiptPreviewModal from '@/components/common/PrintReceiptPreviewModal';
import { formatPatientNameWithPrefix } from '@/lib/utils/name-utils';
import { hospitalAdminService } from '@/lib/integrations/services/hospitalAdmin.service';
import { computeAgeFromDob } from '@/lib/print-utils';
import { useAuthStore } from '@/stores/authStore';
import { DiscountMetaFields, useDiscountMeta } from '@/components/shared/DiscountMetaFields';
import { validateDiscountMeta, formatDiscountMetaText } from '@/lib/utils/discount-utils';

interface IPDBillingModalProps {
    isOpen: boolean;
    onClose: () => void;
    admissionId: string;
    hidePaymentActions?: boolean;
    onTransferRequest?: () => void;
}

export const IPDBillingModal: React.FC<IPDBillingModalProps> = ({ isOpen, onClose, admissionId, hidePaymentActions, onTransferRequest }) => {
    const router = useRouter();
    const [summary, setSummary] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState<'summary' | 'charges' | 'advances'>('summary');
    const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
    const [hospitalDetails, setHospitalDetails] = useState<any>(null);

    // Form States
    const [showChargeForm, setShowChargeForm] = useState(false);
    const [showAdvanceForm, setShowAdvanceForm] = useState(false);
    const [showDiscountForm, setShowDiscountForm] = useState(false);
    const [showDischargeConfirm, setShowDischargeConfirm] = useState(false);
    const [showPostDischarge, setShowPostDischarge] = useState(false);
    const [showLockPrompt, setShowLockPrompt] = useState(false);

    // Live Print Preview Modal State
    const [previewHtml, setPreviewHtml] = useState<string | null>(null);
    const [previewTitle, setPreviewTitle] = useState<string>('IPD Statement Preview');

    const handleOpenLedgerPreview = () => {
        if (!summary) return;
        const html = generateIPDLedgerHTML(summary, hospitalDetails);
        setPreviewTitle(`IPD Financial Statement - ${summary.patientName || 'Patient'}`);
        setPreviewHtml(html);
    };

    const handleOpenPaymentPreview = (adv: any) => {
        const html = generatePaymentReceiptHTML(adv, summary, hospitalDetails);
        setPreviewTitle(`Payment Receipt - ${adv.receiptNo || 'Slip'}`);
        setPreviewHtml(html);
    };

    const [chargeData, setChargeData] = useState({ category: 'Nursing', description: '', amount: 0, quantity: 1 });
    const [advanceData, setAdvanceData] = useState({ amount: 0, mode: 'Cash', transactionType: 'Advance', reference: '' });
    const [discountData, setDiscountData] = useState({ amount: 0 });
    const { user } = useAuthStore();
    const {
        discountName,
        setDiscountName,
        discountReason,
        setDiscountReason,
        resetDiscountMeta,
    } = useDiscountMeta(user?.name);
    const [editingChargeId, setEditingChargeId] = useState<string | null>(null);
    const [editChargeData, setEditChargeData] = useState({ category: 'Nursing', description: '', amount: 0, quantity: 1 });
    const [editingBedChargeId, setEditingBedChargeId] = useState<string | null>(null);
    const [editBedRate, setEditBedRate] = useState<number>(0);

    const [customCategories, setCustomCategories] = useState<any[]>([]);
    const [showCategoryManager, setShowCategoryManager] = useState(false);
    const [newCategoryName, setNewCategoryName] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [deletingChargeId, setDeletingChargeId] = useState<string | null>(null);
    const [deletingCategoryId, setDeletingCategoryId] = useState<string | null>(null);
    const [isAddingCategory, setIsAddingCategory] = useState(false);
    const [updatingCategoryId, setUpdatingCategoryId] = useState<string | null>(null);

    // ── Merge Feature State ──────────────────────────────────────────────
    const [showMergeModal, setShowMergeModal] = useState(false);
    const [mergeGroups, setMergeGroups] = useState<{ baseName: string; category: string; items: any[]; totalAmount: number; mergedDesc: string }[]>([]);
    const [isMerging, setIsMerging] = useState(false);
    const [unmergingChargeId, setUnmergingChargeId] = useState<string | null>(null);

    /** Parse a duration string inside parentheses into total minutes.
     *  Recognises patterns: (Qty/Days:N), (NDAYSmHOURSnMINS), (NHOURS), (NMINS) etc. */
    const parseDurationToMins = (desc: string): { baseName: string; totalMins: number; isQty: boolean; qtyVal: number } => {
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

    const formatMinsToReadable = (totalMins: number): string => {
        const d = Math.floor(totalMins / (24 * 60));
        const h = Math.floor((totalMins % (24 * 60)) / 60);
        const m = totalMins % 60;
        const parts: string[] = [];
        if (d > 0) parts.push(`${d}DAYS`);
        if (h > 0) parts.push(`${h}HOURS`);
        if (m > 0) parts.push(`${m}MINS`);
        return parts.length > 0 ? parts.join(' ') : '0HOURS';
    };

    /** Dynamically determines if an extra charge is merged */
    const isChargeMergedOrConsolidated = (item: any): boolean => {
        if (!item) return false;
        return Boolean(item.isMerged || (Array.isArray(item.mergedFrom) && item.mergedFrom.length > 0));
    };

    /** Detects groups of ≥2 charges sharing the same base name (case-insensitive). */
    const detectMergeGroups = (items: any[]) => {
        const grouped: Record<string, any[]> = {};
        items.forEach((item: any) => {
            if (item.status === 'Reversed') return;
            const { baseName } = parseDurationToMins(item.description || '');
            const key = baseName.toUpperCase();
            if (!grouped[key]) grouped[key] = [];
            grouped[key].push(item);
        });
        const groups: typeof mergeGroups = [];
        Object.entries(grouped).forEach(([, grpItems]) => {
            if (grpItems.length < 2) return;
            const totalAmount = grpItems.reduce((s: number, i: any) => s + Number(i.amount || 0), 0);
            const { baseName, isQty } = parseDurationToMins(grpItems[0].description || '');
            let mergedDesc: string;
            if (isQty) {
                const totalQty = grpItems.reduce((s: number, i: any) => {
                    const { qtyVal } = parseDurationToMins(i.description || '');
                    return s + (qtyVal || 1);
                }, 0);
                mergedDesc = `${baseName} (Qty/Days: ${totalQty})`;
            } else {
                const totalMins = grpItems.reduce((s: number, i: any) => s + parseDurationToMins(i.description || '').totalMins, 0);
                mergedDesc = totalMins > 0 ? `${baseName} (${formatMinsToReadable(totalMins)})` : `${baseName} (Qty/Days: ${grpItems.length})`;
            }
            groups.push({ baseName, category: grpItems[0].category || 'Nursing', items: grpItems, totalAmount, mergedDesc });
        });
        setMergeGroups(groups);
    };

    const handleMergeGroup = async (group: typeof mergeGroups[0]) => {
        if (isMerging) return;
        try {
            setIsMerging(true);
            // Primary = first charge (largest amount), merge rest into it
            const [primary, ...secondaries] = group.items;
            await ipdService.mergeExtraCharges({
                primaryChargeId: primary._id,
                mergeChargeIds: secondaries.map((s: any) => s._id),
                mergedDescription: group.mergedDesc,
                mergedAmount: group.totalAmount,
            });
            toast.success(`Merged ${group.items.length} charges → "${group.mergedDesc}"`);
            setShowMergeModal(false);
            fetchSummary();
        } catch (error: any) {
            toast.error(error.message || 'Failed to merge charges');
        } finally {
            setIsMerging(false);
        }
    };

    const handleMergeAll = async () => {
        if (isMerging || mergeGroups.length === 0) return;
        try {
            setIsMerging(true);
            for (const group of mergeGroups) {
                const [primary, ...secondaries] = group.items;
                await ipdService.mergeExtraCharges({
                    primaryChargeId: primary._id,
                    mergeChargeIds: secondaries.map((s: any) => s._id),
                    mergedDescription: group.mergedDesc,
                    mergedAmount: group.totalAmount,
                });
            }
            toast.success(`Merged all ${mergeGroups.length} duplicate group(s) successfully`);
            setShowMergeModal(false);
            fetchSummary();
        } catch (error: any) {
            toast.error(error.message || 'Failed to merge charges');
        } finally {
            setIsMerging(false);
        }
    };

    const handleUnmergeCharge = async (chargeId: string) => {
        if (unmergingChargeId) return;
        try {
            setUnmergingChargeId(chargeId);
            await ipdService.unmergeExtraCharges(chargeId);
            toast.success("Charges unmerged successfully! Original individual items restored.");
            fetchSummary();
        } catch (error: any) {
            toast.error(error.response?.data?.message || error.message || "Failed to unmerge charges");
        } finally {
            setUnmergingChargeId(null);
        }
    };


    // Auto-fill moved to button click to prevent 5s interval overrides

    useEffect(() => {
        hospitalAdminService.getHospital().then((res) => {
            if (res?.hospital) setHospitalDetails(res.hospital);
        }).catch(() => {});
        
        if (isOpen) {
            fetchCategories();
        }
    }, [isOpen]);

    const fetchCategories = async () => {
        try {
            const res = await ipdService.getChargeCategories();
            if (res?.data) setCustomCategories(res.data);
        } catch (e) {}
    };

    const handleAddCategory = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newCategoryName.trim()) return;
        try {
            setIsAddingCategory(true);
            await ipdService.addChargeCategory(newCategoryName);
            toast.success("Category added");
            setNewCategoryName("");
            fetchCategories();
        } catch (error: any) {
            toast.error(error.response?.data?.message || "Failed to add category");
        } finally {
            setIsAddingCategory(false);
        }
    };

    const handleDeleteCategory = async (id: string) => {
        if (!confirm("Are you sure you want to delete this category?")) return;
        try {
            setDeletingCategoryId(id);
            await ipdService.deleteChargeCategory(id);
            toast.success("Category deleted");
            fetchCategories();
        } catch (error: any) {
            toast.error(error.response?.data?.message || "Failed to delete category");
        } finally {
            setDeletingCategoryId(null);
        }
    };

    const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
    const [editCategoryName, setEditCategoryName] = useState("");

    const handleUpdateCategory = async (id: string) => {
        if (!editCategoryName.trim()) return;
        try {
            setUpdatingCategoryId(id);
            await ipdService.updateChargeCategory(id, editCategoryName);
            toast.success("Category updated");
            setEditingCategoryId(null);
            fetchCategories();
        } catch (error: any) {
            toast.error(error.response?.data?.message || "Failed to update category");
        } finally {
            setUpdatingCategoryId(null);
        }
    };

    const fetchSummary = useCallback(async () => {
        try {
            setLoading(true);
            const [data, admissionDetails] = await Promise.all([
                ipdService.getBillSummary(admissionId),
                ipdService.getAdmissionDetails(admissionId).catch(() => null)
            ]);
            if (data && admissionDetails) {
                data.primaryDoctor = admissionDetails.primaryDoctor || data.primaryDoctor;
                data.doctor = admissionDetails.doctor || data.doctor;
                data.suggestedDoctorName = admissionDetails.suggestedDoctorName || data.suggestedDoctorName;
                
                const patientObj = admissionDetails.patient || {};
                const profileObj = admissionDetails.patientProfile || {};
                
                const patientDob = data.dob || data.patientDob || patientObj.dob || profileObj.dob || admissionDetails.dob || patientObj.dateOfBirth || profileObj.dateOfBirth || patientObj.user?.dateOfBirth || patientObj.user?.dob;
                const fallbackAge = patientObj.age ?? profileObj.age ?? data.patientAge ?? data.age;
                const fallbackUnit = patientObj.ageUnit || profileObj.ageUnit || data.patientAgeUnit || data.ageUnit || "Years";
                const resolvedAge = computeAgeFromDob(patientDob, fallbackAge, fallbackUnit);

                data.dob = patientDob;
                data.patientDob = patientDob;
                data.patient = patientObj;
                data.patientProfile = profileObj;
                data.mrn = data.mrn || patientObj.mrn || profileObj.mrn || admissionDetails.mrn || "";
                data.patientAge = (resolvedAge && resolvedAge !== "N/A") ? resolvedAge : (fallbackAge || "");
                data.patientAgeUnit = fallbackUnit;
                data.patientGender = data.patientGender || patientObj.gender || profileObj.gender || "";
                data.patientHonorific = data.patientHonorific || data.honorific || patientObj.honorific || profileObj.honorific || patientObj.user?.honorific || patientObj.honorificTitle || "";
                data.patientAddress = data.patientAddress || patientObj.address || profileObj.address || "";
                data.patientContact = data.patientContact || patientObj.phone || patientObj.mobile || profileObj.phone || profileObj.mobile || "";
                data.admissionDate = data.admissionDate || admissionDetails.admissionDate || "";
            }
            setSummary(data);
            if (data?.extraCharges?.items?.length) detectMergeGroups(data.extraCharges.items);

        } catch (error: any) {
            toast.error("Failed to load bill summary");
            console.error(error);
        } finally {
            setLoading(false);
        }
    }, [admissionId]);

    useEffect(() => {
        if (isOpen && admissionId) {
            fetchSummary();
            // ── Auto-refresh every 5s so lab/pharma charges appear without manual reload ──
            const interval = setInterval(async () => {
                try {
                    const [data, admissionDetails] = await Promise.all([
                        ipdService.getBillSummary(admissionId),
                        ipdService.getAdmissionDetails(admissionId).catch(() => null)
                    ]);
                    if (data && admissionDetails) {
                        data.primaryDoctor = admissionDetails.primaryDoctor || data.primaryDoctor;
                        data.doctor = admissionDetails.doctor || data.doctor;
                        data.suggestedDoctorName = admissionDetails.suggestedDoctorName || data.suggestedDoctorName;
                        
                        const patientObj = admissionDetails.patient || {};
                        const profileObj = admissionDetails.patientProfile || {};
                        
                        const patientDob = data.dob || data.patientDob || patientObj.dob || profileObj.dob || admissionDetails.dob || patientObj.dateOfBirth || profileObj.dateOfBirth || patientObj.user?.dateOfBirth || patientObj.user?.dob;
                        const fallbackAge = patientObj.age ?? profileObj.age ?? data.patientAge ?? data.age;
                        const fallbackUnit = patientObj.ageUnit || profileObj.ageUnit || data.patientAgeUnit || data.ageUnit || "Years";
                        const resolvedAge = computeAgeFromDob(patientDob, fallbackAge, fallbackUnit);

                        data.dob = patientDob;
                        data.patientDob = patientDob;
                        data.patient = patientObj;
                        data.patientProfile = profileObj;
                        data.mrn = data.mrn || patientObj.mrn || profileObj.mrn || admissionDetails.mrn || "";
                        data.patientAge = (resolvedAge && resolvedAge !== "N/A") ? resolvedAge : (fallbackAge || "");
                        data.patientAgeUnit = fallbackUnit;
                        data.patientGender = data.patientGender || patientObj.gender || profileObj.gender || "";
                        data.patientHonorific = data.patientHonorific || data.honorific || patientObj.honorific || profileObj.honorific || patientObj.user?.honorific || patientObj.honorificTitle || "";
                        data.patientAddress = data.patientAddress || patientObj.address || profileObj.address || "";
                        data.patientContact = data.patientContact || patientObj.phone || patientObj.mobile || profileObj.phone || profileObj.mobile || "";
                        data.admissionDate = data.admissionDate || admissionDetails.admissionDate || "";
                    }
                    if (data) {
                        setSummary(data);
                        if (data?.extraCharges?.items?.length) detectMergeGroups(data.extraCharges.items);
                    }

                } catch (e) { }
            }, 5000);
            return () => clearInterval(interval);
        }
    }, [isOpen, admissionId, fetchSummary]);



    const handleAddCharge = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            setSubmitting(true);
            const qtyStr = chargeData.quantity > 1 ? ` (Qty/Days: ${chargeData.quantity})` : '';
            const totalAmount = chargeData.amount * (chargeData.quantity || 1);
            await ipdService.addExtraCharge({ 
                admissionId, 
                category: chargeData.category, 
                description: `${chargeData.description}${qtyStr}`, 
                amount: totalAmount 
            });
            toast.success("Charge added successfully");
            setShowChargeForm(false);
            setChargeData({ category: 'Nursing', description: '', amount: 0, quantity: 1 });
            fetchSummary();
        } catch (error: any) {
            toast.error(error.message || "Failed to add charge");
        } finally {
            setSubmitting(false);
        }
    };

    const handleUpdateCharge = async (chargeId: string) => {
        try {
            setSubmitting(true);
            const qty = Number(editChargeData.quantity) || 1;
            const qtyStr = qty > 1 ? ` (Qty/Days: ${qty})` : '';
            const totalAmount = Number(editChargeData.amount || 0) * qty;
            const cleanDesc = (editChargeData.description || '').replace(/\s*\((?:Qty\/Days|Qty|Days):\s*[0-9.]+\)/i, '').trim();
            const finalDesc = `${cleanDesc}${qtyStr}`;

            await ipdService.updateExtraCharge(chargeId, {
                category: editChargeData.category,
                description: finalDesc,
                amount: totalAmount
            });
            toast.success("Charge updated successfully");
            setEditingChargeId(null);
            fetchSummary();
        } catch (error: any) {
            toast.error(error.message || "Failed to update charge");
        } finally {
            setSubmitting(false);
        }
    };

    const handleUpdateBedCharge = async (occupancyId: string) => {
        try {
            setSubmitting(true);
            await ipdService.updateBedOccupancyCharge(occupancyId, editBedRate);
            toast.success("Bed charge updated successfully");
            setEditingBedChargeId(null);
            fetchSummary();
        } catch (error: any) {
            toast.error(error.message || "Failed to update bed charge");
        } finally {
            setSubmitting(false);
        }
    };

    const handleDeleteCharge = async (chargeId: string) => {
        if (!window.confirm("Are you sure you want to delete this charge?")) return;
        try {
            setDeletingChargeId(chargeId);
            await ipdService.removeExtraCharge(chargeId);
            toast.success("Charge deleted successfully");
            fetchSummary();
        } catch (error: any) {
            toast.error(error.message || "Failed to delete charge");
        } finally {
            setDeletingChargeId(null);
        }
    };

    const handleAddAdvance = async (e: React.FormEvent) => {
        e.preventDefault();
        
        const balance = Math.round(summary?.financials?.balance || 0);
        const overpaid = balance < 0 ? Math.abs(balance) : 0;

        if (['Interim Payment', 'Settlement', 'Due Recovery'].includes(advanceData.transactionType)) {
            if (advanceData.amount > balance) {
                toast.error(`Amount cannot exceed the pending balance of ₹${balance.toLocaleString()}`);
                return;
            }
        }

        if (advanceData.transactionType === 'Refund') {
            if (advanceData.amount > overpaid) {
                toast.error(`Refund cannot exceed the overpaid amount of ₹${overpaid.toLocaleString()}`);
                return;
            }
        }

        try {
            setSubmitting(true);
            await ipdService.addAdvancePayment({
                admissionId,
                amount: advanceData.amount,
                mode: advanceData.mode,
                transactionType: advanceData.transactionType as any,
                reference: advanceData.reference
            });
            toast.success("Payment recorded successfully");
            setShowAdvanceForm(false);
            setAdvanceData({ amount: 0, mode: 'Cash', transactionType: 'Advance', reference: '' });
            fetchSummary();
        } catch (error: any) {
            toast.error(error.message || "Failed to record payment");
        } finally {
            setSubmitting(false);
        }
    };

    const handleApplyDiscount = async (e: React.FormEvent) => {
        e.preventDefault();
        if ((Number(discountData.amount) || 0) <= 0) {
            toast.error("Please enter a valid discount amount");
            return;
        }
        const discountErr = validateDiscountMeta(discountData.amount, discountName);
        if (discountErr) {
            toast.error(discountErr);
            return;
        }
        try {
            setSubmitting(true);
            await ipdService.applyDiscount({
                admissionId,
                amount: discountData.amount,
                discountName: discountName.trim(),
                name: discountName.trim(),
                discountReason: discountReason.trim(),
                reason: discountReason.trim(),
            });
            toast.success("Discount applied");
            setShowDiscountForm(false);
            setDiscountData({ amount: 0 });
            resetDiscountMeta();
            fetchSummary();
        } catch (error: any) {
            toast.error(error.message || "Failed to apply discount");
        } finally {
            setSubmitting(false);
        }
    };

    const handleLockClick = () => {
        if (summary?.billLockedAt) {
            // Bill was previously locked, ask user whether to keep original cutoff or update
            setShowLockPrompt(true);
        } else {
            // First time locking
            if (!window.confirm("Once locked, no further charges or discounts can be added. Bed charges will stop at this current time. Proceed?")) return;
            executeLock(false);
        }
    };

    const executeLock = async (preserveOriginalCutoff: boolean) => {
        try {
            setSubmitting(true);
            await ipdService.lockBill(admissionId, { preserveOriginalCutoff });
            toast.success(preserveOriginalCutoff ? "Bill locked (original bed cutoff preserved)" : "Bill locked with updated cutoff time");
            setShowLockPrompt(false);
            fetchSummary();
        } catch (error: any) {
            toast.error(error.message || "Failed to lock bill");
        } finally {
            setSubmitting(false);
        }
    };

    const handleUnlockBill = async () => {
        if (!window.confirm("Unlock this bill? Charges and discounts can be modified again.\n\nNote: Only authorised staff should unlock a finalized bill.")) return;
        try {
            setSubmitting(true);
            await ipdService.unlockBill(admissionId);
            toast.success("Bill unlocked successfully");
            fetchSummary();
        } catch (error: any) {
            toast.error(error.message || "Failed to unlock bill");
        } finally {
            setSubmitting(false);
        }
    };

    const handleDischargeRequest = () => {
        setShowDischargeConfirm(true);
    };

    const handleDischargeConfirm = async () => {
        try {
            setSubmitting(true);
            await ipdService.confirmDischarge(admissionId);
            toast.success("Discharge confirmed! Patient moved to Discharge Queue.", { duration: 4000, icon: '📋' });
            setShowDischargeConfirm(false);
            if (onClose) onClose();
            router.push('/helpdesk/discharge');
        } catch (error: any) {
            toast.error(error.message || "Failed to discharge patient");
        } finally {
            setSubmitting(false);
        }
    };

    if (!isOpen) return null;

    // Calculate final bill and overpaid for header logic
    const finalBillRaw = (summary?.totalBilledAmount || 0) - (summary?.advancePaid || 0) - (summary?.settlementPaid || 0) - (summary?.discountDetails?.amount || 0);
    const finalBill = finalBillRaw > 0 ? Math.round(finalBillRaw) : 0;

    return (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[100] flex items-center justify-center p-2">
            <div className="bg-white w-full max-w-3xl max-h-[95vh] rounded-[24px] shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-300">
                {/* Header */}
                <div className="p-3 border-b border-slate-100 flex justify-between items-center bg-slate-900 text-white flex-none min-h-[60px]">
                    <div className="flex items-center gap-2">
                        <div className="w-8 h-8 bg-teal-500 rounded-lg flex items-center justify-center shadow-lg shadow-teal-500/20">
                            <Receipt size={16} />
                        </div>
                        <div>
                            <h2 className="text-[11px] font-black uppercase tracking-tight leading-tight">Billing Statement</h2>
                            <p className="text-[7px] font-bold text-teal-400 uppercase tracking-widest mt-0.5">
                                {summary ? formatPatientNameWithPrefix(summary.patientName, summary.patientHonorific || summary.honorific) : 'Loading...'} • ID: {summary?.admissionId || admissionId}
                                {summary?.admissionDate && (
                                    <> • JOINED: {format(new Date(summary.admissionDate), 'dd-MMM-yyyy, hh:mm a')}</>
                                )}
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        {summary?.isBillLocked && (
                            <div className="flex items-center gap-1.5 px-2.5 py-1 bg-emerald-500/20 text-emerald-300 rounded-md text-[7px] font-black uppercase tracking-widest border border-emerald-500/30 mr-2">
                                <Lock size={10} /> Bill Locked {summary.billLockedAt ? `(${format(new Date(summary.billLockedAt), 'dd MMM, hh:mm a')})` : ''}
                            </div>
                        )}
                        {/* Transfer Button */}
                        {onTransferRequest && summary?.status !== 'Discharged' && (
                            <button
                                onClick={onTransferRequest}
                                disabled={submitting}
                                title="Transfer Patient to Another Bed"
                                className="mr-2 px-3 py-1.5 text-white rounded-lg flex items-center gap-1.5 text-[8px] font-black uppercase tracking-widest transition-all shadow-md bg-amber-600 hover:bg-amber-700"
                            >
                                <ArrowRightLeft size={12} /> 
                                Transfer Patient
                            </button>
                        )}
                        {/* Discharge Button -> Appears if the bill is settled, and patient is not yet discharged */}
                        {summary?.status !== 'Discharged' && (
                            <button
                                onClick={finalBill <= 0 ? handleDischargeRequest : () => toast.error("Please clear pending payments before discharging")}
                                disabled={submitting}
                                title={finalBill <= 0 ? "Discharge Patient Now" : "Clear pending payments to discharge"}
                                className={`mr-2 px-3 py-1.5 text-white rounded-lg flex items-center gap-1.5 text-[8px] font-black uppercase tracking-widest transition-all shadow-md ${finalBill <= 0 ? 'bg-rose-600 hover:bg-rose-700' : 'bg-slate-400 cursor-not-allowed opacity-80'}`}
                            >
                                {finalBill <= 0 ? <ArrowUpCircle size={12} /> : <Lock size={12} />} 
                                Discharge Patient
                            </button>
                        )}
                        <button
                            onClick={handleOpenLedgerPreview}
                            title="Print Statement"
                            className="w-7 h-7 bg-white/10 text-teal-400 rounded-lg flex items-center justify-center hover:bg-teal-500/20 hover:text-teal-300 transition-all"
                        >
                            <Printer size={14} />
                        </button>
                        <button onClick={onClose} className="w-7 h-7 bg-white/10 text-white rounded-lg flex items-center justify-center hover:bg-white/20 transition-all">
                            <X size={14} />
                        </button>
                    </div>
                </div>

                {/* Tabs */}
                <div className="flex bg-slate-50 px-4 border-b border-slate-100 overflow-x-auto custom-scrollbar flex-none min-h-[44px]">
                    {[
                        { id: 'summary', label: 'Summary', icon: Wallet },
                        { id: 'charges', label: 'Charges', icon: History },
                        ...(!hidePaymentActions ? [{ id: 'advances', label: 'Payment Receipts', icon: CreditCard }] : []),
                    ].map((tab) => (
                        <button
                            key={tab.id}
                            onClick={() => setActiveTab(tab.id as any)}
                            className={`px-3 py-3 flex items-center gap-2 text-[8px] font-black uppercase tracking-widest transition-all relative whitespace-nowrap ${activeTab === tab.id ? 'text-teal-600' : 'text-slate-400 hover:text-slate-600'}`}
                        >
                            <tab.icon size={14} />
                            {tab.label}
                            {activeTab === tab.id && <div className="absolute bottom-0 left-0 right-0 h-1 bg-teal-600 rounded-t-full" />}
                        </button>
                    ))}
                </div>

                {/* Content Area */}
                <div className="flex-1 overflow-y-auto p-5 custom-scrollbar">
                    {loading ? (
                        <div className="h-full flex flex-col items-center justify-center gap-3 opacity-50">
                            <div className="w-8 h-8 border-3 border-teal-500/10 border-t-teal-500 rounded-full animate-spin" />
                            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Syncing with Financial Ledger...</p>
                        </div>
                    ) : (
                        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-500">
                            {/* Financial Summary Tab */}
                            {activeTab === 'summary' && (
                                <div className="space-y-8">
                                    {/* ── Step-by-step Billing Ledger ── */}
                                    {(() => {
                                        const bedTotal = Math.round(summary?.bedCharges?.total || 0);
                                        const catBreakdown = summary?.extraCharges?.categoryBreakdown || {};

                                        // Pharmacy medicine bill — ONLY from pharmacy issuances (category "Pharmacy", positive amounts)
                                        const pharmaTotal = Math.round(catBreakdown['Pharmacy'] || 0);

                                        // Counter-paid pharmacy payments tracked in advances
                                        const counterPharmaPayments = (summary?.advances || []).filter((a: any) => 
                                            (a.description && a.description.toLowerCase().includes('pharmacy')) || 
                                            (a.reference && a.reference.toLowerCase().includes('ram-'))
                                        );
                                        const counterPharmaPaidTotal = Math.round(counterPharmaPayments.reduce((s: number, a: any) => s + Number(a.amount || 0), 0));
                                        const remainingPharmaDue = Math.max(0, pharmaTotal - counterPharmaPaidTotal);
                                        const pharmaSubtext = counterPharmaPaidTotal > 0
                                            ? `Paid at Counter: ₹${counterPharmaPaidTotal.toLocaleString()} • Due at Discharge: ₹${remainingPharmaDue.toLocaleString()}`
                                            : "IPD medicine issuances • Settle at discharge";

                                        // Lab charges — from LabOrders linked to this admission
                                        const labTotal = Math.round(catBreakdown['Lab'] || 0);

                                        const otherExtra = Math.round(
                                            Object.entries(catBreakdown)
                                                .filter(([cat]) => cat !== 'Pharmacy' && cat !== 'Lab')
                                                .reduce((sum, [, val]) => sum + (val as number), 0)
                                        );
                                        const otherExtraCats = Object.keys(catBreakdown)
                                            .filter(c => c !== 'Pharmacy' && c !== 'Lab');

                                        // Total = Bed + Pharma + Lab + Other
                                        const totalAmount = bedTotal + pharmaTotal + labTotal + otherExtra;
                                        const returnCredits = Math.round(summary?.financials?.returnCredits || 0);
                                        const netAfterReturn = Math.max(0, totalAmount - returnCredits);
                                        const discount = Math.round(summary?.financials?.discount || 0);
                                        const afterDiscount = Math.max(0, netAfterReturn - discount);
                                        const totalAdvance = Math.round(summary?.financials?.totalAdvance || 0);
                                        const finalBill = Math.max(0, afterDiscount - totalAdvance);
                                        const overpaid = Math.max(0, totalAdvance - afterDiscount);

                                        // Row helper — now with expandable accordion
                                        const Row = ({ label, sub, amount, color = 'text-slate-800', bg = '', rowKey, subItems, icon: Icon }: {
                                            label: string; sub?: string; amount: string; color?: string; bg?: string; rowKey?: string; subItems?: any[]; icon?: any;
                                        }) => {
                                            const isExpandable = rowKey && subItems && subItems.length > 0;
                                            const isExpanded = rowKey ? expandedRows[rowKey] : false;
                                            return (
                                                <div className="mb-2">
                                                    <div
                                                        className={`flex justify-between items-center px-4 py-3 rounded-xl border border-transparent ${bg} ${isExpandable ? 'cursor-pointer hover:border-slate-200 transition-all' : ''}`}
                                                        onClick={() => {
                                                            if (isExpandable && rowKey) {
                                                                setExpandedRows(prev => ({ ...prev, [rowKey]: !prev[rowKey] }));
                                                            }
                                                        }}
                                                    >
                                                        <div className="flex items-center gap-3">
                                                            {Icon && <div className={`w-8 h-8 rounded-lg flex items-center justify-center bg-white shadow-sm ${color}`}><Icon size={16} /></div>}
                                                            <div>
                                                                <div className="flex items-center gap-2">
                                                                    <span className={`text-xs font-bold ${color}`}>{label}</span>
                                                                    {isExpandable && (
                                                                        <ChevronDown size={14} className={`text-slate-400 transition-transform duration-300 ${isExpanded ? 'rotate-180' : ''}`} />
                                                                    )}
                                                                </div>
                                                                {sub && <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider whitespace-pre-line block mt-0.5">{sub}</span>}
                                                            </div>
                                                        </div>
                                                        <span className={`text-sm font-black tracking-tight ${color}`}>{amount}</span>
                                                    </div>
                                                    {isExpandable && isExpanded && (
                                                        <div className="mx-4 mt-2 mb-3 border-l-2 border-slate-200 pl-4 space-y-2 animate-in slide-in-from-top-1 duration-200">
                                                            {subItems!.map((item: any, idx: number) => (
                                                                <React.Fragment key={idx}>
                                                                <div className="flex justify-between items-center py-1 text-[11px]">
                                                                    <div className="flex items-center gap-2">
                                                                        <span className="font-bold text-slate-700 capitalize">{item.description || item.bedId || item.type || 'Item'}</span>
                                                                        {item.date && <span className="text-slate-400">{format(new Date(item.date), 'dd MMM')}</span>}
                                                                        {item.category && <span className="px-1.5 py-0.5 bg-slate-100 text-slate-500 rounded text-[9px] font-bold uppercase tracking-wider">{item.category}</span>}
                                                                        {(item.category === 'Pharmacy' || item.isPharmaOrder) && (
                                                                            (item.prescriptionSource === 'DOCTOR_DIGITAL' || (item.notes && item.notes.includes('PHARMA-')) || (item.description && item.description.includes('PHARMA-')) || item.description?.toLowerCase().includes('order')) ? (
                                                                                <span className="px-1.5 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200/60 rounded text-[9px] font-bold flex items-center gap-1 shrink-0">
                                                                                    🩺 Doctor Prescription
                                                                                </span>
                                                                            ) : (
                                                                                <span className="px-1.5 py-0.5 bg-amber-50 text-amber-700 border border-amber-200/60 rounded text-[9px] font-bold flex items-center gap-1 shrink-0">
                                                                                    📝 Direct Pharmacy (Paper Slip)
                                                                                </span>
                                                                            )
                                                                        )}
                                                                    </div>
                                                                    <span className={`font-black ${item.status === 'Reversed' ? 'text-slate-300 line-through' : 'text-slate-700'}`}>₹ {(item.amount || item.charge || 0).toLocaleString()}</span>
                                                                </div>
                                                                {item.tests && Array.isArray(item.tests) && item.tests.length > 0 && (
                                                                    <div className="ml-4 pl-3 border-l border-slate-200 mt-1 mb-2 space-y-1">
                                                                        {item.tests.map((test: any, tIdx: number) => {
                                                                            const testName = typeof test === 'string' ? test : (test.testName || test.test?.testName || test.test?.name || test.name || 'Unknown Test');
                                                                            let testPrice = (item.amount || 0) / item.tests.length;
                                                                            if (typeof test === 'object') {
                                                                                const possiblePrices = [test.cost, test.price, test.amount, test.testPrice, test.test?.price, test.test?.cost, test.test?.amount, test.testId?.price, test.testId?.cost];
                                                                                const foundPrice = possiblePrices.find(p => p !== undefined && p !== null);
                                                                                if (foundPrice !== undefined) testPrice = Number(foundPrice);
                                                                            }
                                                                            return (
                                                                                <div key={tIdx} className="flex justify-between items-center py-0.5 text-[10px]">
                                                                                    <span className="text-slate-500">{testName}</span>
                                                                                    <span className="text-slate-600 font-bold">₹ {testPrice.toLocaleString()}</span>
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                                {item.medicines && Array.isArray(item.medicines) && item.medicines.length > 0 && (
                                                                    <div className="ml-4 pl-3 border-l border-slate-200 mt-1 mb-2 space-y-1">
                                                                        {item.medicines.map((med: any, mIdx: number) => {
                                                                            const medName = med.medicineName || med.name || 'Unknown Medicine';
                                                                            const medAmount = med.amount || (parseFloat(med.quantity || '1') * (med.rate || med.price || 0));
                                                                            return (
                                                                                <div key={mIdx} className="flex justify-between items-center py-0.5 text-[10px]">
                                                                                    <span className="text-slate-500">{medName} {med.quantity ? `(Qty: ${med.quantity})` : ''}</span>
                                                                                    <span className="text-slate-600 font-bold">₹ {medAmount.toLocaleString()}</span>
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                                </React.Fragment>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        };

                                        const Divider = ({ label }: { label: string }) => (
                                            <div className="flex items-center gap-4 my-6">
                                                <div className="h-px bg-slate-200 flex-1" />
                                                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{label}</p>
                                                <div className="h-px bg-slate-200 flex-1" />
                                            </div>
                                        );

                                        const SubTotal = ({ label, amount, color = 'text-slate-900', bg = 'bg-slate-50' }: {
                                            label: string; amount: string; color?: string; bg?: string;
                                        }) => (
                                            <div className={`flex justify-between items-center px-4 py-3 rounded-xl mt-3 ${bg}`}>
                                                <span className={`text-xs font-bold uppercase tracking-wider ${color}`}>{label}</span>
                                                <span className={`text-sm font-black tracking-tight ${color}`}>{amount}</span>
                                            </div>
                                        );

                                        return (
                                            <div className="bg-white rounded-[24px] border border-slate-200 overflow-hidden shadow-xl shadow-slate-200/50">
                                                <div className="px-6 py-4 bg-slate-900 text-white flex justify-between items-center">
                                                    <div>
                                                        <h3 className="text-xs font-black uppercase tracking-widest">Patient Bill Statement</h3>
                                                        {summary?.admissionDate && (
                                                            <p className="text-[8px] font-bold text-teal-300 uppercase tracking-wider mt-0.5">
                                                                Joined: {format(new Date(summary.admissionDate), 'dd-MMM-yyyy, hh:mm a')}
                                                            </p>
                                                        )}
                                                        {summary?.isBillLocked && summary?.billLockedAt && (
                                                            <p className="text-[8px] font-bold text-amber-400 uppercase tracking-wider mt-0.5">
                                                                Bed charges frozen at: {format(new Date(summary.billLockedAt), 'dd MMM yyyy, hh:mm a')}
                                                            </p>
                                                        )}
                                                    </div>
                                                    {summary?.isBillLocked ? (
                                                        <span className="text-[9px] font-bold text-amber-400 uppercase tracking-widest flex items-center gap-1.5 bg-amber-400/10 border border-amber-400/30 px-2.5 py-1 rounded-md">
                                                            <Lock size={10} className="text-amber-400" />
                                                            Locked
                                                        </span>
                                                    ) : (
                                                        <span className="text-[9px] font-bold text-teal-400 uppercase tracking-widest flex items-center gap-1.5 bg-teal-400/10 px-2 py-1 rounded-md">
                                                            <span className="w-1.5 h-1.5 bg-teal-400 rounded-full animate-pulse inline-block" />
                                                            Live
                                                        </span>
                                                    )}
                                                </div>

                                                <div className="p-6">

                                                    {/* ── CHARGES (with accordion drilldown) ── */}
                                                    <Row
                                                        label="Bed Charges"
                                                        sub={summary?.isBillLocked ? `${summary?.bedCharges?.items?.length || 0} bed(s) • Calculation frozen at lock` : `${summary?.bedCharges?.items?.length || 0} bed(s) • Stay: ${summary?.bedCharges?.totalStayReadable || 'Calculating...'}`}
                                                        amount={`₹ ${bedTotal.toLocaleString()}`}
                                                        bg="bg-blue-50/50"
                                                        color="text-blue-800"
                                                        rowKey="bed"
                                                        icon={BedIcon}
                                                        subItems={summary?.bedCharges?.items?.map((b: any) => ({ description: `${b.bedId} • ${b.type}`, charge: b.charge, date: null, category: `${b.readableDuration || `${Math.ceil(b.days || 1)} day(s)`} @ ₹${b.rate}/d` }))}
                                                    />

                                                    <Row
                                                        label="Pharmacy Medicine Bill"
                                                        sub={pharmaSubtext}
                                                        amount={`₹ ${pharmaTotal.toLocaleString()}`}
                                                        bg="bg-violet-50/50"
                                                        color="text-violet-800"
                                                        rowKey="pharmacy"
                                                        icon={TestTube} // Using TestTube as a placeholder for pharmacy if pills not available, wait, we have Package or Plus
                                                        subItems={(summary?.extraCharges?.items || []).filter((i: any) => i.category === 'Pharmacy')}
                                                    />

                                                    <Row
                                                        label="Lab Investigation Charges"
                                                        sub="Tests ordered during admission"
                                                        amount={`₹ ${labTotal.toLocaleString()}`}
                                                        bg="bg-cyan-50/50"
                                                        color="text-cyan-800"
                                                        rowKey="lab"
                                                        icon={Microscope}
                                                        subItems={(summary?.extraCharges?.items || []).filter((i: any) => i.category === 'Lab')}
                                                    />
                                                    {otherExtra > 0 && (
                                                        <Row
                                                            label="Other Charges"
                                                            sub={otherExtraCats.join(', ') || 'Nursing, OT, Misc'}
                                                            amount={`₹ ${otherExtra.toLocaleString()}`}
                                                            bg="bg-orange-50/50"
                                                            color="text-orange-800"
                                                            rowKey="other"
                                                            icon={Stethoscope}
                                                            subItems={(summary?.extraCharges?.items || []).filter((i: any) => i.category !== 'Pharmacy' && i.category !== 'Lab')}
                                                        />
                                                    )}

                                                    <SubTotal label="Total Amount" amount={`₹ ${totalAmount.toLocaleString()}`} />

                                                    {/* ── DEDUCTIONS ── */}
                                                    {returnCredits > 0 && (
                                                        <>
                                                            <Divider label="Deductions" />
                                                            <Row
                                                                label="(−) Returned Medicines"
                                                                sub="medicine return credit"
                                                                amount={`₹ ${returnCredits.toLocaleString()}`}
                                                                bg="bg-rose-50/50"
                                                                color="text-rose-600"
                                                                icon={Receipt}
                                                            />
                                                            <SubTotal
                                                                label="Net Bill After Returns"
                                                                amount={`₹ ${netAfterReturn.toLocaleString()}`}
                                                                bg="bg-slate-50"
                                                            />
                                                        </>
                                                    )}

                                                    {discount > 0 && (
                                                        <>
                                                            {returnCredits === 0 && <Divider label="Deductions" />}
                                                            <Row
                                                                label="(−) Discount / Adjustment"
                                                                sub={formatDiscountMetaText(
                                                                    summary?.financials?.discountName || summary?.financials?.discountDetails?.name,
                                                                    summary?.financials?.discountReason || summary?.financials?.discountDetails?.reason
                                                                ) || undefined}
                                                                amount={`₹ ${discount.toLocaleString()}`}
                                                                bg="bg-emerald-50/50"
                                                                color="text-emerald-700"
                                                                icon={Tag}
                                                            />
                                                            <SubTotal
                                                                label="After Discount"
                                                                amount={`₹ ${afterDiscount.toLocaleString()}`}
                                                                bg="bg-slate-50"
                                                            />
                                                        </>
                                                    )}

                                                    {/* ── PAYMENT ── */}
                                                    <Divider label="Payment Received" />
                                                    <Row
                                                        label="(−) Advance Paid"
                                                        sub="all recorded payments incl. admission"
                                                        amount={`₹ ${totalAdvance.toLocaleString()}`}
                                                        bg="bg-teal-50/50"
                                                        color="text-teal-700"
                                                        icon={IndianRupee}
                                                    />

                                                    {/* ── FINAL BILL ── */}
                                                    <div className={`rounded-lg px-4 py-2 mt-2 flex justify-between items-center shadow-xl relative overflow-hidden ${overpaid > 0
                                                            ? 'bg-gradient-to-r from-emerald-500 to-teal-500 border border-emerald-400'
                                                            : finalBill === 0
                                                                ? 'bg-gradient-to-r from-teal-500 to-emerald-500 border border-teal-400'
                                                                : 'bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 border border-slate-700'
                                                        }`}>
                                                        {/* Abstract background decorative element */}
                                                        <div className="absolute right-0 top-0 w-32 h-32 bg-white/5 rounded-full blur-2xl -translate-y-1/2 translate-x-1/3 pointer-events-none" />
                                                        
                                                        <div className="relative z-10 flex flex-col justify-center">
                                                            <p className={`text-xs font-black uppercase tracking-[0.2em] ${(overpaid > 0 || finalBill === 0) ? 'text-white/90' : 'text-slate-400'
                                                                }`}>
                                                                {overpaid > 0 ? 'Overpaid — Refund Due' : finalBill === 0 ? '✓ Fully Settled' : 'Final Bill'}
                                                            </p>
                                                            {overpaid > 0 && (
                                                                <p className="text-[10px] font-bold text-white/80 tracking-wide mt-1">Return ₹ {overpaid.toLocaleString()} to patient</p>
                                                            )}
                                                        </div>
                                                        <p className={`text-2xl font-black tracking-tighter relative z-10 ${overpaid > 0 || finalBill === 0 ? 'text-white drop-shadow-md' : 'text-teal-400 drop-shadow-[0_0_15px_rgba(45,212,191,0.2)]'
                                                            }`}>
                                                            <span className="text-lg mr-1 opacity-80">₹</span>{(overpaid > 0 ? overpaid : finalBill).toLocaleString()}
                                                        </p>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })()}

                                    {/* Actions — context-aware: show modification buttons only when unlocked */}
                                    <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-100">
                                        {summary?.isBillLocked ? (
                                            /* ── Locked State: Show Print & Unlock ── */
                                            <>
                                                <button
                                                    onClick={handleOpenLedgerPreview}
                                                    className="px-5 py-3 bg-teal-600 text-white rounded-xl text-[8px] font-black uppercase tracking-widest hover:bg-teal-700 transition-all flex items-center gap-2 shadow-lg shadow-teal-200 h-fit"
                                                >
                                                    <Printer size={14} /> Print Final Bill
                                                </button>
                                                <div className="flex-1 min-w-[50px]" />
                                                <button
                                                    onClick={handleUnlockBill}
                                                    disabled={submitting}
                                                    className="px-4 py-3 bg-amber-50 border border-amber-300 text-amber-700 rounded-xl text-[7px] font-black uppercase tracking-widest hover:bg-amber-100 hover:border-amber-400 transition-all flex items-center gap-1.5 h-fit disabled:opacity-60 disabled:cursor-not-allowed"
                                                >
                                                    <LockOpen size={12} /> Unlock Bill
                                                </button>
                                            </>
                                        ) : (
                                            /* ── Unlocked State: Show modification buttons ── */
                                            <>
                                                {summary?.status !== 'Discharge Initiated' && (
                                                    <button
                                                        onClick={() => { setShowChargeForm(true); setActiveTab('charges'); }}
                                                        className="px-4 py-3 bg-slate-900 text-white rounded-xl text-[8px] font-black uppercase tracking-widest hover:bg-slate-800 transition-all flex items-center gap-1.5 shadow-lg h-fit"
                                                    >
                                                        <Plus size={14} /> Add Charge
                                                    </button>
                                                )}
                                                {!hidePaymentActions && (
                                                    <>
                                                        <button
                                                            onClick={() => {
                                                                setDiscountData({ amount: 0 });
                                                                resetDiscountMeta();
                                                                setShowDiscountForm(true);
                                                            }}
                                                            className="px-4 py-3 bg-white border border-slate-200 text-slate-600 rounded-xl text-[8px] font-black uppercase tracking-widest hover:bg-slate-50 transition-all flex items-center gap-1.5 shadow-sm h-fit"
                                                        >
                                                            <Tag size={14} /> Apply Discount
                                                        </button>
                                                        <div className="flex-1 min-w-[100px]" />
                                                        <button
                                                            onClick={handleLockClick}
                                                            disabled={submitting}
                                                            className="px-4 py-3 bg-slate-900 text-white rounded-xl text-[8px] font-black uppercase tracking-widest hover:bg-slate-800 transition-all flex items-center gap-1.5 shadow-xl shadow-slate-200 h-fit ml-auto"
                                                        >
                                                            <Lock size={14} /> Finalize & Lock
                                                        </button>
                                                    </>
                                                )}
                                            </>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* Charges Tab */}
                            {activeTab === 'charges' && (
                                <div className="space-y-6">
                                    <div className="flex justify-between items-center gap-3">
                                        <h3 className="text-xs font-black uppercase tracking-tight text-slate-700">Detailed Charges</h3>
                                        <div className="flex items-center gap-2">
                                            {!summary?.isBillLocked && summary?.status !== 'Discharge Initiated' && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        detectMergeGroups(summary?.extraCharges?.items || []);
                                                        setShowMergeModal(true);
                                                    }}
                                                    className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-[8px] font-black uppercase tracking-widest flex items-center gap-1.5 transition-all shadow-md"
                                                >
                                                    <ArrowRightLeft size={13} />
                                                    Merge / Unmerge
                                                    {mergeGroups.length > 0 && (
                                                        <span className="w-4 h-4 rounded-full bg-rose-500 text-white text-[7px] font-black flex items-center justify-center shadow-sm animate-pulse ml-0.5">
                                                            {mergeGroups.length}
                                                        </span>
                                                    )}
                                                </button>
                                            )}
                                            {!summary?.isBillLocked && !showChargeForm && summary?.status !== 'Discharge Initiated' && (
                                                <button
                                                    onClick={() => setShowChargeForm(true)}
                                                    className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[8px] font-black uppercase tracking-widest flex items-center gap-2 transition-all shadow-md"
                                                >
                                                    <Plus size={14} /> New Charge
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {showChargeForm && (
                                        <div className="p-3.5 sm:p-4 bg-slate-50 rounded-2xl border border-slate-200 animate-in slide-in-from-top-4 duration-300">
                                            <form onSubmit={handleAddCharge} className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-12 gap-2.5 items-end">
                                                <div className="space-y-1 col-span-2 sm:col-span-1 lg:col-span-2">
                                                    <div className="flex items-center justify-between gap-1 px-1">
                                                        <label className="text-[8px] font-black text-slate-400 uppercase tracking-wider">Category</label>
                                                        <button 
                                                            type="button" 
                                                            onClick={() => setShowCategoryManager(true)}
                                                            className="text-[8px] font-bold text-teal-600 hover:text-teal-700 uppercase"
                                                        >
                                                            Manage
                                                        </button>
                                                    </div>
                                                    <select
                                                        value={chargeData.category}
                                                        onChange={(e) => setChargeData(prev => ({ ...prev, category: e.target.value }))}
                                                        className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-[10px] font-bold outline-none focus:ring-2 focus:ring-teal-500/20"
                                                    >
                                                        <option>Nursing</option>
                                                        <option>Consultation Charges</option>
                                                        <option>OT</option>
                                                        <option>Pharmacy</option>
                                                        <option>Consumables</option>
                                                        <option>Investigation Charges</option>
                                                        <option>Misc</option>
                                                        <option>Monitor Charges</option>
                                                        <option>Dmo (duty Doctor)</option>
                                                        <option>Ward Charges</option>
                                                        {customCategories.map(cat => (
                                                            <option key={cat._id} value={cat.name}>{cat.name}</option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <div className="space-y-1 col-span-2 sm:col-span-2 lg:col-span-3">
                                                    <label className="text-[8px] font-black text-slate-400 uppercase tracking-wider px-1 block">Description</label>
                                                    <input
                                                        required
                                                        value={chargeData.description}
                                                        onChange={(e) => setChargeData(prev => ({ ...prev, description: e.target.value }))}
                                                        className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-[10px] font-bold outline-none focus:ring-2 focus:ring-teal-500/20"
                                                        placeholder="E.G. Consult, etc."
                                                    />
                                                </div>
                                                <div className="space-y-1 col-span-1 sm:col-span-1 lg:col-span-2">
                                                    <label className="text-[8px] font-black text-slate-400 uppercase tracking-wider px-1 block whitespace-nowrap">Rate (₹)</label>
                                                    <input
                                                        required
                                                        type="number"
                                                        min="0"
                                                        value={chargeData.amount || ''}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onKeyDown={(e) => { if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault(); }}
                                                        onChange={(e) => setChargeData(prev => ({ ...prev, amount: Math.max(0, Number(e.target.value)) }))}
                                                        className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-[10px] font-bold outline-none focus:ring-2 focus:ring-teal-500/20"
                                                        placeholder="0"
                                                    />
                                                </div>
                                                <div className="space-y-1 col-span-1 sm:col-span-1 lg:col-span-2">
                                                    <label className="text-[8px] font-black text-slate-400 uppercase tracking-wider px-1 block whitespace-nowrap">Qty / Days</label>
                                                    <input
                                                        required
                                                        type="number"
                                                        min="1"
                                                        step="any"
                                                        value={chargeData.quantity || ''}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onKeyDown={(e) => { if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault(); }}
                                                        onChange={(e) => setChargeData(prev => ({ ...prev, quantity: Math.max(1, Number(e.target.value)) }))}
                                                        className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-[10px] font-bold outline-none focus:ring-2 focus:ring-teal-500/20"
                                                        placeholder="1"
                                                    />
                                                </div>
                                                <div className="space-y-1 col-span-1 sm:col-span-1 lg:col-span-2">
                                                    <label className="text-[8px] font-black text-teal-700 uppercase tracking-wider px-1 block whitespace-nowrap">Total (₹)</label>
                                                    <div className="w-full px-2.5 py-2 bg-teal-50/80 border border-teal-200 rounded-lg text-[11px] font-black text-teal-900 truncate">
                                                        ₹ {((Number(chargeData.amount) || 0) * (Number(chargeData.quantity) || 1)).toLocaleString()}
                                                    </div>
                                                </div>
                                                <div className="space-y-1 col-span-1 sm:col-span-1 lg:col-span-1 pb-[1px]">
                                                    <div className="flex gap-1.5 w-full">
                                                        <button
                                                            type="submit"
                                                            disabled={submitting}
                                                            className="flex-1 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-[9px] font-black uppercase tracking-wider transition-all disabled:opacity-50 shadow-sm flex items-center justify-center gap-1"
                                                            title="Add charge"
                                                        >
                                                            <Check size={12} />
                                                            <span>Add</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setShowChargeForm(false)}
                                                            className="p-2 bg-slate-200 hover:bg-slate-300 text-slate-600 rounded-lg transition-all"
                                                            title="Cancel"
                                                        >
                                                            <X size={12} />
                                                        </button>
                                                    </div>
                                                </div>
                                            </form>
                                        </div>
                                    )}

                                    {/* Bed Items */}
                                    <div className="space-y-3">
                                        <div className="flex justify-between items-center ml-1">
                                            <p className="text-[8px] font-black text-slate-400 uppercase tracking-widest">Bed Occupancy</p>
                                            {summary?.isBillLocked && summary?.billLockedAt && (
                                                <span className="text-[7px] font-black text-amber-600 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded uppercase">
                                                    Bed Charges Frozen at {format(new Date(summary.billLockedAt), 'dd MMM yyyy, hh:mm a')}
                                                </span>
                                            )}
                                        </div>
                                        {summary?.bedCharges?.items.map((item: any, i: number) => (
                                            <div key={i} className="p-4 bg-white border border-slate-100 rounded-2xl flex justify-between items-center group transition-all hover:shadow-sm">
                                                <div className="flex items-center gap-5">
                                                    <div className="w-12 h-12 bg-slate-900 text-white rounded-2xl flex items-center justify-center shadow-md"><BedIcon size={24} /></div>
                                                    <div className="flex-1">
                                                        <p className="text-xs font-black text-slate-900 uppercase">{item.bedId || "Unknown Bed"} • {item.type}</p>
                                                        {editingBedChargeId === item.occupancyId && item.occupancyId ? (
                                                            <div className="flex items-center gap-2 mt-2">
                                                                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">₹</span>
                                                                <input
                                                                    type="number"
                                                                    min={0}
                                                                    value={editBedRate === 0 ? '' : editBedRate}
                                                                    onChange={e => setEditBedRate(e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)))}
                                                                    onWheel={(e) => e.currentTarget.blur()}
                                                                    onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }}
                                                                    className="text-xs font-bold bg-slate-50 border border-slate-200 rounded-md px-2 py-1 outline-none w-24 text-right"
                                                                />
                                                                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">/day</span>
                                                            </div>
                                                        ) : (
                                                            <p className="text-[9px] font-bold text-slate-400 mt-1 uppercase tracking-widest">{item.readableDuration || (item.days < 1 ? `${Math.round(item.days * 24)}h` : Math.floor(item.days) === 1 ? '1 Day' : `${Math.floor(item.days)} Days`)} @ ₹ {item.rate}/day</p>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-4">
                                                    {editingBedChargeId === item.occupancyId && item.occupancyId ? (
                                                        <div className="flex gap-1.5">
                                                            <button 
                                                                onClick={() => handleUpdateBedCharge(item.occupancyId)}
                                                                disabled={submitting}
                                                                className="px-2.5 py-1.5 bg-teal-50 text-teal-600 rounded flex items-center gap-1 text-[8px] font-black uppercase disabled:opacity-50"
                                                            >
                                                                <CheckCircle2 size={12} /> Save
                                                            </button>
                                                            <button 
                                                                onClick={() => setEditingBedChargeId(null)}
                                                                className="p-1.5 bg-slate-100 text-slate-500 rounded"
                                                            >
                                                                <X size={12} />
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <>
                                                            <p className="text-sm font-black text-slate-900">₹ {item.charge.toLocaleString()}</p>
                                                            {!summary?.isBillLocked && summary?.status !== 'Discharge Initiated' && item.occupancyId && (
                                                                <button
                                                                    onClick={() => {
                                                                        setEditingBedChargeId(item.occupancyId);
                                                                        setEditBedRate(item.rate);
                                                                    }}
                                                                    className="opacity-0 group-hover:opacity-100 p-1.5 text-slate-400 hover:text-teal-600 bg-slate-50 hover:bg-teal-50 rounded-lg transition-all"
                                                                    title="Edit Bed Rate"
                                                                >
                                                                    <Tag size={14} />
                                                                </button>
                                                            )}
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    {/* Extra Items */}
                                    <div className="space-y-3">
                                        <p className="text-[8px] font-black text-slate-400 uppercase tracking-widest ml-1">Extra Services</p>
                                        {summary?.extraCharges?.items.length === 0 ? (
                                            <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                                                <p className="text-[8px] font-bold text-slate-400 uppercase tracking-widest">No extra charges recorded</p>
                                            </div>
                                        ) : (
                                            summary?.extraCharges?.items.map((item: any, i: number) => (
                                                editingChargeId === item._id ? (
                                                    <div key={item._id || i} className="p-3.5 sm:p-4 bg-slate-50 rounded-2xl border-2 border-teal-500/30 animate-in slide-in-from-top-2 duration-200 shadow-sm">
                                                        <form onSubmit={(e) => { e.preventDefault(); handleUpdateCharge(item._id); }} className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-12 gap-2.5 items-end">
                                                            <div className="space-y-1 col-span-2 sm:col-span-1 lg:col-span-2">
                                                                <div className="flex items-center justify-between gap-1 px-1">
                                                                    <label className="text-[8px] font-black text-slate-400 uppercase tracking-wider">Category</label>
                                                                    <button 
                                                                        type="button" 
                                                                        onClick={() => setShowCategoryManager(true)}
                                                                        className="text-[8px] font-bold text-teal-600 hover:text-teal-700 uppercase"
                                                                    >
                                                                        Manage
                                                                    </button>
                                                                </div>
                                                                <select
                                                                    value={editChargeData.category}
                                                                    onChange={(e) => setEditChargeData(prev => ({ ...prev, category: e.target.value }))}
                                                                    className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-[10px] font-bold outline-none focus:ring-2 focus:ring-teal-500/20"
                                                                >
                                                                    <option>Nursing</option>
                                                                    <option>Consultation Charges</option>
                                                                    <option>OT</option>
                                                                    <option>Pharmacy</option>
                                                                    <option>Consumables</option>
                                                                    <option>Investigation Charges</option>
                                                                    <option>Misc</option>
                                                                    <option>Monitor Charges</option>
                                                                    <option>Dmo (duty Doctor)</option>
                                                                    <option>Ward Charges</option>
                                                                    {customCategories.map(cat => (
                                                                        <option key={cat._id} value={cat.name}>{cat.name}</option>
                                                                    ))}
                                                                </select>
                                                            </div>
                                                            <div className="space-y-1 col-span-2 sm:col-span-2 lg:col-span-3">
                                                                <label className="text-[8px] font-black text-slate-400 uppercase tracking-wider px-1 block">Description</label>
                                                                <input
                                                                    required
                                                                    value={editChargeData.description}
                                                                    onChange={(e) => setEditChargeData(prev => ({ ...prev, description: e.target.value }))}
                                                                    className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-[10px] font-bold outline-none focus:ring-2 focus:ring-teal-500/20"
                                                                    placeholder="E.G. Consult, etc."
                                                                />
                                                            </div>
                                                            <div className="space-y-1 col-span-1 sm:col-span-1 lg:col-span-2">
                                                                <label className="text-[8px] font-black text-slate-400 uppercase tracking-wider px-1 block whitespace-nowrap">Rate (₹)</label>
                                                                <input
                                                                    required
                                                                    type="number"
                                                                    min="0"
                                                                    value={editChargeData.amount === 0 ? '' : editChargeData.amount}
                                                                    onWheel={(e) => e.currentTarget.blur()}
                                                                    onKeyDown={(e) => { if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault(); }}
                                                                    onChange={(e) => setEditChargeData(prev => ({ ...prev, amount: Math.max(0, Number(e.target.value)) }))}
                                                                    className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-[10px] font-bold outline-none focus:ring-2 focus:ring-teal-500/20"
                                                                    placeholder="0"
                                                                />
                                                            </div>
                                                            <div className="space-y-1 col-span-1 sm:col-span-1 lg:col-span-2">
                                                                <label className="text-[8px] font-black text-slate-400 uppercase tracking-wider px-1 block whitespace-nowrap">Qty / Days</label>
                                                                <input
                                                                    required
                                                                    type="number"
                                                                    min="1"
                                                                    step="any"
                                                                    value={editChargeData.quantity === 0 ? '' : editChargeData.quantity}
                                                                    onWheel={(e) => e.currentTarget.blur()}
                                                                    onKeyDown={(e) => { if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault(); }}
                                                                    onChange={(e) => setEditChargeData(prev => ({ ...prev, quantity: Math.max(1, Number(e.target.value)) }))}
                                                                    className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-[10px] font-bold outline-none focus:ring-2 focus:ring-teal-500/20"
                                                                    placeholder="1"
                                                                />
                                                            </div>
                                                            <div className="space-y-1 col-span-1 sm:col-span-1 lg:col-span-2">
                                                                <label className="text-[8px] font-black text-teal-700 uppercase tracking-wider px-1 block whitespace-nowrap">Total (₹)</label>
                                                                <div className="w-full px-2.5 py-2 bg-teal-50/80 border border-teal-200 rounded-lg text-[11px] font-black text-teal-900 truncate">
                                                                    ₹ {((Number(editChargeData.amount) || 0) * (Number(editChargeData.quantity) || 1)).toLocaleString()}
                                                                </div>
                                                            </div>
                                                            <div className="space-y-1 col-span-1 sm:col-span-1 lg:col-span-1 pb-[1px]">
                                                                <div className="flex gap-1.5 w-full">
                                                                    <button
                                                                        type="submit"
                                                                        disabled={submitting}
                                                                        className="flex-1 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-[9px] font-black uppercase tracking-wider transition-all disabled:opacity-50 shadow-sm flex items-center justify-center gap-1"
                                                                        title="Save charge"
                                                                    >
                                                                        <Check size={12} />
                                                                        <span>Save</span>
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setEditingChargeId(null)}
                                                                        className="p-2 bg-slate-200 hover:bg-slate-300 text-slate-600 rounded-lg transition-all"
                                                                        title="Cancel"
                                                                    >
                                                                        <X size={12} />
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        </form>
                                                    </div>
                                                ) : (
                                                    <div key={item._id || i} className="p-3.5 sm:p-4 bg-white border border-slate-100 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 group transition-all hover:shadow-sm">
                                                        <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
                                                            <div className={`w-10 h-10 rounded-[14px] flex items-center justify-center shadow-sm shrink-0 ${item.status === 'Reversed' ? 'bg-slate-100 text-slate-400' : 'bg-teal-50 text-teal-600'}`}>
                                                                <Tag size={18} />
                                                            </div>
                                                            <div className="flex-1 min-w-0">
                                                                <div className="flex flex-wrap items-center gap-2">
                                                                    <p className="text-xs font-black text-slate-900 uppercase break-words">{item.description}</p>
                                                                    <span className="px-2 py-0.5 bg-slate-100 text-slate-500 rounded-md text-[7px] font-black uppercase tracking-wider shrink-0">{item.category}</span>
                                                                    {(item.category === 'Pharmacy' || item.isPharmaOrder) && (
                                                                        (item.prescriptionSource === 'DOCTOR_DIGITAL' || (item.notes && item.notes.includes('PHARMA-')) || (item.description && item.description.includes('PHARMA-')) || item.description?.toLowerCase().includes('order')) ? (
                                                                            <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200/60 rounded-md text-[7px] font-black uppercase tracking-wider shrink-0 flex items-center gap-1">
                                                                                🩺 Doctor Prescription
                                                                            </span>
                                                                        ) : (
                                                                            <span className="px-2 py-0.5 bg-amber-50 text-amber-700 border border-amber-200/60 rounded-md text-[7px] font-black uppercase tracking-wider shrink-0 flex items-center gap-1">
                                                                                📝 Direct Pharmacy (Paper Slip)
                                                                            </span>
                                                                        )
                                                                    )}
                                                                    {isChargeMergedOrConsolidated(item) && (
                                                                        <span className="px-2 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded-md text-[7px] font-black uppercase tracking-wider flex items-center gap-1 shrink-0">
                                                                            <ArrowRightLeft size={8} /> Merged {item.mergedFrom?.length ? `(${item.mergedFrom.length})` : ''}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <p className="text-[9px] font-bold text-slate-400 mt-1 uppercase tracking-widest">{format(new Date(item.date), 'dd MMM yyyy, hh:mm a')}</p>
                                                            </div>
                                                        </div>
                                                        <div className="flex flex-col sm:items-end gap-1.5 shrink-0 self-end sm:self-auto">
                                                            <div className="flex items-center gap-2">
                                                                {!summary?.isBillLocked && item.status !== 'Reversed' && (
                                                                    <>
                                                                        {isChargeMergedOrConsolidated(item) && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => handleUnmergeCharge(item._id)}
                                                                                disabled={unmergingChargeId === item._id}
                                                                                className="text-[9px] font-bold text-amber-700 uppercase tracking-widest px-2 py-1 bg-amber-50 border border-amber-200 rounded-md hover:bg-amber-100 transition-colors disabled:opacity-50 flex items-center gap-1"
                                                                                title="Unmerge back into original separate charges"
                                                                            >
                                                                                <ArrowRightLeft size={10} />
                                                                                {unmergingChargeId === item._id ? 'Unmerging...' : 'Unmerge'}
                                                                            </button>
                                                                        )}
                                                                        <button 
                                                                            onClick={() => {
                                                                                let cleanDesc = item.description || '';
                                                                                let parsedQty = item.quantity || 1;
                                                                                let parsedAmount = Number(item.amount || 0);

                                                                                const qtyMatch = cleanDesc.match(/\((?:Qty\/Days|Qty|Days):\s*([0-9.]+)\)/i);
                                                                                if (qtyMatch) {
                                                                                    const q = parseFloat(qtyMatch[1]);
                                                                                    if (!isNaN(q) && q > 0) {
                                                                                        parsedQty = q;
                                                                                        cleanDesc = cleanDesc.replace(/\s*\((?:Qty\/Days|Qty|Days):\s*[0-9.]+\)/i, '').trim();
                                                                                        parsedAmount = parsedAmount / q;
                                                                                    }
                                                                                }

                                                                                setEditingChargeId(item._id);
                                                                                setEditChargeData({
                                                                                    category: item.category || 'Nursing',
                                                                                    description: cleanDesc,
                                                                                    amount: Math.round(parsedAmount * 100) / 100,
                                                                                    quantity: parsedQty
                                                                                });
                                                                            }}
                                                                            className="text-[9px] font-bold text-slate-500 uppercase tracking-widest px-2 py-1 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100"
                                                                        >
                                                                            Edit
                                                                        </button>
                                                                        <button
                                                                            onClick={() => handleDeleteCharge(item._id)}
                                                                            disabled={deletingChargeId === item._id}
                                                                            className="text-[9px] font-bold text-rose-500 uppercase tracking-widest px-2 py-1 bg-rose-50 border border-rose-100 rounded-md hover:bg-rose-100 transition-colors disabled:opacity-50"
                                                                        >
                                                                            {deletingChargeId === item._id ? 'Deleting...' : 'Delete'}
                                                                        </button>
                                                                    </>
                                                                )}
                                                            </div>
                                                            {(() => {
                                                                let cleanDesc = item.description || '';
                                                                let parsedQty = item.quantity || 1;
                                                                const qtyMatch = cleanDesc.match(/\((?:Qty\/Days|Qty|Days):\s*([0-9.]+)\)/i);
                                                                if (qtyMatch) {
                                                                    const q = parseFloat(qtyMatch[1]);
                                                                    if (!isNaN(q) && q > 0) parsedQty = q;
                                                                }
                                                                const totalAmt = Number(item.amount || 0);
                                                                const unitRate = parsedQty > 0 ? (totalAmt / parsedQty) : totalAmt;

                                                                return (
                                                                    <div className="flex items-center gap-3 bg-slate-50/90 px-3 py-1.5 rounded-xl border border-slate-100 shadow-2xs">
                                                                        <div className="text-right">
                                                                            <span className="text-[7px] font-black text-slate-400 uppercase tracking-widest block leading-none mb-0.5">Rate</span>
                                                                            <span className="text-[11px] font-bold text-slate-600 leading-none">₹ {Math.round(unitRate).toLocaleString()}</span>
                                                                        </div>
                                                                        <div className="text-center px-2 py-0.5 bg-white border border-slate-200 rounded-md">
                                                                            <span className="text-[7px] font-black text-slate-400 uppercase tracking-widest block leading-none mb-0.5">Qty/Days</span>
                                                                            <span className="text-[11px] font-black text-slate-800 leading-none">{parsedQty}</span>
                                                                        </div>
                                                                        <div className="text-right min-w-[75px]">
                                                                            <span className="text-[7px] font-black text-teal-600 uppercase tracking-widest block leading-none mb-0.5">Total Amount</span>
                                                                            <span className={`text-xs font-black ${item.status === 'Reversed' ? 'text-slate-300 line-through' : 'text-slate-900'} leading-none`}>
                                                                                ₹ {totalAmt.toLocaleString()}
                                                                            </span>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })()}
                                                            {item.status === 'Reversed' && <p className="text-[6px] font-black text-rose-500 uppercase tracking-widest mt-0.5">Reversed</p>}
                                                        </div>
                                                    </div>
                                                )
                                            ))
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* Advances Tab */}
                            {activeTab === 'advances' && (
                                <div className="space-y-6">
                                    <div className="flex justify-between items-center">
                                        <h3 className="text-xs font-black uppercase tracking-tight text-slate-700">Payment History</h3>
                                        {!summary?.isBillLocked && !showAdvanceForm && (
                                            <button
                                                onClick={() => {
                                                    setShowAdvanceForm(true);
                                                    if (summary?.financials?.balance > 0) {
                                                        setAdvanceData(prev => ({ ...prev, amount: Math.round(summary.financials.balance) }));
                                                    }
                                                }}
                                                className="px-4 py-2 bg-teal-600 text-white rounded-xl text-[8px] font-black uppercase tracking-widest flex items-center gap-2"
                                            >
                                                <Plus size={14} /> Record Payment
                                            </button>
                                        )}
                                    </div>

                                    {showAdvanceForm && (
                                        <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 animate-in slide-in-from-top-4 duration-300">
                                            <form onSubmit={handleAddAdvance} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                                                <div className="space-y-1.5 md:col-span-3">
                                                    <label className="text-[7px] font-black text-slate-400 uppercase tracking-widest ml-1">Type</label>
                                                    <select
                                                        value={advanceData.transactionType}
                                                        onChange={(e) => setAdvanceData(prev => ({ ...prev, transactionType: e.target.value }))}
                                                        className={`w-full px-3 py-2.5 border border-slate-100 rounded-lg text-[9px] font-bold outline-none focus:ring-2 focus:ring-teal-500/20 ${advanceData.transactionType === 'Refund' ? 'bg-rose-50 text-rose-600 border-rose-100' : advanceData.transactionType === 'Settlement' ? 'bg-blue-50 text-blue-600 border-blue-100' : 'bg-white'}`}
                                                    >
                                                        <option value="Advance">Advance Deposit</option>
                                                        <option value="Interim Payment">Interim Payment (Partial)</option>
                                                        <option value="Settlement">Final Settlement</option>
                                                        <option value="Due Recovery">Due Recovery</option>
                                                        <option value="Refund">Refund</option>
                                                    </select>
                                                </div>
                                                <div className="space-y-1.5 md:col-span-2">
                                                    <label className="text-[7px] font-black text-slate-400 uppercase tracking-widest ml-1">Mode</label>
                                                    <select
                                                        value={advanceData.mode}
                                                        onChange={(e) => setAdvanceData(prev => ({ ...prev, mode: e.target.value }))}
                                                        className="w-full px-3 py-2.5 bg-white border border-slate-100 rounded-lg text-[9px] font-bold outline-none focus:ring-2 focus:ring-teal-500/20"
                                                    >
                                                        <option value="Cash">Cash</option>
                                                        <option value="Card">Card</option>
                                                        <option value="Bank Transfer">Bank Transfer</option>
                                                        <option value="Cheque">Cheque</option>
                                                        <option value="Digital Wallet">Digital Wallet (UPI, Apple Pay)</option>
                                                        <option value="Insurance">Insurance / TPA</option>
                                                        <option value="Corporate/Sponsor">Corporate / Sponsor</option>
                                                    </select>
                                                </div>
                                                <div className="space-y-1.5 md:col-span-3">
                                                    <label className="text-[7px] font-black text-slate-400 uppercase tracking-widest ml-1">Ref ID</label>
                                                    <input
                                                        value={advanceData.reference}
                                                        onChange={(e) => setAdvanceData(prev => ({ ...prev, reference: e.target.value }))}
                                                        className="w-full px-3 py-2.5 bg-white border border-slate-100 rounded-lg text-[9px] font-bold outline-none focus:ring-2 focus:ring-teal-500/20"
                                                        placeholder="Optional"
                                                    />
                                                </div>
                                                <div className="space-y-1.5 md:col-span-4">
                                                    <label className="flex justify-between items-center text-[7px] font-black uppercase tracking-widest ml-1 pr-1">
                                                        <span className="text-slate-400">Amount (₹)</span>
                                                        <span className={summary?.financials?.balance > 0 ? "text-rose-500" : summary?.financials?.balance < 0 ? "text-emerald-500" : "text-slate-400"}>
                                                            {summary?.financials?.balance > 0 ? `Pending: ₹${Math.round(summary.financials.balance).toLocaleString()}` : summary?.financials?.balance < 0 ? `Overpaid: ₹${Math.round(Math.abs(summary.financials.balance)).toLocaleString()}` : "Settled"}
                                                        </span>
                                                    </label>
                                                    <div className="flex gap-1.5">
                                                        <input
                                                            required
                                                            type="number"
                                                            value={advanceData.amount}
                                                            onChange={(e) => setAdvanceData(prev => ({ ...prev, amount: Number(e.target.value) }))}
                                                            className="flex-1 min-w-[60px] px-3 py-2.5 bg-white border border-slate-100 rounded-lg text-[9px] font-bold outline-none focus:ring-2 focus:ring-teal-500/20"
                                                        />
                                                        <button
                                                            disabled={submitting}
                                                            className={`px-4 py-2.5 rounded-lg text-[7px] font-black uppercase transition-all disabled:opacity-50 text-white ${advanceData.transactionType === 'Refund' ? 'bg-rose-600' : 'bg-teal-600'}`}
                                                        >
                                                            {advanceData.transactionType === 'Refund' ? 'Refund' : 'Pay'}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setShowAdvanceForm(false)}
                                                            className="p-2.5 bg-slate-200 text-slate-500 rounded-lg"
                                                        >
                                                            <X size={12} />
                                                        </button>
                                                    </div>
                                                </div>
                                            </form>
                                        </div>
                                    )}

                                    <div className="space-y-4">
                                        {summary?.advances?.length === 0 ? (
                                            <div className="p-12 text-center bg-slate-50 rounded-[32px] border border-dashed border-slate-200">
                                                <ArrowDownCircle size={40} className="text-slate-200 mx-auto mb-4" />
                                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">No financial transactions yet</p>
                                            </div>
                                        ) : (
                                            <>
                                                <div className="bg-emerald-50 rounded-2xl p-6 border border-emerald-100 flex items-center gap-4">
                                                    <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center text-emerald-600 shadow-sm">
                                                        <Info size={24} />
                                                    </div>
                                                    <div>
                                                        <p className="text-[10px] font-black text-emerald-800 uppercase tracking-widest">Payment Summary</p>
                                                        <p className="text-xs font-bold text-emerald-700 mt-1">Total advance of ₹ {summary?.financials?.totalAdvance.toLocaleString()} recorded across all transactions.</p>
                                                    </div>
                                                </div>
                                                {summary?.advances?.map((adv: any, i: number) => (
                                                    <div key={i} className="p-4 bg-white border border-slate-100 rounded-2xl flex justify-between items-center group shadow-sm transition-all hover:shadow-md">
                                                        <div className="flex items-center gap-4">
                                                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shadow-sm ${adv.transactionType === 'Refund' ? 'bg-rose-50 text-rose-600' : adv.transactionType === 'Settlement' || adv.transactionType === 'Due Recovery' ? 'bg-blue-50 text-blue-600' : 'bg-emerald-50 text-emerald-600'}`}>
                                                                {adv.transactionType === 'Refund' ? <ArrowUpCircle size={18} /> : adv.transactionType === 'Settlement' || adv.transactionType === 'Due Recovery' ? <CheckCircle2 size={18} /> : <ArrowDownCircle size={18} />}
                                                            </div>
                                                            <div>
                                                                <div className="flex items-center gap-2">
                                                                    <p className="text-[10px] font-black text-slate-900 uppercase">
                                                                        {adv.transactionType === 'Refund' ? 'Refund Issued' : adv.transactionType === 'Settlement' ? 'Final Settlement' : adv.transactionType === 'Due Recovery' ? 'Due Recovery' : adv.transactionType === 'Interim Payment' ? 'Interim Payment' : 'Advance Deposit'}
                                                                    </p>
                                                                    <span className="px-1.5 py-0.5 bg-slate-100 text-slate-500 rounded-md text-[6px] font-black uppercase">{adv.mode}</span>
                                                                </div>
                                                                <p className="text-[8px] font-bold text-slate-400 mt-1 uppercase tracking-widest">
                                                                    {format(new Date(adv.date), 'dd MMM yyyy, hh:mm a')} • {adv.reference || 'No Ref'}
                                                                </p>
                                                            </div>
                                                        </div>
                                                        <div className="flex items-center gap-6">
                                                            <div className="text-right">
                                                                <p className={`font-black ${adv.transactionType === 'Refund' ? 'text-rose-600' : adv.transactionType === 'Settlement' || adv.transactionType === 'Due Recovery' ? 'text-blue-600' : 'text-emerald-600'}`}>
                                                                    {adv.transactionType === 'Refund' ? '-' : '+'}₹ {adv.amount.toLocaleString()}
                                                                </p>
                                                                <p className="text-[6px] font-black text-slate-400 uppercase tracking-widest mt-0.5">Processed</p>
                                                            </div>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenPaymentPreview(adv)}
                                                                title="Print Receipt Slip"
                                                                className="w-10 h-10 flex items-center justify-center rounded-xl bg-slate-50 text-slate-400 border border-slate-100 hover:bg-teal-50 hover:text-teal-600 hover:border-teal-200 transition-all shadow-sm"
                                                            >
                                                                <Printer size={16} />
                                                            </button>
                                                        </div>
                                                    </div>
                                                ))}
                                            </>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* Footer Section (Locked status if applicable) */}
                {summary?.isBillLocked && (
                    <div className="p-4 bg-slate-900 border-t border-slate-800 flex items-center gap-3">
                        <div className="w-8 h-8 bg-teal-500/20 rounded-lg flex items-center justify-center shrink-0">
                            <Lock size={14} className="text-teal-400" />
                        </div>
                        <div>
                            <p className="text-[9px] font-black text-white uppercase tracking-widest">Finalized Statement</p>
                            <p className="text-[7px] font-bold text-slate-400 uppercase mt-0.5">This bill has been locked for settlement. No further modifications are permitted.</p>
                        </div>
                    </div>
                )}
            </div>

            {/* ── Merge Similar Charges Modal ─────────────────────────────────── */}
            {showMergeModal && (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[120] flex items-center justify-center p-4 animate-in fade-in duration-200">
                    <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-100 overflow-hidden flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-200">
                        {/* Header */}
                        <div className="px-5 py-4 bg-amber-500 flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 bg-white/20 rounded-xl flex items-center justify-center">
                                    <ArrowRightLeft size={18} className="text-white" />
                                </div>
                                <div>
                                    <h3 className="text-sm font-black text-white uppercase tracking-wider">Merge / Unmerge Charges</h3>
                                    <p className="text-[9px] text-amber-100 font-medium">Consolidate multiple duplicate charges or revert previously merged charges</p>
                                </div>
                            </div>
                            <button
                                onClick={() => setShowMergeModal(false)}
                                disabled={isMerging || !!unmergingChargeId}
                                className="w-8 h-8 rounded-xl bg-white/20 hover:bg-white/30 flex items-center justify-center text-white transition-colors disabled:opacity-50"
                            >
                                <X size={16} />
                            </button>
                        </div>

                        {/* Content */}
                        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/50">
                            {/* Groups ready to merge */}
                            {mergeGroups.length > 0 && (
                                <div className="space-y-3">
                                    <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest ml-1">
                                        Detected Duplicate Groups ({mergeGroups.length})
                                    </p>
                                    {mergeGroups.map((group, gi) => (
                                        <div key={gi} className="bg-white rounded-xl border border-slate-100 shadow-sm overflow-hidden">
                                            {/* Group header */}
                                            <div className="px-4 py-3 bg-amber-50 border-b border-amber-100 flex items-center justify-between">
                                                <div>
                                                    <p className="text-[9px] font-black text-amber-700 uppercase tracking-widest">Group {gi + 1}</p>
                                                    <p className="text-xs font-black text-slate-900 mt-0.5">{group.baseName}</p>
                                                </div>
                                                <span className="px-2 py-0.5 bg-amber-500 text-white text-[7px] font-black rounded-full uppercase tracking-widest">
                                                    {group.items.length} charges
                                                </span>
                                            </div>

                                            {/* Individual charges */}
                                            <div className="divide-y divide-slate-50">
                                                {group.items.map((item: any, ii: number) => (
                                                    <div key={ii} className="px-4 py-2.5 flex items-center justify-between">
                                                        <div>
                                                            <p className="text-[9px] font-bold text-slate-700">{item.description}</p>
                                                            <span className="text-[7px] font-black text-slate-400 uppercase">{item.category}</span>
                                                        </div>
                                                        <p className="text-[11px] font-black text-slate-900">₹ {Number(item.amount || 0).toLocaleString()}</p>
                                                    </div>
                                                ))}
                                            </div>

                                            {/* Merged preview */}
                                            <div className="px-4 py-3 bg-teal-50 border-t-2 border-teal-200 flex items-center justify-between">
                                                <div>
                                                    <p className="text-[7px] font-black text-teal-600 uppercase tracking-widest mb-0.5">Merged Into →</p>
                                                    <p className="text-[10px] font-black text-teal-900">{group.mergedDesc}</p>
                                                </div>
                                                <div className="flex items-center gap-3">
                                                    <p className="text-sm font-black text-teal-700">₹ {group.totalAmount.toLocaleString()}</p>
                                                    <button
                                                        onClick={() => handleMergeGroup(group)}
                                                        disabled={isMerging}
                                                        className="px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-[8px] font-black uppercase tracking-widest transition-all disabled:opacity-50"
                                                    >
                                                        {isMerging ? '...' : 'Merge'}
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* Previously Merged Charges (Unmerge Section) */}
                            {(() => {
                                const mergedList = (summary?.extraCharges?.items || []).filter((i: any) => isChargeMergedOrConsolidated(i) && i.status !== 'Reversed');
                                if (mergedList.length === 0) return null;
                                return (
                                    <div className="space-y-3 pt-2">
                                        <div className="flex items-center justify-between ml-1">
                                            <p className="text-[9px] font-black text-amber-700 uppercase tracking-widest">
                                                Previously Merged Charges ({mergedList.length})
                                            </p>
                                            <span className="text-[7px] text-slate-400 font-bold uppercase">Click unmerge to restore original items</span>
                                        </div>
                                        <div className="space-y-2">
                                            {mergedList.map((mc: any, mi: number) => (
                                                <div key={mi} className="bg-white rounded-xl border border-amber-200/70 p-3 shadow-2xs flex items-center justify-between gap-3">
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex items-center gap-2">
                                                            <span className="px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded text-[7px] font-black uppercase shrink-0">Merged</span>
                                                            <p className="text-xs font-black text-slate-900 truncate">{mc.description}</p>
                                                        </div>
                                                        <p className="text-[8px] text-slate-400 mt-1 font-bold">
                                                            Consolidated from {mc.mergedFrom?.length || 'multiple'} original charges • ₹ {Number(mc.amount || 0).toLocaleString()}
                                                        </p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleUnmergeCharge(mc._id)}
                                                        disabled={unmergingChargeId === mc._id}
                                                        className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-lg text-[8px] font-black uppercase tracking-widest transition-all disabled:opacity-50 flex items-center gap-1 shrink-0"
                                                    >
                                                        <ArrowRightLeft size={10} />
                                                        {unmergingChargeId === mc._id ? 'Unmerging...' : 'Unmerge'}
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                );
                            })()}

                            {mergeGroups.length === 0 && !(summary?.extraCharges?.items || []).some((i: any) => isChargeMergedOrConsolidated(i) && i.status !== 'Reversed') && (
                                <div className="p-8 text-center bg-white rounded-xl border border-dashed border-slate-200">
                                    <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">No duplicate charges detected</p>
                                </div>
                            )}
                        </div>

                        {/* Footer */}
                        <div className="px-5 py-4 bg-white border-t border-slate-100 flex items-center justify-between gap-3">
                            <button
                                onClick={() => setShowMergeModal(false)}
                                disabled={isMerging}
                                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-[9px] font-black uppercase tracking-widest transition-all disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            {mergeGroups.length > 1 && (
                                <button
                                    onClick={handleMergeAll}
                                    disabled={isMerging}
                                    className="flex-1 py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-[9px] font-black uppercase tracking-widest transition-all shadow-md shadow-amber-100 disabled:opacity-50 flex items-center justify-center gap-2"
                                >
                                    <ArrowRightLeft size={14} />
                                    {isMerging ? 'Merging...' : `Merge All ${mergeGroups.length} Groups`}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Sub-modals */}
            {
                showDiscountForm && (
                    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[110] flex items-center justify-center p-4 animate-in fade-in duration-300">
                        <div className="bg-white w-full max-w-sm rounded-[32px] shadow-2xl p-8 space-y-6">
                            <div className="flex justify-between items-center">
                                <h3 className="text-lg font-black text-slate-900 uppercase tracking-tight">Financial Adjustment</h3>
                                <button onClick={() => setShowDiscountForm(false)} className="p-2 hover:bg-slate-50 rounded-xl transition-all">
                                    <X size={20} className="text-slate-400" />
                                </button>
                            </div>
                            <form onSubmit={handleApplyDiscount} className="space-y-4">
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Discount Amount (₹)</label>
                                    <input
                                        required
                                        type="number"
                                        min="0"
                                        value={discountData.amount}
                                        onChange={(e) => setDiscountData({ amount: Number(e.target.value) })}
                                        className="w-full px-6 py-4 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-black focus:border-emerald-500 outline-none transition-all"
                                        placeholder="0.00"
                                    />
                                </div>
                                <DiscountMetaFields
                                    discountAmount={discountData.amount}
                                    discountName={discountName}
                                    onDiscountNameChange={setDiscountName}
                                    discountReason={discountReason}
                                    onDiscountReasonChange={setDiscountReason}
                                    alwaysVisible={true}
                                />
                                <button
                                    disabled={submitting}
                                    className="w-full py-4 bg-emerald-600 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-emerald-700 transition-all shadow-xl shadow-emerald-100 disabled:opacity-50"
                                >
                                    {submitting ? "Applying..." : "Confirm Adjustment"}
                                </button>
                            </form>
                        </div>
                    </div>
                )
            }
            {/* Professional Discharge Confirmation Modal */}
            {showDischargeConfirm && (
                <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[200] flex items-center justify-center p-4 animate-in fade-in duration-200">
                    <div className="bg-white max-w-md w-full rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-300">
                        <div className="p-6 text-center">
                            <div className="w-16 h-16 bg-rose-50 text-rose-500 rounded-full flex items-center justify-center mx-auto mb-4 shadow-sm border border-rose-100">
                                <ArrowUpCircle size={32} />
                            </div>
                            <h3 className="text-lg font-black text-slate-900 uppercase tracking-tight mb-2">Confirm Patient Discharge</h3>
                            <p className="text-sm text-slate-500 leading-relaxed font-medium">
                                Are you sure you want to officially discharge <span className="font-bold text-slate-900">{summary?.patientName}</span>? 
                                <br/><br/>
                                This action will immediately free up their bed and mark their admission cycle as completed.
                            </p>
                        </div>
                        <div className="flex bg-slate-50 p-4 border-t border-slate-100 gap-3">
                            <button
                                onClick={() => setShowDischargeConfirm(false)}
                                disabled={submitting}
                                className="flex-1 py-3 bg-white border border-slate-200 text-slate-600 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-slate-50 hover:text-slate-800 transition-all shadow-sm disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleDischargeConfirm}
                                disabled={submitting}
                                className="flex-1 py-3 bg-rose-600 text-white rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-rose-700 transition-all shadow-md shadow-rose-200 disabled:opacity-50 flex items-center justify-center gap-2"
                            >
                                {submitting ? (
                                    <>Processing...</>
                                ) : (
                                    <>
                                        <ArrowUpCircle size={14} /> Yes, Discharge Now
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {/* Post-Discharge Print Modal */}
            {showPostDischarge && (
                <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[200] flex items-center justify-center p-4 animate-in fade-in duration-200">
                    <div className="bg-white max-w-md w-full rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-300">
                        <div className="p-6 text-center">
                            <div className="w-16 h-16 bg-emerald-50 text-emerald-500 rounded-full flex items-center justify-center mx-auto mb-4 shadow-sm border border-emerald-100">
                                <CheckCircle2 size={32} />
                            </div>
                            <h3 className="text-lg font-black text-slate-900 uppercase tracking-tight mb-2">Discharge Successful</h3>
                            <p className="text-sm text-slate-500 leading-relaxed font-medium">
                                <span className="font-bold text-slate-900">{summary?.patientName}</span> has been successfully discharged. The bed is now available.
                            </p>
                        </div>
                        <div className="flex flex-col bg-slate-50 p-4 border-t border-slate-100 gap-3">
                            <button
                                onClick={handleOpenLedgerPreview}
                                className="w-full py-3 bg-teal-600 text-white rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-teal-700 transition-all shadow-md shadow-teal-200 flex items-center justify-center gap-2"
                            >
                                <Printer size={14} /> Print Final Bill
                            </button>
                            <button
                                onClick={() => {
                                    setShowPostDischarge(false);
                                    onClose();
                                }}
                                className="w-full py-3 bg-white border border-slate-200 text-slate-600 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-slate-50 hover:text-slate-800 transition-all shadow-sm"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}
            
            {/* Category Manager Modal */}
            {showCategoryManager && (
                <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[200] flex items-center justify-center p-4 animate-in fade-in duration-200">
                    <div className="bg-white max-w-md w-full rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-300">
                        <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                            <h3 className="text-sm font-black uppercase tracking-widest text-slate-800">Manage Categories</h3>
                            <button onClick={() => setShowCategoryManager(false)} className="text-slate-400 hover:text-slate-600 transition-colors">
                                <X size={18} />
                            </button>
                        </div>
                        <div className="p-4 max-h-[60vh] overflow-y-auto bg-slate-50/50 space-y-4">
                            <form onSubmit={handleAddCategory} className="flex gap-2">
                                <input
                                    type="text"
                                    value={newCategoryName}
                                    onChange={(e) => setNewCategoryName(e.target.value)}
                                    placeholder="New Category Name..."
                                    className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-teal-500/20 placeholder:text-slate-300 placeholder:font-medium"
                                />
                                <button
                                    type="submit"
                                    disabled={!newCategoryName.trim() || isAddingCategory}
                                    className="px-4 py-2 bg-teal-600 text-white rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-teal-700 transition-all disabled:opacity-50 shadow-sm"
                                >
                                    {isAddingCategory ? 'Adding...' : 'Add'}
                                </button>
                            </form>

                            <div className="space-y-2">
                                {customCategories.length === 0 ? (
                                    <div className="text-center py-6 text-slate-400 text-xs font-medium">No custom categories added yet.</div>
                                ) : (
                                    customCategories.map(cat => (
                                        <div key={cat._id} className="flex items-center justify-between p-3 bg-white border border-slate-100 rounded-xl shadow-sm group">
                                            {editingCategoryId === cat._id ? (
                                                <div className="flex flex-1 gap-2 mr-2">
                                                    <input
                                                        type="text"
                                                        value={editCategoryName}
                                                        onChange={(e) => setEditCategoryName(e.target.value)}
                                                        className="flex-1 px-2 py-1 bg-slate-50 border border-slate-200 rounded-md text-xs font-bold outline-none"
                                                        autoFocus
                                                    />
                                                    <button 
                                                        onClick={() => handleUpdateCategory(cat._id)}
                                                        disabled={updatingCategoryId === cat._id}
                                                        className="text-[9px] font-black text-teal-600 uppercase hover:underline disabled:opacity-50"
                                                    >
                                                        {updatingCategoryId === cat._id ? 'Saving...' : 'Save'}
                                                    </button>
                                                    <button 
                                                        onClick={() => setEditingCategoryId(null)}
                                                        className="text-[9px] font-black text-slate-400 uppercase hover:underline"
                                                    >
                                                        Cancel
                                                    </button>
                                                </div>
                                            ) : (
                                                <div className="text-xs font-bold text-slate-700 flex-1">{cat.name}</div>
                                            )}
                                            
                                            {editingCategoryId !== cat._id && (
                                                <div className="flex items-center gap-3 opacity-0 group-hover:opacity-100 transition-opacity">
                                                    <button 
                                                        onClick={() => {
                                                            setEditingCategoryId(cat._id);
                                                            setEditCategoryName(cat.name);
                                                        }}
                                                        className="text-[9px] font-black text-blue-500 uppercase hover:underline"
                                                    >
                                                        Edit
                                                    </button>
                                                    <button 
                                                        onClick={() => handleDeleteCategory(cat._id)}
                                                        disabled={deletingCategoryId === cat._id}
                                                        className="text-[9px] font-black text-rose-500 uppercase hover:underline disabled:opacity-50"
                                                    >
                                                        {deletingCategoryId === cat._id ? 'Deleting...' : 'Delete'}
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Re-Lock Smart Choice Modal */}
            {showLockPrompt && (
                <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm z-[110] flex items-center justify-center p-4 animate-in fade-in duration-200">
                    <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col animate-in zoom-in-95 duration-200">
                        {/* Header */}
                        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                                <div className="w-8 h-8 rounded-lg bg-teal-500/20 border border-teal-500/30 flex items-center justify-center text-teal-400">
                                    <Lock size={16} />
                                </div>
                                <div>
                                    <h3 className="text-xs font-black uppercase tracking-wider">Finalize & Lock Bill</h3>
                                    <p className="text-[10px] text-slate-400 font-medium">Bed & Room Charges Cutoff Policy</p>
                                </div>
                            </div>
                            <button
                                onClick={() => setShowLockPrompt(false)}
                                disabled={submitting}
                                className="w-7 h-7 rounded-lg hover:bg-slate-800 flex items-center justify-center text-slate-400 hover:text-white transition-colors"
                            >
                                <X size={14} />
                            </button>
                        </div>

                        {/* Content */}
                        <div className="p-5 space-y-4">
                            <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl text-amber-900 text-xs">
                                <p className="font-semibold text-[11px] mb-0.5">Bill was previously locked on:</p>
                                <p className="text-xs font-black text-amber-950">
                                    {summary?.billLockedAt ? format(new Date(summary.billLockedAt), 'dd MMMM yyyy, hh:mm a') : 'Previous Lock Time'}
                                </p>
                                <p className="text-[10px] text-amber-800/90 mt-1">
                                    Please choose how bed and room charges should be calculated for the time spent unlocked:
                                </p>
                            </div>

                            <div className="space-y-3">
                                {/* Option A: Keep Original Lock Time */}
                                <button
                                    type="button"
                                    onClick={() => executeLock(true)}
                                    disabled={submitting}
                                    className="w-full text-left p-4 rounded-xl border-2 border-emerald-500/40 bg-emerald-50/30 hover:bg-emerald-50 hover:border-emerald-500 transition-all group relative cursor-pointer"
                                >
                                    <div className="flex items-start justify-between mb-1.5">
                                        <div className="flex items-center gap-2">
                                            <div className="w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center flex-shrink-0">
                                                <CheckCircle2 size={14} />
                                            </div>
                                            <span className="text-xs font-black uppercase tracking-tight text-slate-900">
                                                Keep Original Lock Time
                                            </span>
                                        </div>
                                        <span className="px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-widest bg-emerald-500 text-white shadow-sm">
                                            Recommended
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-slate-600 pl-8 leading-relaxed">
                                        Bed charges stay frozen at <strong>{summary?.billLockedAt ? format(new Date(summary.billLockedAt), 'hh:mm a') : 'original lock'}</strong>. The patient is <strong>not charged</strong> for administrative delay hours while the bill was unlocked.
                                    </p>
                                </button>

                                {/* Option B: Update to Current Time */}
                                <button
                                    type="button"
                                    onClick={() => executeLock(false)}
                                    disabled={submitting}
                                    className="w-full text-left p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-slate-100/70 hover:border-slate-300 transition-all group cursor-pointer"
                                >
                                    <div className="flex items-start justify-between mb-1.5">
                                        <div className="flex items-center gap-2">
                                            <div className="w-6 h-6 rounded-full bg-slate-700 text-white flex items-center justify-center flex-shrink-0">
                                                <Clock size={14} />
                                            </div>
                                            <span className="text-xs font-black uppercase tracking-tight text-slate-900">
                                                Update Cutoff to Current Time
                                            </span>
                                        </div>
                                    </div>
                                    <p className="text-[11px] text-slate-600 pl-8 leading-relaxed">
                                        Recalculates bed charges up to right now (<strong>{format(new Date(), 'hh:mm a')}</strong>). Use this only if the patient <strong>actually continued occupying the bed</strong>.
                                    </p>
                                </button>
                            </div>
                        </div>

                        {/* Footer */}
                        <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 flex justify-end">
                            <button
                                type="button"
                                onClick={() => setShowLockPrompt(false)}
                                disabled={submitting}
                                className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-800 transition-colors"
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {/* Live A4 Document Print Preview Modal */}
            <PrintReceiptPreviewModal
                isOpen={Boolean(previewHtml)}
                onClose={() => setPreviewHtml(null)}
                htmlContent={previewHtml}
                title={previewTitle}
                subtitle="A4 Standard Layout • Live Document Preview"
            />
        </div>
    );
};

export default IPDBillingModal;
