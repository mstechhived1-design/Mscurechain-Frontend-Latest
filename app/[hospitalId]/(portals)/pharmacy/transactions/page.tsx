'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
    Search,
    Printer,
    Eye,
    ChevronLeft,
    Download,
    Hash,
    Calendar,
    RefreshCcw,
    FileText,
    Package,
    LayoutTemplate,
    X,
    Filter,
    Pencil,
    CheckCircle2,
    Loader2,
    ArrowLeftRight,
    AlertTriangle,
    ArrowRight,
    ShieldAlert,
    Building2,
    Bed,
    User,
    Users,
    IndianRupee
} from 'lucide-react';
import { usePrintStore } from '@/stores/printStore';
import { clearApiCache } from '@/lib/integrations/api/apiClient';
import { PharmacyBillingService } from '@/lib/integrations/services/pharmacyBilling.service';
import { PharmacyBill } from '@/lib/integrations/types/pharmacyBilling';
import PharmacyBillPrint, { ShopDetails } from '@/components/pharmacy/billing/PharmacyBillPrint';
import { useParams } from 'next/navigation';
import { WhatsAppSendButton, READ_MORE, WA_DIVIDER } from '@/components/WhatsApp/WhatsAppSendButton';
import { useReactToPrint } from 'react-to-print';
import { toast } from 'react-hot-toast';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { PharmacyTableSkeleton } from '@/components/ui/skeletons';
import { useAuthStore } from '@/stores/authStore';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import FullInvoiceEditModal from '@/components/pharmacy/FullInvoiceEditModal';
import { PharmacyDashboardService, PharmacyDashboardStats } from '@/lib/integrations/services/pharmacyDashboard.service';
import { formatPatientNameWithPrefix, formatPatientDisplayName, getHospitalHonorificOptions, getHospitalHonorificItems, addHospitalCustomHonorific, cleanHonorificPrefix } from '@/lib/utils/name-utils';

const TransactionsPage = () => {
    const { user } = useAuthStore();
    const { printWithHeader, setPrintWithHeader, showHonorificInReceipts, setShowHonorificInReceipts, showDiscountMeta, setShowDiscountMeta } = usePrintStore();
    const [bills, setBills] = useState<PharmacyBill[]>([]);
    const [stats, setStats] = useState<PharmacyDashboardStats | null>(null);
    const [loading, setLoading] = useState(true);
    const [currentPage, setCurrentPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [totalBills, setTotalBills] = useState(0);
    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchTerm.trim());
        }, 300);
        return () => clearTimeout(timer);
    }, [searchTerm]);
    const [categoryFilter, setCategoryFilter] = useState<'hospital' | 'walkin'>('hospital');
    const [patientTypeFilter, setPatientTypeFilter] = useState<'all' | 'opd' | 'ipd'>('all');
    const [paymentFilter, setPaymentFilter] = useState('All Methods');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [showFilters, setShowFilters] = useState(false);
    const [isExporting, setIsExporting] = useState(false);

    const [selectedBill, setSelectedBill] = useState<PharmacyBill | null>(null);
    const [billToPrint, setBillToPrint] = useState<PharmacyBill | null>(null);
    const printRef = useRef<HTMLDivElement>(null);
    const modalPrintRef = useRef<HTMLDivElement>(null);
    const [isDownloading, setIsDownloading] = useState(false);

    // Full Invoice & Medicines Edit Modal State
    const [isFullEditModalOpen, setIsFullEditModalOpen] = useState(false);
    const [billToEdit, setBillToEdit] = useState<any>(null);

    const handleOpenFullEditInvoice = (bill: any) => {
        setBillToEdit(bill);
        setIsFullEditModalOpen(true);
    };

    // Edit Patient Data state
    const [isEditPatientOpen, setIsEditPatientOpen] = useState(false);
    const [editForm, setEditForm] = useState({
        patientName: '',
        honorific: '',
        customerPhone: '',
        patientAddress: '',
        patientType: 'OPD',
        doctorName: '',
        mrn: '',
    });
    const [isSavingPatient, setIsSavingPatient] = useState(false);

    const handleOpenEditPatient = (bill: PharmacyBill) => {
        setEditForm({
            patientName: bill.patientName || '',
            honorific: cleanHonorificPrefix((bill as any).honorific || ''),
            customerPhone: bill.customerPhone && bill.customerPhone !== '-' ? bill.customerPhone : '',
            patientAddress: bill.patientAddress || '',
            patientType: bill.patientType || 'OPD',
            doctorName: bill.doctorName && bill.doctorName !== '-' ? bill.doctorName : '',
            mrn: bill.mrn && bill.mrn !== 'N/A' ? bill.mrn : '',
        });
        setIsEditPatientOpen(true);
    };

    const handleSavePatient = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedBill?._id) return;
        if (!editForm.patientName.trim()) {
            toast.error('Patient Name is required');
            return;
        }

        setIsSavingPatient(true);
        try {
            const cleanHon = cleanHonorificPrefix(editForm.honorific);
            const res = await PharmacyBillingService.updateInvoicePatient(selectedBill._id, {
                ...editForm,
                honorific: cleanHon,
                patientType: selectedBill.patientType || editForm.patientType,
            });
            if (res && res.success !== false) {
                toast.success('Patient details updated on bill!');

                const updated: PharmacyBill = {
                    ...selectedBill,
                    patientName: editForm.patientName.trim(),
                    honorific: cleanHon,
                    customerPhone: editForm.customerPhone.trim() || '-',
                    patientAddress: editForm.patientAddress.trim(),
                    patientType: selectedBill.patientType || editForm.patientType,
                    doctorName: editForm.doctorName.trim() || '-',
                    mrn: editForm.mrn.trim() || undefined,
                };
                setSelectedBill(updated);
                setBills(prev => prev.map(b => b._id === selectedBill._id ? updated : b));
                setIsEditPatientOpen(false);
            } else {
                toast.error(res?.message || 'Failed to update patient details');
            }
        } catch (err: any) {
            console.error('Update patient error:', err);
            toast.error(err.message || 'Failed to update patient details');
        } finally {
            setIsSavingPatient(false);
        }
    };

    const shopDetails: ShopDetails = {
        name: (user as any)?.shopName || user?.name || 'Pharmacy Store',
        address: (user as any)?.address || 'No Address Provided',
        phone: (user as any)?.mobile || (user as any)?.phone || '-',
        email: (user as any)?.email || '-',
        gstin: (user as any)?.gstin || '-',
        dlNo: (user as any)?.licenseNo || (user as any)?.dlNo || '',
        fssai: (user as any)?.fssai || '',
        logo: (user as any)?.image || (user as any)?.logo || (user as any)?.avatar || (user as any)?.profilePic,
        pharmacyTerms: user?.pharmacyTerms || []
    };

    const params = useParams();
    const hospitalId = (params?.hospitalId as string) || (user as any)?.hospital || '';

    const pharmaInvoiceCaption = React.useMemo(() => {
        if (!selectedBill) return '';
        const pName = formatPatientNameWithPrefix(selectedBill.patientName || 'Valued Patient', (selectedBill as any).honorific || (selectedBill as any).patient?.honorific, true);
        const isMongoId = (val?: string) => typeof val === 'string' && /^[0-9a-fA-F]{24}$/.test(val);
        const getValidMrn = (val?: any) => (val && typeof val === 'string' && !isMongoId(val)) ? val : null;

        const mrn =
            getValidMrn((selectedBill as any).mrn) ||
            getValidMrn((selectedBill as any).patientMrn) ||
            getValidMrn((selectedBill as any).patient?.mrn) ||
            getValidMrn((selectedBill as any).user?.mrn) ||
            'N/A';
        const docName = selectedBill.doctorName ? (selectedBill.doctorName.startsWith('Dr.') ? selectedBill.doctorName : `Dr. ${selectedBill.doctorName}`) : 'Attending Specialist';
        const hospName = shopDetails.name || 'HORIZON HOSPITAL PHARMACY';
        const invId = selectedBill.invoiceId || 'INV';
        const dateStr = selectedBill.createdAt ? new Date(selectedBill.createdAt).toLocaleDateString('en-GB') : new Date().toLocaleDateString('en-GB');
        const totalAmt = selectedBill.paymentSummary?.grandTotal ?? 0;
        const statusStr = selectedBill.paymentSummary?.status || 'PAID';
        const pMode = selectedBill.paymentSummary?.paymentMode || 'CASH';
        const pDetails = selectedBill.paymentSummary?.paymentDetails || (selectedBill as any).paymentDetails;
        let modeDisplay = String(pMode).toUpperCase();
        if (modeDisplay.includes('MIXED') && pDetails) {
            const parts = [
                Number(pDetails.cash || 0) > 0 ? `Cash: ₹${Number(pDetails.cash).toLocaleString()}` : null,
                Number(pDetails.upi || 0) > 0 ? `UPI: ₹${Number(pDetails.upi).toLocaleString()}` : null,
                Number(pDetails.card || 0) > 0 ? `Card: ₹${Number(pDetails.card).toLocaleString()}` : null,
            ].filter(Boolean);
            if (parts.length > 0) modeDisplay += ` (${parts.join(', ')})`;
        }
        const itemsCount = selectedBill.items?.length || 0;

        return `*${hospName.toUpperCase()}*
${WA_DIVIDER}
*PHARMACY MEDICINE INVOICE & RECEIPT*

*Patient Name:* ${pName}
*MRN / Token ID:* ${mrn}
*Prescribed Doctor:* ${docName}
*Invoice No:* ${invId}
*Invoice Date:* ${dateStr}
*Medicines Dispensed:* ${itemsCount} Item(s)
*Payment Mode:* ${modeDisplay}
*Total Amount:* ₹${totalAmt} (${String(statusStr).toUpperCase()})
${WA_DIVIDER}
${READ_MORE}
*Important Patient Instructions:*
• Find your official pharmacy tax invoice PDF attached above.
• Check your medicines and dosage schedule carefully.
• Keep medicines in a cool, dry place away from direct sunlight.
• Contact ${hospName} Pharmacy for any queries or refilling.

Thank you for choosing ${hospName}. Stay Healthy.`;
    }, [selectedBill, shopDetails]);

    const handlePrint = useReactToPrint({
        contentRef: printRef,
        documentTitle: billToPrint ? `Invoice_${billToPrint.invoiceId}` : 'Invoice',
    });

    const fetchBills = React.useCallback(async (page = 1) => {
        setLoading(true);
        try {
            const effectivePatientType = categoryFilter === 'walkin'
                ? 'WALKIN'
                : (patientTypeFilter === 'all' ? 'HOSPITAL' : patientTypeFilter.toUpperCase());

            const data = await PharmacyBillingService.getBills(
                page,
                10,
                debouncedSearch,
                paymentFilter,
                startDate,
                endDate,
                effectivePatientType
            );
            setBills(data.bills);
            setTotalPages(data.totalPages);
            setCurrentPage(data.currentPage);
            setTotalBills(data.totalBills);
        } catch (error) {
            console.error('Failed to fetch bills:', error);
            toast.error('Failed to load transaction records');
        } finally {
            setLoading(false);
        }
    }, [debouncedSearch, paymentFilter, startDate, endDate, patientTypeFilter, categoryFilter]);

    useEffect(() => {
        setCurrentPage(1);
        fetchBills(1);
    }, [fetchBills]);

    // Real-time synchronization across all portals and tabs without page refresh
    useEffect(() => {
        const handleSyncEvent = (e: any) => {
            clearApiCache();
            if (e?.detail?.bill) {
                const updated = e.detail.bill;
                setBills(prev => prev.map(b => (b._id === updated._id || b.invoiceId === updated.invoiceId || (b as any).invoiceNo === updated.invoiceNo) ? { ...b, ...updated } : b));
                setSelectedBill(prev => {
                    if (!prev) return prev;
                    if (prev._id === updated._id || prev.invoiceId === updated.invoiceId || (prev as any).invoiceNo === updated.invoiceNo) {
                        return { ...prev, ...updated };
                    }
                    return prev;
                });
            }
            fetchBills(currentPage);
        };

        window.addEventListener('billUpdated', handleSyncEvent);
        window.addEventListener('refresh-transaction-data', handleSyncEvent);
        window.addEventListener('refresh-pharmacy-bills', handleSyncEvent);

        let channel: BroadcastChannel | null = null;
        try {
            channel = new BroadcastChannel('msc_billing_channel');
            channel.onmessage = (event) => {
                if (event.data?.type === 'BILL_UPDATED') {
                    clearApiCache();
                    if (event.data.bill) {
                        const updated = event.data.bill;
                        setBills(prev => prev.map(b => (b._id === updated._id || b.invoiceId === updated.invoiceId || (b as any).invoiceNo === updated.invoiceNo) ? { ...b, ...updated } : b));
                        setSelectedBill(prev => {
                            if (!prev) return prev;
                            if (prev._id === updated._id || prev.invoiceId === updated.invoiceId || (prev as any).invoiceNo === updated.invoiceNo) {
                                return { ...prev, ...updated };
                            }
                            return prev;
                        });
                    }
                    fetchBills(currentPage);
                }
            };
        } catch {
            // BroadcastChannel fallback
        }

        return () => {
            window.removeEventListener('billUpdated', handleSyncEvent);
            window.removeEventListener('refresh-transaction-data', handleSyncEvent);
            window.removeEventListener('refresh-pharmacy-bills', handleSyncEvent);
            if (channel) channel.close();
        };
    }, [currentPage, fetchBills]);

    const handlePageChange = (newPage: number) => {
        if (newPage >= 1 && newPage <= totalPages && newPage !== currentPage) {
            setCurrentPage(newPage);
            fetchBills(newPage);
        }
    };

    // Transfer OPD <-> IPD State
    const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
    const [transferLoading, setTransferLoading] = useState(false);
    const [transferSubmitting, setTransferSubmitting] = useState(false);
    const [transferBill, setTransferBill] = useState<PharmacyBill | null>(null);
    const [transferEligibility, setTransferEligibility] = useState<{
        currentType: 'OPD' | 'IPD';
        targetType: 'OPD' | 'IPD';
        patientName: string;
        customerPhone: string;
        amount: number;
        invoiceNo: string;
        admissions: Array<{
            _id: string;
            admissionId: string;
            status: string;
            paymentStatus: string;
            admissionDate: string;
            dischargeDate?: string;
            doctorName: string;
            roomNo: string;
        }>;
        hasAdmissions: boolean;
        consequences: string[];
    } | null>(null);
    const [selectedAdmissionId, setSelectedAdmissionId] = useState<string>('');

    const handleOpenTransferModal = async (bill: PharmacyBill) => {
        setTransferBill(bill);
        setIsTransferModalOpen(true);
        setTransferLoading(true);
        setTransferEligibility(null);
        setSelectedAdmissionId('');

        try {
            const res = await PharmacyBillingService.checkTransferEligibility(bill._id);
            if (res && res.success) {
                const target = res.currentType === 'OPD' ? 'IPD' : 'OPD';
                setTransferEligibility({
                    ...res,
                    targetType: target,
                });
                if (res.admissions && res.admissions.length > 0) {
                    setSelectedAdmissionId(res.admissions[0]._id);
                }
            } else {
                toast.error(res?.message || 'Failed to check transfer eligibility');
            }
        } catch (err: any) {
            console.error('Check transfer error:', err);
            toast.error(err.message || 'Error checking transfer eligibility');
        } finally {
            setTransferLoading(false);
        }
    };

    const handleExecuteTransfer = async () => {
        if (!transferBill || !transferEligibility) return;

        setTransferSubmitting(true);
        try {
            const res = await PharmacyBillingService.transferInvoiceType(transferBill._id, {
                targetType: transferEligibility.targetType,
                admissionId: selectedAdmissionId || undefined,
            });

            if (res && res.success) {
                toast.success(res.message || `Transferred to ${transferEligibility.targetType}!`);
                setIsTransferModalOpen(false);
                clearApiCache();
                fetchBills(currentPage);
                if (selectedBill?._id === transferBill._id) {
                    setSelectedBill(prev => prev ? {
                        ...prev,
                        patientType: transferEligibility.targetType,
                        isIPD: transferEligibility.targetType === 'IPD',
                    } : null);
                }
            } else {
                toast.error(res?.message || 'Transfer failed');
            }
        } catch (err: any) {
            console.error('Execute transfer error:', err);
            toast.error(err.message || 'Failed to execute transfer');
        } finally {
            setTransferSubmitting(false);
        }
    };

    const onPrintClick = (bill: PharmacyBill) => {
        setBillToPrint(bill);
        setTimeout(() => {
            handlePrint();
        }, 1000);
    };

    const handleDownloadPDF = async () => {
        if (!modalPrintRef.current || !selectedBill) return;
        setIsDownloading(true);
        try {
            const canvas = await html2canvas(modalPrintRef.current, {
                scale: 3,
                useCORS: true,
                backgroundColor: '#ffffff',
                logging: false,
                onclone: (clonedDoc) => {
                    const styles = clonedDoc.getElementsByTagName('style');
                    const links = clonedDoc.getElementsByTagName('link');
                    while (styles.length > 0) styles[0].remove();
                    for (let i = links.length - 1; i >= 0; i--) {
                        if (links[i].rel === 'stylesheet') links[i].remove();
                    }
                    clonedDoc.body.style.backgroundColor = '#ffffff';
                    clonedDoc.body.style.color = '#000000';
                }
            });
            const imgData = canvas.toDataURL('image/jpeg', 1.0);
            const pdf = new jsPDF('p', 'mm', 'a4');
            const pdfWidth = pdf.internal.pageSize.getWidth();
            const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
            pdf.addImage(imgData, 'JPEG', 0, 0, pdfWidth, pdfHeight);
            pdf.save(`Invoice_${selectedBill.invoiceId}.pdf`);
            toast.success('PDF Downloaded');
        } catch (error) {
            console.error('PDF Gen Error:', error);
            toast.error('Failed to generate PDF');
        } finally {
            setIsDownloading(false);
        }
    };



    const handleExportExcel = async () => {
        if (bills.length === 0) {
            toast.error('No transaction records to export');
            return;
        }
        setIsExporting(true);
        try {
            const effectivePatientType = categoryFilter === 'walkin'
                ? 'WALKIN'
                : (patientTypeFilter === 'all' ? 'HOSPITAL' : patientTypeFilter.toUpperCase());
            const exportData = await PharmacyBillingService.getBills(1, 2000, searchTerm, paymentFilter, startDate, endDate, effectivePatientType);
            const allBills = exportData.bills;

            const workbook = new ExcelJS.Workbook();
            const worksheet = workbook.addWorksheet('Transactions');

            // 1. Transaction Report Heading
            worksheet.mergeCells('A1:M1');
            const titleRow = worksheet.getRow(1);
            titleRow.getCell(1).value = 'PHARMACY TRANSACTION SUMMARY REPORT';
            titleRow.getCell(1).font = { size: 16, bold: true, name: 'Arial', color: { argb: '1E293B' } };
            titleRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
            titleRow.height = 35;

            // 2. Hospital/Shop Name
            worksheet.mergeCells('A2:M2');
            const hospitalRow = worksheet.getRow(2);
            hospitalRow.getCell(1).value = shopDetails.name;
            hospitalRow.getCell(1).font = { size: 12, bold: true, color: { argb: '475569' } };
            hospitalRow.getCell(1).alignment = { horizontal: 'center' };

            // 3. Date Range Info
            worksheet.mergeCells('A3:M3');
            const dateRangeRow = worksheet.getRow(3);
            const dateText = (startDate || endDate)
                ? `Period: ${startDate || ''} to ${endDate || ''}`
                : `Report Date: ${new Date().toLocaleDateString()}`;
            dateRangeRow.getCell(1).value = dateText;
            dateRangeRow.getCell(1).font = { size: 10, italic: true };
            dateRangeRow.getCell(1).alignment = { horizontal: 'center' };

            worksheet.addRow([]); // Spacer

            // Define Columns
            const columns = [
                { header: 'S.No', width: 8 },
                { header: 'Date', width: 12 },
                { header: 'Invoice ID', width: 15 },
                { header: 'Type', width: 10 },
                { header: 'Patient Name', width: 25 },
                { header: 'Mobile', width: 15 },
                { header: 'Payment Mode', width: 15 },
                { header: 'Original Amount', width: 15 },
                { header: 'Refund Amount', width: 15 },
                { header: 'Final Paid', width: 15 },
                { header: 'Balance', width: 12 },
                { header: 'Status', width: 12 },
                { header: 'Returned Items', width: 40 },
            ];

            // Header Row Styling
            const headerRow = worksheet.addRow(columns.map(c => c.header));
            headerRow.height = 25;
            headerRow.eachCell((cell) => {
                cell.font = { bold: true, color: { argb: 'FFFFFF' } };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '1E293B' } }; // Slate-800
                cell.alignment = { horizontal: 'center', vertical: 'middle' };
                cell.border = {
                    top: { style: 'medium' },
                    left: { style: 'thin' },
                    bottom: { style: 'medium' },
                    right: { style: 'thin' }
                };
            });

            let totalOriginalAmount = 0;
            let totalRefundAmount = 0;
            let totalPaidAmount = 0;
            let totalBalanceAmount = 0;

            // Payment Mode Wise Totals
            let cashTotal = 0;
            let cardTotal = 0;
            let upiTotal = 0;
            let mixedTotal = 0;

            // Add Data Rows
            allBills.forEach((bill, index) => {
                const mode = (bill.paymentSummary.paymentMode || 'CASH').toLowerCase();
                const amount = bill.paymentSummary.paidAmount || 0;

                if (mode === 'cash') cashTotal += amount;
                else if (mode === 'card') cardTotal += amount;
                else if (mode === 'upi') upiTotal += amount;
                else if (mode === 'mixed') mixedTotal += amount;

                let refundAmount = 0;
                let returnedItemsText: string[] = [];
                
                (bill.items || []).forEach(item => {
                    if (item.returnedQty && item.returnedQty > 0) {
                        const itemRefund = item.returnedQty * (item.rate || item.unitRate || 0);
                        refundAmount += itemRefund;
                        returnedItemsText.push(`${item.itemName} (${item.returnedQty})`);
                    }
                });

                // If fully returned legacy logic
                if (bill.paymentSummary.status === 'RETURN' || bill.paymentSummary.status.toUpperCase() === 'RETURN') {
                     // For legacy full returns, if refundAmount is 0, recalculate
                     if (refundAmount === 0 && bill.items) {
                         bill.items.forEach(item => {
                             const itemRefund = (item.qty) * (item.rate || item.unitRate || 0);
                             refundAmount += itemRefund;
                             returnedItemsText.push(`${item.itemName} (${item.qty})`);
                         });
                     }
                }

                const originalAmount = bill.paymentSummary.grandTotal + refundAmount;
                const returnedItemsStr = returnedItemsText.length > 0 ? returnedItemsText.join(', ') : '-';

                const formattedDate = new Date(bill.createdAt).toLocaleDateString();
                const formattedTime = new Date(bill.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

                const billType = (bill.isIPD || (bill.patientType && bill.patientType.toUpperCase().includes('IPD'))) ? 'IPD' : 'OPD';

                const row = worksheet.addRow([
                    index + 1,
                    `${formattedDate} ${formattedTime}`,
                    bill.invoiceId,
                    billType,
                    formatPatientDisplayName({ name: bill.patientName, honorific: (bill as any).honorific }, bill, true) || 'Walk-in',
                    bill.customerPhone || '-',
                    bill.paymentSummary.paymentMode?.toUpperCase() || 'CASH',
                    originalAmount,
                    refundAmount > 0 ? -refundAmount : 0,
                    bill.paymentSummary.paidAmount || 0,
                    bill.paymentSummary.balanceDue || 0,
                    bill.paymentSummary.status,
                    returnedItemsStr
                ]);

                totalOriginalAmount += originalAmount;
                totalRefundAmount += refundAmount;
                totalPaidAmount += (bill.paymentSummary.paidAmount || 0);
                totalBalanceAmount += (bill.paymentSummary.balanceDue || 0);

                // Style data cells
                row.eachCell((cell, colNumber) => {
                    if (colNumber <= 7 || colNumber === 12 || colNumber === 13) {
                        cell.alignment = { horizontal: (colNumber === 5 || colNumber === 13) ? 'left' : 'center' };
                    } else {
                        cell.alignment = { horizontal: 'right' };
                    }

                    if (index % 2 === 0) {
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F8FAFC' } };
                    }

                    cell.border = {
                        top: { style: 'thin' },
                        left: { style: 'thin' },
                        bottom: { style: 'thin' },
                        right: { style: 'thin' }
                    };

                    if ([7, 8, 9, 10].includes(colNumber)) {
                        cell.numFmt = '₹#,##0.00';
                        if (colNumber === 8 && refundAmount > 0) {
                             cell.font = { color: { argb: 'EF4444' } }; // Red for refund
                        }
                    }
                });
            });

            // Summary Totals Row
            worksheet.addRow([]); // Blank row
            const summaryRow = worksheet.addRow([
                '', '', '', '', '', 'TOTALS:',
                totalOriginalAmount,
                totalRefundAmount > 0 ? -totalRefundAmount : 0,
                totalPaidAmount,
                totalBalanceAmount,
                '', ''
            ]);

            summaryRow.height = 25;
            summaryRow.eachCell((cell, colNumber) => {
                if (colNumber >= 6 && colNumber <= 10) {
                    cell.font = { bold: true, color: colNumber === 8 ? { argb: 'EF4444' } : undefined };
                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F1F5F9' } };
                    cell.border = {
                        top: { style: 'medium' },
                        left: { style: 'thin' },
                        bottom: { style: 'medium' },
                        right: { style: 'thin' }
                    };
                    if (colNumber > 6) cell.numFmt = '₹#,##0.00';
                }
            });

            // Payment Mode Breakdown Section
            worksheet.addRow([]); // Spacer
            const breakdownTitle = worksheet.addRow(['', '', '', '', '', 'PAYMENT MODE BREAKDOWN']);
            breakdownTitle.getCell(6).font = { bold: true, underline: true };

            const cashRow = worksheet.addRow(['', '', '', '', '', 'Total Cash :', cashTotal]);
            const cardRow = worksheet.addRow(['', '', '', '', '', 'Total Card :', cardTotal]);
            const upiRow = worksheet.addRow(['', '', '', '', '', 'Total UPI :', upiTotal]);
            const mixedRow = worksheet.addRow(['', '', '', '', '', 'Total Mixed :', mixedTotal]);
            const dueRow = worksheet.addRow(['', '', '', '', '', 'Total Due :', totalBalanceAmount]);

            [cashRow, cardRow, upiRow, mixedRow, dueRow].forEach((row, idx) => {
                row.getCell(6).alignment = { horizontal: 'left' };
                row.getCell(7).alignment = { horizontal: 'right' };
                row.getCell(7).font = { bold: true };
                row.getCell(7).numFmt = '₹#,##0.00';
                
                // Add top border to the 'Total Due' row to separate it
                if (idx === 4) {
                     row.getCell(6).border = { top: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
                     row.getCell(7).border = { top: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
                } else {
                     row.getCell(7).border = {
                         bottom: { style: 'thin' },
                         right: { style: 'thin' }
                     };
                }
            });

            worksheet.addRow([]); // Spacer
            worksheet.addRow([]); // Spacer

            // Preparation Info
            const prepRow = worksheet.addRow(['', '', '', '', '', '', '', '', 'Prepared By: Pharma Staff']);
            prepRow.getCell(9).font = { bold: true, italic: true };

            // Set Column Widths
            worksheet.columns.forEach((col, i) => {
                col.width = columns[i].width;
            });

            const buffer = await workbook.xlsx.writeBuffer();
            saveAs(new Blob([buffer]), `Pharma_Transactions_Report_${new Date().toISOString().split('T')[0]}.xlsx`);
            toast.success('Sales ledger exported');
        } catch (error) {
            console.error('Export Error:', error);
            toast.error('Export failed');
        } finally {
            setIsExporting(false);
        }
    };

    useEffect(() => {
        const fetchStats = async () => {
            try {
                const range = (startDate || endDate) ? 'custom' : '1month';
                const data = await PharmacyDashboardService.getStats(range, startDate, endDate);
                setStats(data);
            } catch (error) {
                console.error('Failed to fetch stats:', error);
            }
        };
        fetchStats();
    }, [startDate, endDate]);

    // Compute live ledger revenue and items count from currently loaded bills
    const ledgerRevenue = React.useMemo(() => {
        return bills.reduce((sum, b) => {
            const amt = b.paymentSummary?.paidAmount ?? b.paymentSummary?.grandTotal ?? 0;
            return sum + Number(amt || 0);
        }, 0);
    }, [bills]);

    const ledgerItemsCount = React.useMemo(() => {
        return bills.reduce((sum, b) => {
            const itemsCount = (b.items || []).reduce((iSum, itm) => iSum + Number(itm.qty || 1), 0);
            return sum + (itemsCount || (b.items?.length || 0));
        }, 0);
    }, [bills]);

    // Non-zero stats metrics: uses requested/period stats, with live fallback to active ledger
    const statTxnCount = (stats?.requestedStats?.billCount ?? 0) > 0 
        ? stats!.requestedStats.billCount 
        : (totalBills || bills.length);

    const statRevenue = (stats?.requestedStats?.revenue ?? 0) > 0 
        ? Math.round(stats!.requestedStats.revenue) 
        : (stats?.todayStats?.revenue && stats.todayStats.revenue > 0 ? Math.round(stats.todayStats.revenue) : Math.round(ledgerRevenue));

    const statItemsSold = (stats?.requestedStats?.itemsSold ?? 0) > 0 
        ? stats!.requestedStats.itemsSold 
        : (stats?.todayStats?.itemsSold && stats.todayStats.itemsSold > 0 ? stats.todayStats.itemsSold : ledgerItemsCount);



    return (
        <div className="space-y-4 md:space-y-6 lg:space-y-8 text-gray-900 dark:text-white w-full max-w-[100vw] overflow-x-hidden pt-2">
            
            {/* Unified Top Action Bar */}
            <div className="flex flex-col gap-2 mx-1">
                {/* Main Action Row */}
                <div className="bg-white dark:bg-gray-800 p-2 md:p-3 rounded-xl border border-gray-100 dark:border-gray-700 shadow-sm flex flex-wrap items-center gap-2 md:gap-3">
                    
                    {/* Heading */}
                    <div className="shrink-0 flex flex-col justify-center min-w-max px-1">
                        <h1 className="text-sm md:text-base font-bold text-gray-900 dark:text-white tracking-tight leading-none">Sales History</h1>
                        <p className="text-[9px] font-semibold text-gray-500 uppercase tracking-wider mt-0.5">Pharmacy Ledger</p>
                    </div>

                    <div className="hidden sm:block h-6 w-px bg-gray-200 dark:bg-gray-700 shrink-0" />

                    {/* Search Bar */}
                    <div className="relative w-36 sm:w-48 md:w-56 shrink-0">
                        <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            placeholder="Search patient, mobile..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    setDebouncedSearch(searchTerm.trim());
                                }
                            }}
                            className="w-full pl-8 pr-6 py-1.5 bg-gray-50 dark:bg-gray-700/50 border border-gray-200 dark:border-gray-600 rounded-lg text-[10px] md:text-xs font-bold focus:ring-2 focus:ring-teal-500 outline-none dark:text-white"
                        />
                        {searchTerm && (
                            <button 
                                onClick={() => {
                                    setSearchTerm('');
                                    setDebouncedSearch('');
                                }} 
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        )}
                    </div>

                    {/* Category Filter: Hospital Patients vs Walk-in Patients */}
                    <div className="flex bg-gray-100 dark:bg-gray-700/60 p-1 border border-gray-200 dark:border-gray-600 rounded-lg shadow-sm shrink-0 items-center gap-1">
                        <button
                            type="button"
                            onClick={() => {
                                setCategoryFilter('hospital');
                                setCurrentPage(1);
                            }}
                            className={`flex items-center gap-1.5 px-2.5 md:px-3 py-1 md:py-1.5 rounded-md text-[10px] md:text-xs font-black uppercase tracking-wider transition-all ${
                                categoryFilter === 'hospital'
                                    ? 'bg-teal-600 text-white shadow-sm'
                                    : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'
                            }`}
                        >
                            <User size={12} />
                            <span>Hospital</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setCategoryFilter('walkin');
                                setCurrentPage(1);
                            }}
                            className={`flex items-center gap-1.5 px-2.5 md:px-3 py-1 md:py-1.5 rounded-md text-[10px] md:text-xs font-black uppercase tracking-wider transition-all ${
                                categoryFilter === 'walkin'
                                    ? 'bg-indigo-600 text-white shadow-sm'
                                    : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'
                            }`}
                        >
                            <Users size={12} />
                            <span>Walk-in</span>
                        </button>
                    </div>

                    {/* Patient Type Filter: ALL | OPD | IPD (ONLY shown for Hospital Patients) */}
                    {categoryFilter === 'hospital' && (
                        <div className="flex bg-gray-50 dark:bg-gray-800/50 p-1 border border-gray-200 dark:border-gray-700 rounded-lg shadow-sm shrink-0">
                            {(['all', 'opd', 'ipd'] as const).map((type) => (
                                <button
                                    key={type}
                                    onClick={() => {
                                        setPatientTypeFilter(type);
                                        setCurrentPage(1);
                                    }}
                                    className={`px-2.5 md:px-3 py-1 md:py-1.5 rounded-md text-[10px] md:text-xs font-bold uppercase tracking-wider transition-all ${
                                        patientTypeFilter === type
                                            ? 'bg-teal-500 text-white shadow-sm'
                                            : 'text-gray-500 hover:text-teal-600 hover:bg-white dark:hover:bg-gray-700'
                                    }`}
                                >
                                    {type === 'all' ? 'All' : type.toUpperCase()}
                                </button>
                            ))}
                        </div>
                    )}

                    {/* Right Hand Controls Cluster: Nothing is cropped */}
                    <div className="ml-auto flex items-center gap-2 shrink-0">
                        {/* Toggle Filters & Stats Button */}
                        <button
                            onClick={() => setShowFilters(!showFilters)}
                            className={`flex items-center gap-1.5 px-2.5 md:px-3 py-1.5 rounded-lg border text-[10px] md:text-xs font-bold uppercase tracking-wider transition-colors shrink-0 ${
                                showFilters 
                                ? 'bg-teal-50 text-teal-600 border-teal-200 dark:bg-teal-900/20 dark:border-teal-900/30' 
                                : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100 dark:bg-gray-700/50 dark:border-gray-600'
                            }`}
                            title="Toggle Filters & Stats"
                        >
                            <Filter size={13} />
                            <span>{showFilters ? 'Hide Filters' : 'Filters'}</span>
                        </button>

                        {/* Filtered Total Count Badge */}
                        <div className="flex items-center gap-1.5 bg-gray-50 dark:bg-gray-700/50 border border-gray-200 dark:border-gray-600 rounded-lg px-2.5 py-1.5 shrink-0">
                            <span className="text-[9px] font-bold text-gray-400 uppercase tracking-wider">Total:</span>
                            <span className="text-[11px] md:text-xs font-black text-teal-600 dark:text-teal-400">{totalBills}</span>
                        </div>

                        {/* Pagination */}
                        <div className="flex items-center gap-1 bg-gray-50 dark:bg-gray-700/50 border border-gray-200 dark:border-gray-600 rounded-lg px-1 py-1 shrink-0">
                            <button
                                onClick={() => handlePageChange(currentPage - 1)}
                                disabled={currentPage <= 1 || loading}
                                className="p-0.5 text-gray-500 hover:text-teal-600 disabled:opacity-30 disabled:cursor-not-allowed"
                                title="Previous Page"
                            >
                                <ChevronLeft size={14} />
                            </button>
                            <span className="text-[10px] font-bold text-gray-600 dark:text-gray-300 min-w-[28px] text-center">
                                {currentPage}/{totalPages}
                            </span>
                            <button
                                onClick={() => handlePageChange(currentPage + 1)}
                                disabled={currentPage >= totalPages || loading}
                                className="p-0.5 text-gray-500 hover:text-teal-600 disabled:opacity-30 disabled:cursor-not-allowed"
                                title="Next Page"
                            >
                                <ChevronLeft size={14} className="rotate-180" />
                            </button>
                        </div>

                        {/* Export & Refresh */}
                        <button
                            onClick={handleExportExcel}
                            disabled={isExporting}
                            className="p-1.5 bg-teal-50 text-teal-600 border border-teal-100 rounded-lg hover:bg-teal-100 dark:bg-teal-900/20 dark:border-teal-900/30 transition-colors shrink-0"
                            title="Export Excel"
                        >
                            <Download size={14} />
                        </button>
                        <button
                            onClick={() => { clearApiCache(); fetchBills(currentPage); }}
                            className="p-1.5 bg-gray-50 dark:bg-gray-700/50 border border-gray-200 dark:border-gray-600 rounded-lg text-gray-500 hover:text-teal-600 transition-colors shrink-0"
                            title="Refresh"
                        >
                            <RefreshCcw size={14} className={loading ? 'animate-spin' : ''} />
                        </button>
                    </div>
                </div>

                {/* Secondary Filters & Insights Row */}
                {showFilters && (
                    <div className="bg-white dark:bg-gray-800 p-3 md:p-4 rounded-xl border border-gray-100 dark:border-gray-700 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3 md:gap-4 animate-in fade-in slide-in-from-top-2 duration-200">
                        {/* Clear Insight Stat Cards */}
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
                            <div className="flex items-center gap-2 bg-gray-50 dark:bg-gray-900/70 px-3 py-2 rounded-xl border border-gray-100 dark:border-gray-700">
                                <div className="p-1.5 bg-blue-50 dark:bg-blue-900/30 text-blue-600 rounded-lg">
                                    <Hash size={14} />
                                </div>
                                <div>
                                    <span className="text-[9px] font-bold text-gray-400 uppercase tracking-wider block">Total Txn</span>
                                    <span className="text-xs md:text-sm font-black text-gray-900 dark:text-white">{statTxnCount}</span>
                                </div>
                            </div>

                            <div className="flex items-center gap-2 bg-teal-50/60 dark:bg-teal-950/30 px-3 py-2 rounded-xl border border-teal-100 dark:border-teal-900/40">
                                <div className="p-1.5 bg-teal-100 dark:bg-teal-900/50 text-teal-700 dark:text-teal-300 rounded-lg">
                                    <IndianRupee size={14} />
                                </div>
                                <div>
                                    <span className="text-[9px] font-bold text-teal-700/70 dark:text-teal-400 uppercase tracking-wider block">Revenue</span>
                                    <span className="text-xs md:text-sm font-black text-teal-700 dark:text-teal-300">
                                        ₹{statRevenue.toLocaleString('en-IN')}
                                    </span>
                                </div>
                            </div>

                            <div className="flex items-center gap-2 bg-purple-50/60 dark:bg-purple-950/30 px-3 py-2 rounded-xl border border-purple-100 dark:border-purple-900/40">
                                <div className="p-1.5 bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 rounded-lg">
                                    <Package size={14} />
                                </div>
                                <div>
                                    <span className="text-[9px] font-bold text-purple-700/70 dark:text-purple-400 uppercase tracking-wider block">Items Sold</span>
                                    <span className="text-xs md:text-sm font-black text-purple-700 dark:text-purple-300">{statItemsSold}</span>
                                </div>
                            </div>
                        </div>

                        {/* Filter Controls: Date Range, Payment Method & Title Toggle */}
                        <div className="flex flex-wrap items-center gap-2.5">
                            {/* Start Date & End Date cleanly framed and fully readable */}
                            <div className="flex items-center gap-1.5">
                                <div className="flex items-center gap-1.5 bg-gray-50 dark:bg-gray-700/50 border border-gray-200 dark:border-gray-600 rounded-lg px-2.5 py-1.5">
                                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider shrink-0">From</span>
                                    <input 
                                        type="date" 
                                        value={startDate} 
                                        onChange={(e) => setStartDate(e.target.value)} 
                                        className="w-32 sm:w-36 bg-transparent text-xs font-bold focus:outline-none dark:text-white cursor-pointer"
                                    />
                                </div>
                                <span className="text-xs font-bold text-gray-400 shrink-0">-</span>
                                <div className="flex items-center gap-1.5 bg-gray-50 dark:bg-gray-700/50 border border-gray-200 dark:border-gray-600 rounded-lg px-2.5 py-1.5">
                                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider shrink-0">To</span>
                                    <input 
                                        type="date" 
                                        value={endDate} 
                                        onChange={(e) => setEndDate(e.target.value)} 
                                        className="w-32 sm:w-36 bg-transparent text-xs font-bold focus:outline-none dark:text-white cursor-pointer"
                                    />
                                </div>
                            </div>

                            {/* Payment Filter */}
                            <div className="relative">
                                <select
                                    className="w-36 bg-gray-50 dark:bg-gray-700/50 border border-gray-200 dark:border-gray-600 rounded-lg px-3 py-2 text-xs font-bold outline-none focus:ring-2 focus:ring-teal-500 dark:text-white cursor-pointer appearance-none"
                                    value={paymentFilter}
                                    onChange={e => setPaymentFilter(e.target.value)}
                                >
                                    <option>All Methods</option>
                                    <option>Cash</option>
                                    <option>Card</option>
                                    <option>UPI</option>
                                    <option>Mixed</option>
                                    <option>Credit</option>
                                </select>
                                <ChevronLeft className="w-3.5 h-3.5 text-gray-400 absolute right-2.5 top-1/2 -translate-y-1/2 -rotate-90 pointer-events-none" />
                            </div>

                            {/* Title Toggle in Row 2 */}
                            <button
                                type="button"
                                onClick={() => setShowHonorificInReceipts(!showHonorificInReceipts)}
                                className={`px-2.5 py-2 rounded-lg border text-xs font-bold transition-colors shrink-0 ${
                                    showHonorificInReceipts
                                        ? 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-900/30 dark:border-teal-700 dark:text-teal-300'
                                        : 'bg-gray-50 text-gray-400 border-gray-200 dark:bg-gray-800 dark:border-gray-700'
                                }`}
                                title={showHonorificInReceipts ? 'Patient Title/Honorific: Visible on Receipt' : 'Patient Title/Honorific: Hidden'}
                            >
                                Title: {showHonorificInReceipts ? 'ON' : 'OFF'}
                            </button>

                            {/* Reset Filters Button */}
                            {(startDate || endDate || paymentFilter !== 'All Methods') && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setStartDate('');
                                        setEndDate('');
                                        setPaymentFilter('All Methods');
                                    }}
                                    className="px-2.5 py-2 text-xs font-bold text-rose-600 bg-rose-50 dark:bg-rose-900/20 rounded-lg hover:bg-rose-100 transition-colors shrink-0"
                                    title="Reset active filters"
                                >
                                    Reset
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* Transactions Table */}
            {loading ? (
                <PharmacyTableSkeleton rows={8} />
            ) : (
                <div className="w-full max-w-full bg-white dark:bg-gray-800 rounded-xl md:rounded-3xl border border-gray-100 dark:border-gray-700 overflow-hidden shadow-sm mx-1">
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[1000px]">
                            <thead>
                                <tr className="bg-gray-50 dark:bg-gray-700/30 border-b border-gray-100 dark:border-gray-700">
                                    <th className="px-4 md:px-6 py-4 md:py-5 text-left text-[10px] md:text-xs font-black text-gray-400 uppercase tracking-widest">Invoice ID</th>
                                    {categoryFilter !== 'walkin' && (
                                        <th className="px-3 md:px-4 py-4 md:py-5 text-left text-[10px] md:text-xs font-black text-gray-400 uppercase tracking-widest">Type</th>
                                    )}
                                    <th className="px-4 md:px-6 py-4 md:py-5 text-left text-[10px] md:text-xs font-black text-gray-400 uppercase tracking-widest">Date</th>
                                    <th className="px-4 md:px-6 py-4 md:py-5 text-left text-[10px] md:text-xs font-black text-gray-400 uppercase tracking-widest">Patient</th>
                                    <th className="px-4 md:px-6 py-4 md:py-5 text-left text-[10px] md:text-xs font-black text-gray-400 uppercase tracking-widest">Items</th>
                                    <th className="px-4 md:px-6 py-4 md:py-5 text-right text-[10px] md:text-xs font-black text-gray-400 uppercase tracking-widest">Amount</th>
                                    <th className="px-4 md:px-6 py-4 md:py-5 text-center text-[10px] md:text-xs font-black text-gray-400 uppercase tracking-widest">Status</th>
                                    <th className="px-4 md:px-6 py-4 md:py-5 text-center text-[10px] md:text-xs font-black text-gray-400 uppercase tracking-widest md:w-32">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50 dark:divide-gray-700/50">
                                {bills.length === 0 ? (
                                    <tr>
                                        <td colSpan={categoryFilter === 'walkin' ? 7 : 8} className="px-8 py-12 text-center">
                                            <div className="flex flex-col items-center gap-3 text-gray-400">
                                                <FileText className="w-12 h-12 opacity-10" />
                                                <p className="text-xs font-black uppercase tracking-widest">No Records Found</p>
                                            </div>
                                        </td>
                                    </tr>
                                ) : (
                                    bills.map((bill) => {
                                        let refundAmount = 0;
                                        let returnedCount = 0;
                                        (bill.items || []).forEach(item => {
                                            if (item.returnedQty && item.returnedQty > 0) {
                                                refundAmount += (item.returnedQty * (item.rate || item.unitRate || 0));
                                                returnedCount += item.returnedQty;
                                            }
                                        });

                                        if ((bill.paymentSummary.status === 'RETURN' || bill.paymentSummary.status.toUpperCase() === 'RETURN') && refundAmount === 0) {
                                             if (bill.items) {
                                                 bill.items.forEach(item => {
                                                     refundAmount += ((item.qty) * (item.rate || item.unitRate || 0));
                                                     returnedCount += item.qty;
                                                 });
                                             }
                                        }

                                        const originalAmount = bill.paymentSummary.grandTotal + refundAmount;

                                        return (
                                        <tr key={bill._id} className="group hover:bg-gray-50 dark:hover:bg-gray-700/20">
                                            <td className="px-4 md:px-6 py-5">
                                                <div className="flex items-center gap-2">
                                                    <div className="p-2 bg-teal-50 dark:bg-teal-900/20 text-teal-600 rounded-xl">
                                                        <Hash size={14} />
                                                    </div>
                                                    <div>
                                                        <span className="font-black text-xs text-gray-900 dark:text-white uppercase tracking-tight">{bill.invoiceId}</span>
                                                        <div className="mt-0.5">
                                                            {((bill as any).prescriptionSource === 'DOCTOR_DIGITAL' || bill.orderId || ((bill as any).notes && /PHARMA-\d+/i.test((bill as any).notes))) ? (
                                                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[8px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200/60 dark:border-emerald-800/40">
                                                                    🩺 Doctor Presc.
                                                                </span>
                                                            ) : (
                                                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[8px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-200/60 dark:border-amber-800/40">
                                                                    📝 Direct Slip
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            </td>
                                            {categoryFilter !== 'walkin' && (
                                                <td className="px-3 md:px-4 py-5">
                                                    <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-widest shadow-sm ${
                                                        bill.isIPD || (bill.patientType && bill.patientType.toUpperCase().includes('IPD'))
                                                            ? 'bg-blue-50 text-blue-600 border border-blue-100/50 dark:bg-blue-900/20 dark:text-blue-400 dark:border-blue-800/30'
                                                            : 'bg-emerald-50 text-emerald-600 border border-emerald-100/50 dark:bg-emerald-900/20 dark:text-emerald-400 dark:border-emerald-800/30'
                                                    }`}>
                                                        {bill.isIPD || (bill.patientType && bill.patientType.toUpperCase().includes('IPD')) ? 'IPD' : 'OPD'}
                                                    </span>
                                                </td>
                                            )}
                                            <td className="px-4 md:px-6 py-5">
                                                <span className="font-bold text-xs text-gray-500 uppercase">{bill.createdAt ? new Date(bill.createdAt).toLocaleDateString() : '-'}</span>
                                                <span className="block text-[10px] font-black text-gray-400">{bill.createdAt ? new Date(bill.createdAt).toLocaleTimeString() : ''}</span>
                                            </td>
                                            <td className="px-6 md:px-8 py-5">
                                                <div>
                                                    <p className="font-black text-xs text-gray-900 dark:text-white uppercase tracking-tight">
                                                        {formatPatientDisplayName(
                                                            {
                                                                name: bill.patientName || bill.patientDetails?.name || (typeof bill.patient === 'object' ? bill.patient?.name : undefined),
                                                                honorific: (bill as any).honorific || (bill as any).patientHonorific || bill.patientDetails?.honorific || (typeof bill.patient === 'object' ? bill.patient?.honorific : undefined)
                                                            },
                                                            bill,
                                                            true,
                                                            showHonorificInReceipts
                                                        )}
                                                    </p>
                                                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mt-0.5">{bill.customerPhone || '-'}</p>
                                                </div>
                                            </td>
                                            <td className="px-6 md:px-8 py-5">
                                                <span className="px-3 py-1 bg-gray-100 dark:bg-gray-700 rounded-full text-[10px] font-black text-gray-500 uppercase inline-block">
                                                    {bill.items?.length || 0} SKUS
                                                </span>
                                                {returnedCount > 0 && (
                                                    <span className="px-3 py-1 bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-400 rounded-full text-[10px] font-black uppercase inline-block ml-2 mt-1 sm:mt-0">
                                                        {returnedCount} Returned
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-6 md:px-8 py-5 text-right">
                                                <p className="font-black text-sm text-gray-900 dark:text-white">₹{Math.round(originalAmount || 0).toLocaleString()}</p>
                                                {refundAmount > 0 ? (
                                                    <p className="text-[10px] font-bold text-red-500 uppercase tracking-widest mt-0.5">-₹{Math.round(refundAmount).toLocaleString()} (Refund)</p>
                                                ) : (
                                                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mt-0.5">{bill.paymentSummary?.paymentMode || 'CASH'}</p>
                                                )}
                                            </td>
                                            <td className="px-6 md:px-8 py-5 text-center">
                                                <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black uppercase tracking-widest ${
                                                    bill.paymentSummary?.status === 'CHARGED TO IPD' || (bill as any).status === 'CHARGED TO IPD'
                                                        ? 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/30 dark:text-amber-300'
                                                        : bill.paymentSummary?.status === 'Paid' || bill.paymentSummary?.status === 'PAID' || (bill as any).status === 'PAID'
                                                        ? ((bill.paymentSummary?.paymentMode as any) === 'IPD SETTLED' || (bill as any).mode === 'IPD SETTLED'
                                                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300'
                                                            : 'bg-teal-50 text-teal-600 border border-teal-100 dark:bg-teal-900/20 dark:border-teal-900/30')
                                                        : bill.paymentSummary?.status === 'Partial'
                                                        ? 'bg-blue-50 text-blue-600 border border-blue-100 dark:bg-blue-900/20 dark:border-blue-900/30'
                                                        : bill.paymentSummary?.status?.toUpperCase() === 'RETURN'
                                                        ? 'bg-red-50 text-red-600 border border-red-100 dark:bg-red-900/20 dark:border-red-900/30'
                                                        : 'bg-rose-50 text-rose-600 border border-rose-100 dark:bg-rose-900/20 dark:border-rose-900/30'
                                                }`}>
                                                    <span className={`w-1.5 h-1.5 rounded-full ${
                                                        bill.paymentSummary?.status === 'CHARGED TO IPD' || (bill as any).status === 'CHARGED TO IPD'
                                                            ? 'bg-amber-500'
                                                            : bill.paymentSummary?.status === 'Paid' || bill.paymentSummary?.status === 'PAID' || (bill as any).status === 'PAID'
                                                            ? 'bg-teal-500'
                                                            : 'bg-rose-500'
                                                    }`} />
                                                    {bill.paymentSummary?.status === 'CHARGED TO IPD' || (bill as any).status === 'CHARGED TO IPD'
                                                        ? 'CHARGED TO IPD'
                                                        : (bill.paymentSummary?.status || (bill as any).status || 'PENDING')}
                                                </span>
                                            </td>
                                            <td className="px-6 md:px-8 py-5 text-center">
                                                <div className="flex items-center justify-center gap-1.5">
                                                    <button
                                                        onClick={() => setSelectedBill(bill)}
                                                        className="p-2 bg-teal-50 text-teal-600 rounded-xl hover:bg-teal-100 transition-colors"
                                                        title="View Invoice"
                                                    >
                                                        <Eye size={15} />
                                                    </button>
                                                    <button
                                                        onClick={() => handleOpenFullEditInvoice(bill)}
                                                        className="p-2 bg-blue-50 text-blue-600 rounded-xl hover:bg-blue-100 dark:bg-blue-900/20 dark:text-blue-400 transition-colors"
                                                        title="Edit Payment Mode, Status & Medicines"
                                                    >
                                                        <Pencil size={15} />
                                                    </button>
                                                    <button
                                                        onClick={() => handleOpenTransferModal(bill)}
                                                        className="p-2 bg-indigo-50 text-indigo-600 rounded-xl hover:bg-indigo-100 dark:bg-indigo-900/20 dark:text-indigo-400 transition-colors"
                                                        title={`Transfer OPD ⇄ IPD (Current: ${bill.patientType === 'IPD' || (bill as any).isIPD ? 'IPD' : 'OPD'})`}
                                                    >
                                                        <ArrowLeftRight size={15} />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    )})
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Pagination Controls Removed from Bottom */}
                </div>
            )}

            {/* Hidden Print Component - Optimized for react-to-print */}
            <div style={{ position: 'fixed', top: '-10000px', left: '-10000px', opacity: 0, pointerEvents: 'none', zIndex: -100 }}>
                <div ref={printRef}>
                    {billToPrint && (
                        <PharmacyBillPrint
                            billData={billToPrint}
                            shopDetails={shopDetails}
                        />
                    )}
                </div>
            </div>

            {/* View Modal */}
            {
                selectedBill && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
                        <div className="bg-white rounded-2xl md:rounded-3xl shadow-2xl w-full max-w-[900px] max-h-[90vh] flex flex-col relative overflow-hidden">
                            {/* Header */}
                            <div className="bg-white border-b z-10 p-3 md:p-4 shrink-0 flex flex-wrap justify-between items-center gap-3 text-black">
                                <h3 className="font-black uppercase tracking-wider text-sm">Invoice Details</h3>
                                <div className="flex items-center gap-2 flex-wrap">
                                    {/* Header & Footer Toggle */}
                                    <button
                                        onClick={() => setPrintWithHeader(!printWithHeader)}
                                        className={`flex items-center gap-1.5 px-3 py-1.5 border rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors ${
                                            printWithHeader
                                                ? 'bg-indigo-50 text-indigo-600 border-indigo-200 hover:bg-indigo-100'
                                                : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'
                                        }`}
                                        title={printWithHeader ? 'Header & Footer ON – click to toggle off' : 'Header & Footer OFF – click to toggle on'}
                                    >
                                        <LayoutTemplate size={13} />
                                        <span>Header &amp; Footer</span>
                                        <span className={`ml-0.5 px-1.5 py-0.5 rounded text-[9px] font-black ${
                                            printWithHeader ? 'bg-indigo-200 text-indigo-700' : 'bg-gray-200 text-gray-500'
                                        }`}>{printWithHeader ? 'ON' : 'OFF'}</span>
                                    </button>

                                    {/* Title / Honorific Toggle */}
                                    <button
                                        type="button"
                                        onClick={() => setShowHonorificInReceipts(!showHonorificInReceipts)}
                                        className={`flex items-center gap-1.5 px-3 py-1.5 border rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors ${
                                            showHonorificInReceipts
                                                ? 'bg-teal-50 text-teal-700 border-teal-200 hover:bg-teal-100 dark:bg-teal-900/30'
                                                : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'
                                        }`}
                                        title={showHonorificInReceipts ? 'Patient Title/Honorific: Visible' : 'Patient Title/Honorific: Hidden'}
                                    >
                                        <span>Title</span>
                                        <span className={`ml-0.5 px-1.5 py-0.5 rounded text-[9px] font-black ${
                                            showHonorificInReceipts ? 'bg-teal-200 text-teal-800' : 'bg-gray-200 text-gray-500'
                                        }`}>{showHonorificInReceipts ? 'ON' : 'OFF'}</span>
                                    </button>

                                    {/* Discount Name & Reason Toggle */}
                                    {((selectedBill?.paymentSummary?.discount || 0) > 0 || Boolean((selectedBill as any)?.paymentSummary?.discountName || (selectedBill as any)?.paymentSummary?.discountReason || (selectedBill as any)?.discountName || (selectedBill as any)?.discountReason)) && (
                                        <button
                                            type="button"
                                            onClick={() => setShowDiscountMeta(!showDiscountMeta)}
                                            className={`flex items-center gap-1.5 px-3 py-1.5 border rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors ${
                                                showDiscountMeta
                                                    ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100 dark:bg-amber-900/30'
                                                    : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'
                                            }`}
                                            title={showDiscountMeta ? 'Discount Name & Reason: Visible' : 'Discount Name & Reason: Hidden'}
                                        >
                                            <span>Discount Info</span>
                                            <span className={`ml-0.5 px-1.5 py-0.5 rounded text-[9px] font-black ${
                                                showDiscountMeta ? 'bg-amber-200 text-amber-900' : 'bg-gray-200 text-gray-500'
                                            }`}>{showDiscountMeta ? 'ON' : 'OFF'}</span>
                                        </button>
                                    )}

                                    {/* Manual WhatsApp Button */}
                                    {selectedBill && (
                                        <WhatsAppSendButton
                                            hospitalId={hospitalId}
                                            department="pharma"
                                            targetRef={modalPrintRef}
                                            phoneNumber={selectedBill.customerPhone || (selectedBill as any).phone || (selectedBill as any).mobile || ''}
                                            documentName={`Invoice_${selectedBill.invoiceId || 'Pharmacy'}.pdf`}
                                            caption={pharmaInvoiceCaption}
                                            showCheckbox={false}
                                            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#25D366] hover:bg-[#20bd5a] text-white rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors shadow-xs"
                                        />
                                    )}

                                    {/* Edit Bill & Medicines Button */}
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (selectedBill) {
                                                handleOpenFullEditInvoice(selectedBill);
                                            }
                                        }}
                                        className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer"
                                        title="Edit Payment Mode, Status & Medicines on Bill"
                                    >
                                        <Pencil size={13} />
                                        <span>Edit Bill</span>
                                    </button>

                                    {/* Transfer OPD <-> IPD Button */}
                                    <button
                                        type="button"
                                        onClick={() => selectedBill && handleOpenTransferModal(selectedBill)}
                                        className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer"
                                        title="Transfer Bill Type (OPD ⇄ IPD)"
                                    >
                                        <ArrowLeftRight size={13} />
                                        <span>Transfer {selectedBill.patientType === 'IPD' || (selectedBill as any).isIPD ? 'to OPD' : 'to IPD'}</span>
                                    </button>

                                    {/* Print Now Button */}
                                    <button
                                        onClick={() => { if (selectedBill) onPrintClick(selectedBill); }}
                                        className="flex items-center gap-1.5 px-3 py-1.5 bg-teal-500 hover:bg-teal-600 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors"
                                        title="Print Invoice"
                                    >
                                        <Printer size={13} />
                                        <span>Print Now</span>
                                    </button>

                                    <button
                                        onClick={() => setSelectedBill(null)}
                                        className="px-4 py-1.5 bg-gray-100 hover:bg-gray-200 rounded-lg text-[10px] font-black uppercase tracking-widest text-black"
                                    >
                                        Close
                                    </button>
                                </div>
                            </div>

                            {/* Scrollable Area */}
                            <div className="flex-1 overflow-auto bg-gray-50">
                                <div className="w-full min-w-max p-2 md:p-8">
                                    <div className="bg-white shadow-lg" style={{ width: '210mm', margin: '0 auto' }} ref={modalPrintRef}>
                                        <PharmacyBillPrint
                                            billData={selectedBill}
                                            shopDetails={shopDetails}
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* Edit Patient Modal Popup */}
            {isEditPatientOpen && selectedBill && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg border border-slate-200 overflow-hidden flex flex-col animate-in zoom-in-95 duration-150">
                        {/* Header */}
                        <div className="bg-slate-900 text-white p-4 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <div className="p-2 bg-white/10 rounded-lg">
                                    <Pencil size={16} className="text-teal-400" />
                                </div>
                                <div>
                                    <h3 className="font-bold text-sm tracking-wide">Edit Bill Patient Details</h3>
                                    <p className="text-[10px] text-slate-400">Invoice #{selectedBill.invoiceId} • Updates data printed on bill</p>
                                </div>
                            </div>
                            <button
                                onClick={() => setIsEditPatientOpen(false)}
                                className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white transition-colors cursor-pointer"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Form */}
                        <form onSubmit={handleSavePatient} className="p-5 space-y-4">
                            {/* Patient Name & Title */}
                            <div>
                                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    Patient Name &amp; Title <span className="text-red-500">*</span>
                                </label>
                                <div className="grid grid-cols-4 gap-2">
                                    <select
                                        value={cleanHonorificPrefix(editForm.honorific)}
                                        onChange={(e) => {
                                            if (e.target.value === '__ADD_CUSTOM__') {
                                                const customVal = window.prompt("Enter Custom Prefix / Honorific for this hospital:");
                                                if (customVal && customVal.trim()) {
                                                    const added = cleanHonorificPrefix(customVal.trim().toUpperCase());
                                                    addHospitalCustomHonorific(added, hospitalId);
                                                    setEditForm(prev => ({ ...prev, honorific: added }));
                                                    toast.success(`Custom prefix "${added}" added for this hospital`);
                                                }
                                            } else {
                                                setEditForm(prev => ({ ...prev, honorific: cleanHonorificPrefix(e.target.value) }));
                                            }
                                        }}
                                        className="col-span-1 border border-slate-300 rounded-lg px-2 py-2 text-xs font-bold text-slate-800 bg-white focus:ring-2 focus:ring-teal-500 focus:outline-none cursor-pointer"
                                    >
                                        <option value="">Title</option>
                                        {getHospitalHonorificItems(hospitalId).map((opt) => (
                                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                                        ))}
                                        {editForm.honorific && !getHospitalHonorificItems(hospitalId).some(h => h.value.toLowerCase() === editForm.honorific.toLowerCase()) && (
                                            <option value={cleanHonorificPrefix(editForm.honorific)}>{cleanHonorificPrefix(editForm.honorific).toUpperCase()}</option>
                                        )}
                                        <option value="__ADD_CUSTOM__" className="font-bold text-teal-600">
                                            + Add Custom...
                                        </option>
                                    </select>
                                    <input
                                        type="text"
                                        required
                                        value={editForm.patientName}
                                        onChange={(e) => setEditForm(prev => ({ ...prev, patientName: e.target.value }))}
                                        placeholder="Full Name"
                                        className="col-span-3 border border-slate-300 rounded-lg px-3 py-2 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                                    />
                                </div>
                            </div>

                            {/* Phone & Patient Type */}
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                                        Phone Number
                                    </label>
                                    <input
                                        type="tel"
                                        value={editForm.customerPhone}
                                        onChange={(e) => setEditForm(prev => ({ ...prev, customerPhone: e.target.value }))}
                                        placeholder="e.g. 9876543210"
                                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                                    />
                                </div>

                                <div>
                                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1 flex items-center justify-between">
                                        <span>Patient Type</span>
                                       
                                    </label>
                                    <input
                                        type="text"
                                        value={editForm.patientType}
                                        readOnly
                                        disabled
                                        title="Patient type is locked. Use the Transfer Patient action to move between OPD and IPD."
                                        className="w-full border border-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg px-3 py-2 text-xs font-bold text-slate-500 cursor-not-allowed select-none outline-none"
                                    />
                                </div>
                            </div>

                            {/* Doctor Name & MRN */}
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                                        Prescribed / Doctor Name
                                    </label>
                                    <input
                                        type="text"
                                        value={editForm.doctorName}
                                        onChange={(e) => setEditForm(prev => ({ ...prev, doctorName: e.target.value }))}
                                        placeholder="e.g. Dr. Ramesh or Outside Doctor"
                                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                                    />
                                </div>

                                <div>
                                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                                        MRN / Token ID
                                    </label>
                                    <input
                                        type="text"
                                        value={editForm.mrn}
                                        onChange={(e) => setEditForm(prev => ({ ...prev, mrn: e.target.value }))}
                                        placeholder="e.g. MRN-12345"
                                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                                    />
                                </div>
                            </div>

                            {/* Patient Address */}
                            <div>
                                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    Patient Address
                                </label>
                                <textarea
                                    rows={2}
                                    value={editForm.patientAddress}
                                    onChange={(e) => setEditForm(prev => ({ ...prev, patientAddress: e.target.value }))}
                                    placeholder="City, State / Full Address"
                                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-teal-500 focus:outline-none resize-none"
                                />
                            </div>

                            {/* Actions */}
                            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                                <button
                                    type="button"
                                    onClick={() => setIsEditPatientOpen(false)}
                                    className="px-4 py-2 border border-slate-300 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                                    disabled={isSavingPatient}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSavingPatient}
                                    className="px-5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-bold uppercase tracking-wider transition-colors shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                    {isSavingPatient ? (
                                        <>
                                            <Loader2 size={13} className="animate-spin" />
                                            <span>Saving...</span>
                                        </>
                                    ) : (
                                        <>
                                            <CheckCircle2 size={13} />
                                            <span>Save &amp; Update Bill</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Transfer OPD <-> IPD Modal */}
            {isTransferModalOpen && (
                <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
                    <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-sm sm:max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-4 animate-in fade-in zoom-in-95 duration-150">
                        {/* Header */}
                        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                            <div className="flex items-center gap-2">
                                <div className="p-1.5 bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-400 rounded-lg">
                                    <ArrowLeftRight size={15} />
                                </div>
                                <div>
                                    <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                                        Transfer Bill: OPD ⇄ IPD
                                    </h3>
                                    <p className="text-[10px] text-slate-500">Syncs across all hospital portals</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => !transferSubmitting && setIsTransferModalOpen(false)}
                                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                                <X size={16} />
                            </button>
                        </div>

                        {/* Content */}
                        <div className="p-4 space-y-3.5">
                            {transferLoading ? (
                                <div className="py-8 flex flex-col items-center justify-center gap-2">
                                    <Loader2 size={24} className="animate-spin text-indigo-600" />
                                    <p className="text-[11px] font-bold text-slate-500">Checking admissions...</p>
                                </div>
                            ) : transferEligibility ? (
                                <>
                                    {/* Transfer Target Flow */}
                                    <div className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700">
                                        <div className="min-w-0 pr-2">
                                            <div className="text-[11px] font-black text-slate-900 dark:text-white truncate">
                                                {transferEligibility.invoiceNo}
                                            </div>
                                            <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                                                <span className="font-bold text-slate-800 dark:text-slate-200">
                                                    {(transferEligibility.patientName && transferEligibility.patientName !== 'Patient' && transferEligibility.patientName !== 'IPD Patient')
                                                        ? transferEligibility.patientName
                                                        : (transferBill?.patientName || 'Patient')}
                                                </span>
                                                {' '}•{' '}
                                                <span className="font-bold text-teal-600">₹{Math.round(transferEligibility.amount || transferBill?.paymentSummary?.grandTotal || 0).toLocaleString()}</span>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                                                transferEligibility.currentType === 'OPD'
                                                    ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300'
                                                    : 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300'
                                            }`}>
                                                {transferEligibility.currentType}
                                            </span>
                                            <ArrowRight size={13} className="text-slate-400 shrink-0" />
                                            <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ring-1 ${
                                                transferEligibility.targetType === 'OPD'
                                                    ? 'bg-blue-100 text-blue-800 ring-blue-500/30'
                                                    : 'bg-purple-100 text-purple-800 ring-purple-500/30'
                                            }`}>
                                                {transferEligibility.targetType}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Admission Selection (When transferring OPD -> IPD) */}
                                    {transferEligibility.targetType === 'IPD' && (
                                        <div className="space-y-1.5">
                                            <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1">
                                                <Bed size={12} className="text-indigo-600" />
                                                <span>Link Inpatient Admission (Optional):</span>
                                            </label>

                                            {transferEligibility.admissions && transferEligibility.admissions.length > 0 ? (
                                                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                                                    {transferEligibility.admissions.map((adm) => (
                                                        <label
                                                            key={adm._id}
                                                            className={`flex items-center justify-between p-2 rounded-lg border cursor-pointer text-[11px] transition-colors ${
                                                                selectedAdmissionId === adm._id
                                                                    ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/30 ring-1 ring-indigo-600 font-bold'
                                                                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50'
                                                            }`}
                                                        >
                                                            <div className="flex items-center gap-2 truncate">
                                                                <input
                                                                    type="radio"
                                                                    name="admissionChoice"
                                                                    value={adm._id}
                                                                    checked={selectedAdmissionId === adm._id}
                                                                    onChange={() => setSelectedAdmissionId(adm._id)}
                                                                    className="text-indigo-600 focus:ring-indigo-500 text-xs"
                                                                />
                                                                <span className="truncate">{adm.admissionId} • {adm.roomNo}</span>
                                                            </div>
                                                            <span className="text-[9px] uppercase px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded font-bold text-slate-600 shrink-0">
                                                                {adm.status}
                                                            </span>
                                                        </label>
                                                    ))}
                                                </div>
                                            ) : (
                                                <div className="p-2 bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/40 rounded-lg text-[11px] text-indigo-800 dark:text-indigo-300 flex items-center gap-2">
                                                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
                                                    <span>No active IPD admission. Will convert as Direct Inpatient bill.</span>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Multi-Portal Consequences List - Sleek & Compact */}
                                    <div className="space-y-1.5">
                                        <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                                            <ShieldAlert size={12} className="text-amber-500" />
                                            <span>Multi-Portal Impact:</span>
                                        </div>
                                        <div className="p-2.5 bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/60 rounded-xl grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-amber-950 dark:text-amber-300">
                                            {transferEligibility.consequences.map((c, idx) => (
                                                <div key={idx} className="flex items-start gap-1.5">
                                                    <span className="text-amber-600 font-bold shrink-0">•</span>
                                                    <span className="leading-tight">{c}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </>
                            ) : null}
                        </div>

                        {/* Footer */}
                        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
                            <button
                                type="button"
                                onClick={() => setIsTransferModalOpen(false)}
                                className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 transition-colors"
                                disabled={transferSubmitting}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleExecuteTransfer}
                                disabled={transferSubmitting || transferLoading}
                                className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold uppercase tracking-wider transition-all shadow-xs flex items-center gap-1.5 disabled:opacity-50"
                            >
                                {transferSubmitting ? (
                                    <>
                                        <Loader2 size={13} className="animate-spin" />
                                        <span>Transferring...</span>
                                    </>
                                ) : (
                                    <>
                                        <ArrowLeftRight size={13} />
                                        <span>Confirm Transfer to {transferEligibility?.targetType || ''}</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Full Invoice & Medicines Edit Modal */}
            <FullInvoiceEditModal
                isOpen={isFullEditModalOpen}
                onClose={() => {
                    setIsFullEditModalOpen(false);
                    setBillToEdit(null);
                }}
                bill={billToEdit}
                hospitalId={hospitalId}
                onSuccess={(updatedBill?: any) => {
                    clearApiCache();
                    fetchBills(currentPage);
                    if (updatedBill) {
                        setSelectedBill(updatedBill);
                    }
                }}
            />
        </div>
    );
};

export default TransactionsPage;

