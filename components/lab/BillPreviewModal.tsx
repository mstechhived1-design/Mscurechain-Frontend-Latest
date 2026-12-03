'use client';

import React, { useRef, useState, useMemo } from 'react';
import { Printer, X, Eye, LayoutTemplate } from 'lucide-react';
import { useReactToPrint } from 'react-to-print';
import { usePrintStore } from '@/stores/printStore';
import BillPrintView from './BillPrintView';
import { BillPayload } from '@/lib/integrations/types/labBilling';
import { WhatsAppSendButton, WhatsAppSendButtonHandle, READ_MORE, WA_DIVIDER } from '@/components/WhatsApp/WhatsAppSendButton';
import { useParams } from 'next/navigation';

interface BillPreviewModalProps {
    isOpen: boolean;
    billData: Partial<BillPayload> & {
        patientDetails: BillPayload['patientDetails'];
        items: BillPayload['items'];
        totalAmount: number;
        discount: number;
        finalAmount: number;
        paidAmount: number;
        balance: number;
        paymentMode: BillPayload['paymentMode'];
    };
    patientType?: 'opd' | 'ipd' | 'lab';
    invoiceId?: string;
    hospitalId?: string;
    onPrint: () => void;   // Called when user clicks Print — saves + prints
    onClose: () => void;   // Called when user dismisses without printing
    loading?: boolean;
}

const BillPreviewModal: React.FC<BillPreviewModalProps> = ({
    isOpen,
    billData,
    patientType,
    invoiceId,
    hospitalId,
    onPrint,
    onClose,
    loading = false,
}) => {
    const params = useParams() as any;
    const resolvedHospitalId = hospitalId || params?.hospitalId || '';
    const { printWithHeader, setPrintWithHeader, showHonorificInReceipts, setShowHonorificInReceipts, showDiscountMeta, setShowDiscountMeta } = usePrintStore();
    const printRef = useRef<HTMLDivElement>(null);
    const whatsAppButtonRef = useRef<WhatsAppSendButtonHandle>(null);
    const [isAutoSendingWhatsApp, setIsAutoSendingWhatsApp] = useState(false);

    const [triggerWhatsApp, setTriggerWhatsApp] = useState(false);
    const [autoWhatsApp, setAutoWhatsApp] = useState(() => {
        if (typeof window !== 'undefined') {
            return localStorage.getItem('msc_auto_whatsapp') === 'true';
        }
        return false;
    });

    const handleToggleAutoWhatsApp = (val: boolean) => {
        setAutoWhatsApp(val);
        if (typeof window !== 'undefined') {
            localStorage.setItem('msc_auto_whatsapp', String(val));
        }
    };

    const patientPhone = useMemo(() => {
        const pd = billData?.patientDetails as any;
        return (
            pd?.mobile ||
            pd?.phone ||
            (billData as any)?.labClient?.mobile ||
            (billData as any)?.mobile ||
            (billData as any)?.phone ||
            ''
        );
    }, [billData]);

    const labInvoiceCaption = useMemo(() => {
        const pd = billData.patientDetails as any;
        const pName = pd?.name || 'Valued Patient';
        const isMongoId = (val?: string) => typeof val === 'string' && /^[0-9a-fA-F]{24}$/.test(val);
        const getValidMrn = (val?: any) => (val && typeof val === 'string' && !isMongoId(val)) ? val : null;
        const mrn = getValidMrn(pd?.mrn) || getValidMrn(pd?.patientId) || 'N/A';
        const docName = pd?.refDoctor ? (pd.refDoctor.startsWith('Dr.') ? pd.refDoctor : `Dr. ${pd.refDoctor}`) : 'Consulting Specialist';
        const invId = invoiceId || 'WLK-PREVIEW';
        const dateStr = new Date().toLocaleDateString('en-GB');
        const totalAmt = billData.finalAmount ?? billData.totalAmount ?? 0;
        const pMode = billData.paymentMode || 'UPI';
        const itemsCount = billData.items?.length || 0;
        const hospName = 'MEDI LAB LABORATORY';

        return `*${hospName.toUpperCase()}*
${WA_DIVIDER}
*DIAGNOSTIC LAB INVOICE & RECEIPT*

*Patient Name:* ${pName}
*MRN / Token ID:* ${mrn}
*Ref. Doctor:* ${docName}
*Invoice No:* ${invId}
*Invoice Date:* ${dateStr}
*Tests Included:* ${itemsCount} Test(s)
*Payment Mode:* ${String(pMode).toUpperCase()}
*Total Amount:* ₹${totalAmt} (PAID)
${WA_DIVIDER}
${READ_MORE}
*Important Patient Instructions:*
• Find your official diagnostic laboratory tax invoice PDF attached above.
• Present this receipt at the Sample Collection Desk.
• You will receive your official test report once analysis is complete.
• Contact ${hospName} Helpdesk for any queries.

Thank you for choosing ${hospName}. Stay Healthy.`;
    }, [billData, invoiceId]);

    const handlePrintAndSave = async () => {
        if (autoWhatsApp && whatsAppButtonRef.current && patientPhone && patientPhone.replace(/\D/g, '').length >= 10) {
            setIsAutoSendingWhatsApp(true);
            try {
                await whatsAppButtonRef.current.send();
            } catch (err) {
                console.warn('[Auto WhatsApp] Failed before printing:', err);
            } finally {
                setIsAutoSendingWhatsApp(false);
            }
        }
        onPrint();
    };

    const handlePrint = useReactToPrint({
        contentRef: printRef,
        documentTitle: invoiceId ? `Invoice_${invoiceId}` : 'Invoice_Preview',
        onAfterPrint: () => {
            // Notify parent that print happened
        },
    });

    if (!isOpen) return null;

    const modeLabel = patientType === 'ipd' ? 'IPD' :
        patientType === 'lab' ? 'Lab-to-Lab' : 'OPD';

    const modeColors = patientType === 'ipd'
        ? 'bg-blue-50 text-blue-700 border-blue-200'
        : patientType === 'lab'
                ? 'bg-purple-100 text-purple-700 border-purple-200'
                : 'bg-emerald-100 text-emerald-700 border-emerald-200';

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-sm overflow-y-auto py-4 px-2"
            onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
        >
            <div className="relative w-full max-w-3xl bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 my-auto animate-in fade-in zoom-in-95 duration-200">

                {/* ── Modal Header / Controls Bar ── */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 rounded-t-2xl">

                    {/* Left: Cancel & Invoice Info */}
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 border border-gray-300 dark:border-gray-600 transition-all shadow-xs"
                        >
                            <X size={12} />
                            Cancel
                        </button>

                        <div className="flex items-center gap-1.5 pl-1">
                            <Eye size={13} className="text-gray-500 dark:text-gray-400" />
                            <span className="text-xs font-bold text-gray-800 dark:text-gray-200">Preview</span>
                            <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${modeColors}`}>
                                {modeLabel}
                            </span>
                        </div>
                    </div>

                    {/* Right: Aligned Compact Controls */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                        {/* Header / Footer Toggle */}
                        <button
                            type="button"
                            onClick={() => setPrintWithHeader(!printWithHeader)}
                            title={printWithHeader ? 'Hide header & footer' : 'Show header & footer'}
                            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wider border transition-all ${
                                printWithHeader
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                    : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-100'
                            }`}
                        >
                            <LayoutTemplate size={11} />
                            Header: {printWithHeader ? 'ON' : 'OFF'}
                        </button>

                        {/* Title / Honorific Toggle */}
                        <button
                            type="button"
                            onClick={() => setShowHonorificInReceipts(!showHonorificInReceipts)}
                            title={showHonorificInReceipts ? 'Hide title/honorific in receipt' : 'Show title/honorific in receipt'}
                            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wider border transition-all ${
                                showHonorificInReceipts
                                    ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                                    : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-100'
                            }`}
                        >
                            Title: {showHonorificInReceipts ? 'ON' : 'OFF'}
                        </button>

                        {/* Discount Name & Reason Toggle (shown when discount applied) */}
                        {(billData?.discount || 0) > 0 && (
                            <button
                                type="button"
                                onClick={() => setShowDiscountMeta(!showDiscountMeta)}
                                title={showDiscountMeta ? 'Hide discount name & reason in receipt' : 'Show discount name & reason in receipt'}
                                className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wider border transition-all ${
                                    showDiscountMeta
                                        ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                                        : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-100'
                                }`}
                            >
                                Discount Info: {showDiscountMeta ? 'ON' : 'OFF'}
                            </button>
                        )}

                        {/* WhatsApp Send Button */}
                        <WhatsAppSendButton
                            ref={whatsAppButtonRef}
                            hospitalId={resolvedHospitalId}
                            department="lab"
                            targetRef={printRef}
                            phoneNumber={patientPhone}
                            documentName={`Invoice_${invoiceId || 'Lab'}.pdf`}
                            caption={labInvoiceCaption}
                            autoSend={autoWhatsApp}
                            onAutoSendChange={handleToggleAutoWhatsApp}
                            triggerSend={triggerWhatsApp}
                            containerClassName="inline-flex items-center gap-1.5"
                            className="!px-2.5 !py-1 !text-[11px] !rounded-md !font-bold !shadow-xs"
                        />

                        {/* Print & Save Button */}
                        <button
                            type="button"
                            onClick={handlePrintAndSave}
                            disabled={loading || isAutoSendingWhatsApp}
                            className="flex items-center gap-1 px-3 py-1 rounded-md text-[11px] font-bold uppercase tracking-wider bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white border border-indigo-600 transition-all shadow-xs"
                        >
                            {loading || isAutoSendingWhatsApp ? (
                                <div className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            ) : (
                                <Printer size={12} />
                            )}
                            {loading ? 'Saving...' : isAutoSendingWhatsApp ? 'Sending WA...' : 'Print & Save'}
                        </button>
                    </div>
                </div>

                {/* ── Preview Body ── */}
                <div className="p-4 bg-gray-100 dark:bg-gray-950 rounded-b-2xl min-h-[70vh] overflow-y-auto">
                    {/* Scale wrapper — shows A4-ish paper feel */}
                    {/* Hide the floating PrintSettingsToggle inside HeaderPrint — the modal bar already has the toggle */}
                    <style>{`.bill-preview-body .print-settings-toggle-wrapper { display: none !important; }`}</style>
                    <div className="bill-preview-body bg-white shadow-lg rounded-lg border border-gray-200 overflow-hidden mx-auto"
                         style={{ maxWidth: '794px' }}>
                        <div ref={printRef}>
                            <BillPrintView
                                billData={billData as BillPayload}
                                invoiceId={invoiceId}
                                patientType={patientType}
                            />
                        </div>
                    </div>

                    {/* Watermark notice */}
                    <p className="text-center text-xs text-gray-400 dark:text-gray-600 mt-3">
                        This is a preview. Click <strong>Print &amp; Save</strong> to generate and record the invoice.
                    </p>
                </div>
            </div>
        </div>
    );
};

export default BillPreviewModal;
