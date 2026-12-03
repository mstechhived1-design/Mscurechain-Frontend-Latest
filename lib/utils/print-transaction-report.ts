import { formatPatientNameWithPrefix, formatDoctorName, formatPatientDisplayName } from '@/lib/utils/name-utils';
import { calculateExactAge, formatReportDateTime } from '@/lib/utils/date-utils';
import { computeAgeFromDob } from '@/lib/print-utils';
import { formatDiscountMetaHtml } from '@/lib/utils/discount-utils';

export const numberToWords = (num: number): string => {
    if (num === 0) return "Zero Only";
    const safeNum = Math.round(Math.abs(Number(num) || 0));
    if (safeNum === 0) return "Zero Only";

    const a = [
      "", "One ", "Two ", "Three ", "Four ", "Five ", "Six ", "Seven ", "Eight ", "Nine ", "Ten ",
      "Eleven ", "Twelve ", "Thirteen ", "Fourteen ", "Fifteen ", "Sixteen ", "Seventeen ", "Eighteen ", "Nineteen "
    ];
    const b = [
      "", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"
    ];

    const inWords = (n: any): string => {
      if (n < 20) return a[n];
      if (n < 100) return b[Math.floor(n / 10)] + (n % 10 !== 0 ? " " + a[n % 10] : "");
      if (n < 1000) return a[Math.floor(n / 100)] + "Hundred " + (n % 100 !== 0 ? "and " + inWords(n % 100) : "");
      if (n < 100000) return inWords(Math.floor(n / 1000)) + "Thousand " + (n % 1000 !== 0 ? inWords(n % 1000) : "");
      if (n < 10000000) return inWords(Math.floor(n / 100000)) + "Lakh " + (n % 100000 !== 0 ? inWords(n % 100000) : "");
      return inWords(Math.floor(n / 10000000)) + "Crore " + (n % 10000000 !== 0 ? inWords(n % 10000000) : "");
    };

    const words = inWords(safeNum).trim() + " Rupees Only";
    return num < 0 ? "Minus " + words : words;
};

const formatDate = (d: any) => {
    if (!d) return '';
    const date = new Date(d);
    if (isNaN(date.getTime())) return '';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    
    // Format: 27-Apr-2026 19:30
    return `${String(date.getDate()).padStart(2, '0')}-${months[date.getMonth()]}-${date.getFullYear()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
};

const formatDateTime = (d: any, fallback?: any) => formatReportDateTime(d, fallback);

const REPORT_DOCUMENT_STYLES = `
    @page {
        size: A4;
        margin: 5mm 8mm;
        @bottom-right {
            content: "Page " counter(page) " of " counter(pages);
        }
    }
    body { font-family: 'Helvetica', 'Arial', sans-serif; margin: 0; padding: 0; color: #000; }
    .header-table { width: 100%; border-bottom: 2px solid #000; margin-bottom: 10px; }
    .hospital-name { font-size: 20px; font-weight: bold; color: #000080; text-align: center; text-transform: uppercase; margin: 0 0 5px 0; }
    .hospital-address { font-size: 11px; text-align: center; margin: 0 0 3px 0; }
    .hospital-contact { font-size: 11px; text-align: center; margin: 0 0 10px 0; }
    .title-bar { 
        text-align: center; 
        border-bottom: 2px solid #000; 
        padding: 5px 0; 
        font-weight: bold; 
        font-size: 13px;
        background-color: #f8f8f8;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
    }
    .subtitle-bar {
        text-align: center;
        border-bottom: 1px solid #000;
        padding: 3px 0;
        font-weight: bold;
        font-size: 13px;
        background-color: #f8f8f8;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
    }
    .info-grid { width: 100%; border-bottom: 1px solid #ccc; font-size: 11px; padding: 6px 0; margin-bottom: 4px; }
    .info-grid td { vertical-align: top; padding: 2px 4px; line-height: 1.5; }
    .info-label { width: 120px; font-weight: 600; color: #333; }
    .data-table { width: 100%; border-collapse: collapse; font-size: 11px; margin-top: 6px; }
    .data-table th { 
        border-top: 1.5px solid #000; 
        border-bottom: 1.5px solid #000; 
        padding: 5px 4px; 
        text-align: left;
        font-weight: bold;
        background-color: #fafafa;
    }
    .data-table th.right { text-align: right; }
    .data-table td { padding: 4px 4px; vertical-align: top; line-height: 1.4; }
    .data-table td.right { text-align: right; }
    .data-table td.center { text-align: center; }
    .cat-header { 
        font-weight: bold; 
        color: #000080;
        padding-top: 10px !important;
        padding-bottom: 5px !important;
        font-size: 11.5px;
    }
    .subtotal-row { border-top: 1px solid #555; border-bottom: 1px solid #555; font-weight: bold; background-color: #f9f9f9; }
    .subtotal-row td { padding: 4px 4px; }
    .summary-section { margin-top: 10px; width: 100%; border-top: 2px solid #000; padding-top: 10px; display: flex; justify-content: space-between; }
    .words { font-weight: bold; width: 60%; }
    .totals-box { width: 35%; }
    .totals-box table { width: 100%; border-collapse: collapse; font-size: 11px; font-weight: bold; }
    .totals-box table td { padding: 3px; }
    .totals-box table td:last-child { text-align: right; }
    .receipt-section { margin-top: 15px; width: 100%; }
    .receipt-section h4 { margin: 0 0 5px 0; font-size: 12px; font-weight: bold; }
    .footer { margin-top: 60px; display: flex; justify-content: space-between; font-weight: bold; font-size: 11px; }
    .footer-bottom { margin-top: 20px; display: flex; justify-content: space-between; font-size: 10px; }
    .split-page-break {
        page-break-after: always;
        break-after: page;
        margin: 18px 0;
        padding: 6px 0;
        background: #f1f5f9;
        border-top: 2px dashed #94a3b8;
        border-bottom: 2px dashed #94a3b8;
        text-align: center;
        font-size: 10px;
        font-weight: bold;
        color: #475569;
        letter-spacing: 0.5px;
    }
    @media print {
        .split-page-break {
            height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            background: transparent !important;
            overflow: hidden;
        }
        .split-page-break span { display: none; }
    }
`;

export interface TransactionReportPrintOptions {
    isHistory?: boolean;
    isFinalBill?: boolean;
    customTitle?: string;
    invoiceNoOverride?: string;
    paymentModeSplit?: {
        modeLabel: string;
        modePaid: number;
        otherPaid: number;
    };
}

const buildReportBodyHTML = (
    hospital: any,
    patient: any,
    admission: any,
    reportData: any,
    totals: any,
    printConfig: any,
    options?: TransactionReportPrintOptions
) => {
    const fmt = (num: number) => Number(num || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const invoiceNo = options?.invoiceNoOverride || `K-PRB${new Date().getTime().toString().slice(-8)}`;
    
    const doctorCharge = reportData?.doctors?.length > 0 ? reportData.doctors[0] : null;
    let fallbackDoctor = doctorCharge?.doctorName || doctorCharge?.serviceName || '';
    if (fallbackDoctor.toLowerCase().includes('consultation')) fallbackDoctor = fallbackDoctor.replace(/consultation/i, '').trim();
    
    if (!fallbackDoctor) {
        fallbackDoctor = patient?.activeConsultation?.doctor?.user?.name || patient?.lastVisit?.doctor?.user?.name || '';
    }

    const wardCharge = reportData?.admissions?.length > 0 ? reportData.admissions[reportData.admissions.length - 1] : null;
    let fallbackBed = '';
    let fallbackWard = '';
    if (wardCharge?.chargeType) {
        const match = wardCharge.chargeType.match(/Bed\s+([^\s(]+)\s*\(([^)]+)\)/i);
        if (match) {
            fallbackBed = match[1];
            fallbackWard = match[2];
        } else {
            fallbackWard = wardCharge.chargeType;
        }
    }

    const umrNo = patient?.mrn || patient?.user?.mrn || patient?.profile?.mrn || patient?.umr || patient?.patientId || patient?.user?._id || patient?._id || '';
    const phoneNo = patient?.mobile || patient?.user?.mobile || patient?.profile?.contactNumber || patient?.profile?.phone || patient?.phone || patient?.patientDetails?.phone || '';

    const isIPD = Boolean((admission && Object.keys(admission).length > 0) || (reportData?.admissions && reportData.admissions.length > 0) || !reportData?.isOPD);
    const isActuallyDischarged = Boolean(
        /discharged/i.test(admission?.status || '') ||
        /discharged/i.test(reportData?.admission?.status || '') ||
        (options?.isFinalBill && !/active|admitted/i.test(admission?.status || '') && !/active|admitted/i.test(reportData?.admission?.status || ''))
    );
    const isDischarged = isActuallyDischarged;
    const titleBarText = options?.customTitle
        ? options.customTitle
        : (isIPD
            ? (isDischarged ? 'IP Final Bill - Detailed' : 'IP Interim Bill - Detailed')
            : 'OP Interim Bill - Detailed');

    let html = `
        <div class="receipt-container" style="padding: 5mm 8mm; box-sizing: border-box;">
        <div style="display: flex; justify-content: space-between; align-items: center; padding-bottom: 8px; border-bottom: 2px solid #000; margin-bottom: 6px;">
            <div style="width: 25%; text-align: left;">
                ${hospital.logo ? `<img src="${hospital.logo}" style="max-height: 80px; max-width: 100%;" />` : ''}
            </div>
            <div style="width: 50%; text-align: center;">
                <h1 class="hospital-name">${hospital?.name || 'HOSPITAL NAME'}</h1>
                <p class="hospital-address">${hospital?.address || ''}</p>
                <p class="hospital-contact">Phone: ${hospital?.phone || ''}</p>
            </div>
            <div style="width: 25%;"></div>
        </div>
        
        <div class="title-bar">${titleBarText}</div>
        <div class="subtitle-bar">BILL OF SUPPLY / INVOICE NO : ${invoiceNo}${options?.paymentModeSplit ? ` &nbsp;|&nbsp; MODE : ${options.paymentModeSplit.modeLabel.toUpperCase()}` : ''}</div>
        
        <table class="info-grid">
            <tr>
                <td style="width: 50%;">
                    <table style="width: 100%; border: none;">
                        <tr><td class="info-label">CIN No</td><td>: ${hospital?.cinNumber || hospital?.cin || ''}</td></tr>
                        <tr><td class="info-label">Patient Name</td><td>: <b>${formatPatientDisplayName(patient, admission)}</b></td></tr>
                        <tr><td class="info-label">Age/Sex</td><td>: ${(() => {
                            const patientDob = patient?.dob || patient?.profile?.dob || patient?.patientDetails?.dob || patient?.dateOfBirth || patient?.user?.dateOfBirth;
                            const rawAge = patient?.age || patient?.profile?.age || patient?.patientDetails?.age || patient?.user?.age;
                            const rawAgeUnit = patient?.ageUnit || patient?.profile?.ageUnit || patient?.patientDetails?.ageUnit || patient?.user?.ageUnit;
                            const computedAge = computeAgeFromDob(patientDob, rawAge, rawAgeUnit);
                            const ageText = (computedAge && computedAge !== "N/A") ? computedAge : "";
                            const rawGender = patient?.gender || patient?.profile?.gender || patient?.patientDetails?.gender || patient?.user?.gender || "";
                            const genderText = rawGender
                                ? rawGender.charAt(0).toUpperCase() + rawGender.slice(1).toLowerCase()
                                : "";
                            return [ageText, genderText].filter(Boolean).join(' / ') || 'N/A';
                        })()}</td></tr>
                        <tr><td class="info-label">S/W/D</td><td>: ${(() => {
                            const gName = reportData?.guardianName || reportData?.GuardianName || patient?.guardianName || patient?.GuardianName || patient?.profile?.GuardianName || patient?.profile?.guardianName || patient?.user?.guardianName || patient?.user?.GuardianName || patient?.caregiverName || patient?.patientDetails?.guardianName || patient?.patientDetails?.GuardianName || admission?.guardianName || '';
                            const rawMob = reportData?.guardianMobile || reportData?.GuardianMobile || patient?.guardianMobile || patient?.GuardianMobile || patient?.profile?.GuardianMobile || patient?.profile?.guardianMobile || patient?.user?.guardianMobile || admission?.guardianMobile || '';
                            const cleanMob = String(rawMob || '').trim();
                            const digits = cleanMob.replace(/\D/g, '');
                            const isValidMob = cleanMob && !['na', 'n/a', 'null', 'undefined', 'none', '-', '0'].includes(cleanMob.toLowerCase()) && digits.length >= 10;
                            if (!gName) return '';
                            return isValidMob ? `${gName} (${cleanMob})` : gName;
                        })()}</td></tr>
                        <tr><td class="info-label">Doctor</td><td>: ${formatDoctorName(admission?.doctorName || admission?.doctor?.name || fallbackDoctor || '')}</td></tr>
                        ${admission?.admissionDate ? `<tr><td class="info-label">Admission Dt</td><td>: ${formatDate(admission?.admissionDate)}</td></tr>` : ''}
                        <tr><td class="info-label">Organization</td><td>: ${admission?.organization || admission?.sponsorName || ''}</td></tr>
                        <tr><td class="info-label">Patient Type</td><td>: ${(!admission || (!admission.admissionId && !admission.ipNo && !admission.status && !reportData?.admissions?.length)) ? 'OP Patient' : (admission?.type || admission?.admissionType || 'IPD')}</td></tr>
                        <tr><td class="info-label">Secondary Dr.</td><td>: ${admission?.secondaryDoctor?.name || admission?.secondaryDoctorName || ''}</td></tr>
                        <tr><td class="info-label">Address</td><td>: ${patient?.address || patient?.patientAddress || patient?.patientDetails?.address || patient?.profile?.address || ''}</td></tr>
                        <tr><td class="info-label">Referal By</td><td>: ${
                            reportData?.doctorReference ||
                            reportData?.referredBy ||
                            admission?.doctorReference || 
                            admission?.referredBy || 
                            admission?.admissionInfo?.doctorReference ||
                            admission?.admissionInfo?.referredBy ||
                            patient?.doctorReference || 
                            patient?.referredBy || 
                            patient?.profile?.doctorReference || 
                            patient?.profile?.referredBy || 
                            patient?.patientDetails?.doctorReference ||
                            patient?.patientDetails?.referredBy ||
                            patient?.lastVisit?.doctorReference || 
                            patient?.lastVisit?.patientDetails?.doctorReference ||
                            patient?.user?.doctorReference ||
                            patient?.patientInfo?.doctorReference ||
                            patient?.patientInfo?.referredBy ||
                            ''
                        }</td></tr>
                    </table>
                </td>
                <td style="width: 50%;">
                    <table style="width: 100%; border: none;">
                        <tr><td class="info-label">GST No</td><td>: ${hospital?.gstNumber || hospital?.gst || ''}</td></tr>
                        ${admission?.admissionId ? `<tr><td class="info-label">IP No</td><td>: ${admission?.admissionId}</td></tr>` : ''}
                        <tr><td class="info-label">UMR No</td><td>: ${umrNo}</td></tr>
                        <tr><td class="info-label">Bill No</td><td>: ${invoiceNo}</td></tr>
                        <tr><td class="info-label">Bill Dt</td><td>: ${formatDate(new Date())}</td></tr>
                        ${(isDischarged && (admission?.dischargeDate || reportData?.dischargeData?.dischargeDate || reportData?.dischargeDate)) ? `
                        <tr><td class="info-label">Discharge Type</td><td>: ${admission?.dischargeType || reportData?.dischargeData?.dischargeType || reportData?.dischargeType || 'Regular'}</td></tr>
                        <tr><td class="info-label">Discharge Dt</td><td>: ${formatDate(admission?.dischargeDate || reportData?.dischargeData?.dischargeDate || reportData?.dischargeDate)}</td></tr>
                        ` : ''}
                        ${(admission?.wardName || admission?.ward?.name || admission?.bed?.wardName || admission?.bed?.type || fallbackWard) ? `<tr><td class="info-label">Ward</td><td>: ${admission?.wardName || admission?.ward?.name || admission?.bed?.wardName || admission?.bed?.type || fallbackWard}</td></tr>` : ''}
                        ${(admission?.bedNumber || admission?.bed?.bedId || admission?.bed?.number || admission?.bedId || fallbackBed) ? `<tr><td class="info-label">Bed No</td><td>: ${admission?.bedNumber || admission?.bed?.bedId || admission?.bed?.number || admission?.bedId || fallbackBed}</td></tr>` : ''}
                        <tr><td class="info-label">Phone No</td><td>: ${phoneNo}</td></tr>
                    </table>
                </td>
            </tr>
        </table>

        <table class="data-table">
            <thead>
                <tr>
                    <th style="width: 5%">S.No</th>
                    <th style="width: 12%">Code</th>
                    <!-- <th style="width: 16%">Date / Time</th> -->
                    <th style="width: 51%">Service Name</th>
                    <th class="right" style="width: 10%">Rate</th>
                    <th class="right" style="width: 10%">Qty</th>
                    <th class="right" style="width: 12%">Amount</th>
                </tr>
            </thead>
            <tbody>
    `;

    // Render logic for categories
    const sNo = 1;

    const cleanStr = (val: any, fallback: string = ''): string => {
        if (!val) return fallback;
        if (typeof val === 'string') {
            const trimmed = val.trim();
            if (trimmed === '[object Object]' || trimmed === 'object Object') return fallback;
            return trimmed;
        }
        if (typeof val === 'object') {
            return (
                cleanStr(val.testName) ||
                cleanStr(val.name) ||
                cleanStr(val.title) ||
                cleanStr(val.description) ||
                cleanStr(val.serviceName) ||
                cleanStr(val.medicineName) ||
                cleanStr(val.doctorName) ||
                cleanStr(val.chargeType) ||
                fallback
            );
        }
        return String(val);
    };

    const renderRows = (items: any[], title: string) => {
        if (!items || items.length === 0) return '';
        let rowHtml = `<tr><td colspan="6" class="cat-header">${title}</td></tr>`;
        let subtotal = 0;
        
        items.forEach((item, idx) => {
            const rawQty = item.quantity || item.visits || item.days || 1;
            const displayQty = typeof rawQty === 'string' ? rawQty : fmt(rawQty);
            const amount = item.amount || (item.rate * (typeof rawQty === 'number' ? rawQty : 1));
            subtotal += amount;
            let rawName = title.toLowerCase().includes('consultation')
                ? (item.serviceName || item.doctorName || 'Doctor Consultation')
                : (item.testName || item.serviceName || item.doctorName || item.chargeType || item.medicineName || item.description || 'Service');

            let itemRate = item.rate;
            let itemQtyDisplay = displayQty;
            const qtyMatch = String(rawName).match(/\((?:Qty\/Days|Qty|Days):\s*([0-9.]+)\)/i);
            if (qtyMatch) {
                const parsedQty = parseFloat(qtyMatch[1]);
                if (!isNaN(parsedQty) && parsedQty > 0) {
                    itemQtyDisplay = fmt(parsedQty);
                    itemRate = amount / parsedQty;
                    rawName = String(rawName).replace(/\s*\((?:Qty\/Days|Qty|Days):\s*[0-9.]+\)/i, '').trim();
                }
            }

            const displayName = title.toLowerCase().includes('consultation')
                ? formatDoctorName(cleanStr(rawName, 'Doctor Consultation'))
                : cleanStr(rawName, 'Service');

            let itemCode = cleanStr(item.code || item.serviceCode || item.testCode || item.itemCode || '');
            if (!itemCode) {
                const prefix = title.toLowerCase().includes('consultation') ? 'SVC'
                    : title.toLowerCase().includes('investigation') ? 'LAB'
                    : title.toLowerCase().includes('ward') ? 'BED'
                    : title.toLowerCase().includes('radiology') ? 'RAD'
                    : title.toLowerCase().includes('pharmacy') ? 'MED'
                    : 'SVC';
                const idSuffix = item._id ? item._id.toString().slice(-6).toUpperCase()
                    : (item.id && typeof item.id === 'string' && item.id.length >= 4) ? item.id.slice(-6).toUpperCase()
                    : `${idx + 1}`;
                itemCode = prefix === 'BED' ? `BED${idx + 1}` : `${prefix}${idSuffix}`;
            }

            const itemDateVal = item.date || item.dateTime || item.createdAt || item.startDate || admission?.admissionDate;
            const itemDateTimeFormatted = formatDateTime(itemDateVal);

            rowHtml += `
                <tr>
                    <td class="center">${idx + 1}</td>
                    <td>${itemCode}</td>
                    <!-- <td style="font-size: 9px; white-space: nowrap;">${itemDateTimeFormatted}</td> -->
                    <td>${displayName}</td>
                    <td class="right">${fmt(itemRate)}</td>
                    <td class="right">${itemQtyDisplay}</td>
                    <td class="right">${fmt(amount)}</td>
                </tr>
            `;
        });
        
        rowHtml += `
            <tr class="subtotal-row">
                <td colspan="5" class="right">Sub Total :</td>
                <td class="right">${fmt(subtotal)}</td>
            </tr>
        `;
        return rowHtml;
    };

    const cfg = {
        consultations: printConfig?.consultations !== false,
        investigations: printConfig?.investigations !== false,
        wards: printConfig?.wards !== false,
        radiology: printConfig?.radiology !== false,
        services: printConfig?.services !== false,
        pharmacy: printConfig?.pharmacy !== false,
        receipts: printConfig?.receipts !== false,
    };

    if (cfg.consultations) html += renderRows(reportData.doctors, 'Consultation Charges');
    if (cfg.investigations) html += renderRows(reportData.diags, 'INVESTIGATION CHARGES');
    if (cfg.wards) html += renderRows(reportData.admissions, 'Ward Charges');
    
    // Add radiology if present and enabled
    if (cfg.radiology) {
        const rads = reportData.rads || [];
        html += renderRows(rads, 'Radiology Charges');
    }
    
    if (cfg.services) html += renderRows(reportData.services, 'SERVICE CHARGES');
    if (cfg.pharmacy) html += renderRows(reportData.meds, 'PHARMACY CHARGES');

    html += `
            </tbody>
        </table>
        
        <div class="summary-section">
            <div class="words">
                Rupees In : ${numberToWords(
                    options?.paymentModeSplit
                        ? options.paymentModeSplit.modePaid
                        : (totals.balance > 0 ? totals.balance : (totals.grandTotal - (totals.discount || 0)))
                )}
                <br/><br/>
                <span style="font-weight: normal;">Reason : </span>
            </div>
            <div class="totals-box">
                <table>
                    <tr><td>Grand Total :</td><td>${fmt(totals.grandTotal)}</td></tr>
                    ${(totals.discount && totals.discount > 0) ? (() => {
                        const dMetaHtml = formatDiscountMetaHtml(totals.discountName, totals.discountReason);
                        return `<tr style="color:#c0392b;"><td>(-) Discount / Adj. :${dMetaHtml ? `<div style="font-size:9px; color:#1e293b; font-weight:700; margin-top:2px;">${dMetaHtml}</div>` : ''}</td><td>- ${fmt(totals.discount)}</td></tr>`;
                    })() : ''}
                    <tr style="font-weight:bold; border-top: 1px solid #333;"><td>After Discount :</td><td>${fmt(totals.grandTotal - (totals.discount || 0))}</td></tr>
                    ${options?.paymentModeSplit ? `
                        <tr><td>(-) Paid (${options.paymentModeSplit.modeLabel}) :</td><td>- ${fmt(options.paymentModeSplit.modePaid)}</td></tr>
                        ${options.paymentModeSplit.otherPaid > 0 ? `<tr><td>(-) Paid (Other Modes) :</td><td>- ${fmt(options.paymentModeSplit.otherPaid)}</td></tr>` : ''}
                    ` : `
                        <tr><td>(-) Paid Amt :</td><td>- ${fmt(totals.totalPaid)}</td></tr>
                    `}
                    <tr style="font-weight:bold; border-top: 1px solid #333;"><td>Balance Amt :</td><td>${fmt(totals.balance)}</td></tr>
                </table>
            </div>
        </div>
    `;

    if (cfg.receipts && reportData.payments && reportData.payments.length > 0) {
        html += `
            <div class="receipt-section">
                <div style="border-bottom: 1px solid #000; font-weight: bold; margin-bottom: 6px; padding-bottom: 3px; font-size: 12px;">Receipt Details :</div>
                <table style="width:100%; border-collapse: collapse; font-size: 11px;">
                    <colgroup>
                        <col style="width: 5%;">
                        <col style="width: 25%;">
                        <col style="width: 26%;">
                        <col style="width: 26%; text-align: right;">
                        <col style="width: 18%;">
                    </colgroup>
                    <thead>
                        <tr style="border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; background-color: #fafafa;">
                            <th style="padding: 5px 4px; font-weight: bold; text-align: left;">S.No</th>
                            <th style="padding: 5px 4px; font-weight: bold; text-align: left;">Date / Time</th>
                            <th style="padding: 5px 4px; font-weight: bold; text-align: left;">Receipt No</th>
                            <th style="padding: 5px 4px; font-weight: bold; text-align: right;">Amount Payment</th>
                            <th style="padding: 5px 4px; font-weight: bold; text-align: left;">Status</th>
                        </tr>
                    </thead>
                    <tbody>
        `;
        
        let receiptTotal = 0;
        reportData.payments.forEach((p: any, idx: number) => {
            if (isPaidReceipt(p)) {
                receiptTotal += Number(p.amount || 0);
                
                let modeText = p.mode || p.paymentMode || 'Paid';
                if (modeText.toLowerCase() === 'advance') {
                    modeText = 'Paid';
                }
                if (modeText.toLowerCase() === 'mixed' && p.paymentDetails) {
                    const details = [];
                    if (p.paymentDetails.cash) details.push(`Cash: ${fmt(p.paymentDetails.cash)}`);
                    if (p.paymentDetails.upi) details.push(`UPI: ${fmt(p.paymentDetails.upi)}`);
                    if (p.paymentDetails.card) details.push(`Card: ${fmt(p.paymentDetails.card)}`);
                    if (p.paymentDetails.bankTransfer) details.push(`Bank: ${fmt(p.paymentDetails.bankTransfer)}`);
                    if (details.length > 0) {
                        modeText = `Mixed (${details.join(', ')})`;
                    }
                }

                html += `
                    <tr>
                        <td style="padding: 4px 4px; text-align: center;">${idx + 1}</td>
                        <td style="padding: 4px 4px; font-size: 9.5px; white-space: nowrap;">${formatDateTime(p.date || p.createdAt || p.paymentDate, p.createdAt || p.paymentDate)}</td>
                        <td style="padding: 4px 4px;">${p.receiptNo || p.receiptNumber || '-'}</td>
                        <td style="padding: 4px 4px; text-align: right;">${fmt(Number(p.amount || 0))}</td>
                        <td style="padding: 4px 4px;">${modeText}</td>
                    </tr>
                `;
            }
        });
        
        html += `
                    <tr style="border-top: 1px solid #000; border-bottom: 1px solid #000; font-weight: bold; background-color: #f9f9f9;">
                        <td colspan="3" style="padding: 4px 4px; text-align: right;">Total :</td>
                        <td style="padding: 4px 4px; text-align: right;">${fmt(receiptTotal)}</td>
                        <td style="padding: 4px 4px;"></td>
                    </tr>
                </tbody>
            </table>
        </div>
        `;

    }

    html += `
        <div style="margin-top: 30px; border-top: 1px solid #000; width: 40%; margin-left: 30%;"></div>
        
        <div class="footer">
            <div style="text-align: center;">Patient/Attendant Signatory</div>
            <div style="text-align: center;">
                <br/>
                Authorised Signatory
            </div>
        </div>
        
        <div class="footer-bottom">
            <div>Printed Dt & Time : ${formatDate(new Date())}</div>
        </div>
        </div>
    `;

    return { bodyHtml: html, titleBarText, invoiceNo };
};

export const generateTransactionReportHTML = (
    hospital: any,
    patient: any,
    admission: any,
    reportData: any,
    totals: any,
    printConfig: any,
    options?: TransactionReportPrintOptions
) => {
    const { bodyHtml, titleBarText, invoiceNo } = buildReportBodyHTML(
        hospital,
        patient,
        admission,
        reportData,
        totals,
        printConfig,
        options
    );
    return `
    <!DOCTYPE html>
    <html>
    <head>
        <title>${titleBarText} - ${invoiceNo}</title>
        <style>${REPORT_DOCUMENT_STYLES}</style>
    </head>
    <body>
        ${bodyHtml}
    </body>
    </html>
    `;
};

export type SplitBillCategory = 'all' | 'hospital' | 'pharmacy' | 'diagnostics';

export interface SplitBillSection {
    category: Exclude<SplitBillCategory, 'all'>;
    label: string;
    customTitle: string;
    itemCount: number;
    reportData: any;
    printConfig: any;
    totals: {
        grandTotal: number;
        discount: number;
        discountName?: string;
        discountReason?: string;
        totalPaid: number;
        balance: number;
    };
}

const calcItemsTotal = (items: any[] = [], qtyKey: string): number =>
    items.reduce((sum, item) => {
        if (item?.amount != null) return sum + Number(item.amount || 0);
        const qty = typeof item?.[qtyKey] === 'number' ? item[qtyKey] : (Number(item?.[qtyKey]) || 1);
        return sum + (Number(item?.rate || 0) * qty);
    }, 0);

type DepartmentCategory = Exclude<SplitBillCategory, 'all'>;

const DEPARTMENT_PRIORITY: DepartmentCategory[] = ['hospital', 'diagnostics', 'pharmacy'];

const roundCurrency = (n: number): number => Math.round(n * 100) / 100;

function isPaidReceipt(p: any): boolean {
    const st = String(p?.status || p?.transactionType || '').trim().toLowerCase();
    return (!st || st === 'paid' || st === 'completed' || st === 'settlement' || st === 'advance' || st === 'success' || st === 'cleared')
        && !st.includes('fail') && !st.includes('cancel') && !st.includes('reverse') && !st.includes('pend');
}

const collectInvoiceRefs = (items: any[] = [], nameKeys: string[] = []): Set<string> => {
    const refs = new Set<string>();
    const addRef = (val: unknown) => {
        const s = String(val || '').trim().toUpperCase();
        if (s) refs.add(s);
    };
    for (const item of items) {
        addRef(item?.invoiceNumber);
        addRef(item?.billNumber);
        addRef(item?.reference);
        addRef(item?.sampleId);
        if (Array.isArray(item?.detailedItems)) {
            for (const sub of item.detailedItems) {
                addRef(sub?.invoiceNumber);
                addRef(sub?.billNumber);
            }
        }
        for (const key of nameKeys) {
            const text = String(item?.[key] || '');
            for (const match of text.matchAll(/\(([A-Z]{2,}[-\/]?\d+[A-Z0-9-\/]*)\)/gi)) {
                addRef(match[1]);
            }
        }
    }
    return refs;
};

/**
 * Separates direct Pharmacy / Lab receipts (matched by bill ref or description) from
 * general Hospital advance & settlement receipts so split bills show only their own receipts.
 */
const partitionPaymentsByCategory = (
    payments: any[] = [],
    meds: any[] = [],
    diags: any[] = [],
    rads: any[] = []
) => {
    const pharmacyRefs = collectInvoiceRefs(meds, ['medicineName', 'name', 'sourceDesc']);
    const diagRefs = collectInvoiceRefs([...diags, ...rads], ['testName', 'serviceName', 'name', 'sourceDesc']);

    const direct: Record<DepartmentCategory, any[]> = {
        hospital: [],
        pharmacy: [],
        diagnostics: [],
    };
    const general: any[] = [];

    for (const p of payments) {
        if (!isPaidReceipt(p)) continue;

        const refs = [p?.receiptNo, p?.receiptNumber, p?.reference, p?.invoiceNumber, p?.billNumber]
            .map((v) => String(v || '').trim().toUpperCase())
            .filter(Boolean);
        const desc = [p?.description, p?.notes, p?.type, p?.source, p?.category]
            .map((v) => String(v || '').toLowerCase())
            .join(' ');
        const isHospitalAdvance =
            desc.includes('hospital') || desc.includes('ipd advance') || desc.includes('ward') || desc.includes('admission');

        if (refs.some((r) => pharmacyRefs.has(r))) {
            direct.pharmacy.push(p);
        } else if (refs.some((r) => diagRefs.has(r))) {
            direct.diagnostics.push(p);
        } else if (!isHospitalAdvance && (desc.includes('pharmacy') || desc.includes('pharma') || desc.includes('medicine'))) {
            direct.pharmacy.push(p);
        } else if (!isHospitalAdvance && (desc.includes('lab') || desc.includes('diag') || desc.includes('radiolog') || desc.includes('pathology') || desc.includes('scan') || desc.includes('x-ray'))) {
            direct.diagnostics.push(p);
        } else {
            general.push(p);
        }
    }

    return { direct, general };
};

export const getSplitBillSections = (
    reportData: any,
    totals: any,
    printConfig: any,
    options?: { isFinalBill?: boolean; isOPD?: boolean }
): SplitBillSection[] => {
    const cfg = {
        consultations: printConfig?.consultations !== false,
        investigations: printConfig?.investigations !== false,
        wards: printConfig?.wards !== false,
        radiology: printConfig?.radiology !== false,
        services: printConfig?.services !== false,
        pharmacy: printConfig?.pharmacy !== false,
        receipts: printConfig?.receipts !== false,
    };

    const docs = cfg.consultations ? (reportData?.doctors || []) : [];
    const adms = (!options?.isOPD && cfg.wards) ? (reportData?.admissions || []) : [];
    const svcs = cfg.services ? (reportData?.services || []) : [];
    const meds = cfg.pharmacy ? (reportData?.meds || []) : [];
    const diags = cfg.investigations ? (reportData?.diags || []) : [];
    const rads = cfg.radiology ? (reportData?.rads || []) : [];

    const partition = partitionPaymentsByCategory(
        reportData?.payments || [],
        reportData?.meds || [],
        reportData?.diags || [],
        reportData?.rads || []
    );

    const rawSections: Array<{
        category: DepartmentCategory;
        label: string;
        customTitle: string;
        itemCount: number;
        grand: number;
        payments: any[];
        sectionReportData: any;
        sectionConfig: any;
    }> = [];

    const hospCount = docs.length + adms.length + svcs.length;
    if (hospCount > 0) {
        const hospGrand =
            calcItemsTotal(docs, 'visits') +
            calcItemsTotal(adms, 'days') +
            calcItemsTotal(svcs, 'quantity');
        const hospTitle = options?.isOPD
            ? 'OP Consultation & Services Bill'
            : (options?.isFinalBill ? 'IP Final Bill - Hospitalization & Clinical' : 'IP Interim Bill - Hospitalization & Clinical');
        const hospPayments = [...partition.direct.hospital, ...partition.general];
        rawSections.push({
            category: 'hospital',
            label: 'Hospital Bill',
            customTitle: hospTitle,
            itemCount: hospCount,
            grand: hospGrand,
            payments: hospPayments,
            sectionReportData: {
                ...reportData,
                doctors: docs,
                admissions: adms,
                services: svcs,
                meds: [],
                diags: [],
                rads: [],
                payments: hospPayments,
            },
            sectionConfig: { ...cfg, pharmacy: false, investigations: false, radiology: false },
        });
    }

    if (meds.length > 0) {
        const medGrand = calcItemsTotal(meds, 'quantity');
        rawSections.push({
            category: 'pharmacy',
            label: 'Pharmacy Bill',
            customTitle: options?.isFinalBill ? 'IP Pharmacy Final Bill - Detailed' : 'Pharmacy Bill - Detailed',
            itemCount: meds.length,
            grand: medGrand,
            payments: partition.direct.pharmacy,
            sectionReportData: {
                ...reportData,
                doctors: [],
                admissions: [],
                services: [],
                meds,
                diags: [],
                rads: [],
                payments: partition.direct.pharmacy,
            },
            sectionConfig: { ...cfg, consultations: false, wards: false, services: false, investigations: false, radiology: false },
        });
    }

    const diagCount = diags.length + rads.length;
    if (diagCount > 0) {
        const diagGrand = calcItemsTotal(diags, 'quantity') + calcItemsTotal(rads, 'quantity');
        rawSections.push({
            category: 'diagnostics',
            label: 'Lab & Radiology',
            customTitle: 'Diagnostics & Radiology Bill - Detailed',
            itemCount: diagCount,
            grand: diagGrand,
            payments: partition.direct.diagnostics,
            sectionReportData: {
                ...reportData,
                doctors: [],
                admissions: [],
                services: [],
                meds: [],
                diags,
                rads,
                payments: partition.direct.diagnostics,
            },
            sectionConfig: { ...cfg, consultations: false, wards: false, services: false, pharmacy: false },
        });
    }

    const sectionByCat = new Map(rawSections.map((s) => [s.category, s]));
    const sumAmounts = (arr: any[]) => arr.reduce((sum, p) => sum + Number(p?.amount || 0), 0);
    const directPaid: Record<DepartmentCategory, number> = {
        hospital: sectionByCat.has('hospital') ? sumAmounts(partition.direct.hospital) : 0,
        diagnostics: sectionByCat.has('diagnostics') ? sumAmounts(partition.direct.diagnostics) : 0,
        pharmacy: sectionByCat.has('pharmacy') ? sumAmounts(partition.direct.pharmacy) : 0,
    };

    // Apply concession to Hospitalization first; never deduct general hospital discount
    // from directly paid counter Pharmacy / Lab MRP bills unless those exceed everything else.
    const discountByCat: Record<DepartmentCategory, number> = { hospital: 0, diagnostics: 0, pharmacy: 0 };
    let remDiscount = Math.max(0, Number(totals?.discount || 0));
    for (const passCapFn of [
        (cat: DepartmentCategory, grand: number) =>
            cat === 'hospital' ? grand : Math.max(0, grand - directPaid[cat]),
        (cat: DepartmentCategory, grand: number) => Math.max(0, grand - discountByCat[cat]),
    ]) {
        for (const cat of DEPARTMENT_PRIORITY) {
            const sec = sectionByCat.get(cat);
            if (!sec || remDiscount <= 0) continue;
            const cap = Math.max(0, passCapFn(cat, sec.grand));
            const give = roundCurrency(Math.min(remDiscount, cap));
            discountByCat[cat] = roundCurrency(discountByCat[cat] + give);
            remDiscount = roundCurrency(Math.max(0, remDiscount - give));
        }
    }

    // Seed each department with its matched direct receipts, then cover remaining net balances
    // from the general hospital payment pool (Hospital -> Lab -> ward Pharmacy).
    const paidByCat: Record<DepartmentCategory, number> = { hospital: 0, diagnostics: 0, pharmacy: 0 };
    let remPaid = Math.max(0, Number(totals?.totalPaid || 0));
    for (const cat of ['pharmacy', 'diagnostics', 'hospital'] as DepartmentCategory[]) {
        if (!sectionByCat.has(cat) || remPaid <= 0) continue;
        const take = roundCurrency(Math.min(remPaid, Math.max(0, directPaid[cat])));
        paidByCat[cat] = take;
        remPaid = roundCurrency(Math.max(0, remPaid - take));
    }
    for (const cat of DEPARTMENT_PRIORITY) {
        const sec = sectionByCat.get(cat);
        if (!sec || remPaid <= 0) continue;
        const afterDisc = Math.max(0, sec.grand - discountByCat[cat]);
        const unpaidNeed = Math.max(0, afterDisc - paidByCat[cat]);
        const give = roundCurrency(Math.min(remPaid, unpaidNeed));
        paidByCat[cat] = roundCurrency(paidByCat[cat] + give);
        remPaid = roundCurrency(Math.max(0, remPaid - give));
    }
    if (remPaid > 0 && rawSections.length > 0) {
        const fallbackCat = sectionByCat.has('hospital') ? 'hospital' : rawSections[0].category;
        paidByCat[fallbackCat] = roundCurrency(paidByCat[fallbackCat] + remPaid);
    }

    return rawSections.map((s) => {
        const discount = discountByCat[s.category];
        const totalPaid = paidByCat[s.category];
        const afterDiscount = roundCurrency(Math.max(0, s.grand - discount));
        const rawBal = roundCurrency(afterDiscount - totalPaid);
        const balance = (rawBal < 0 && rawBal > -1) ? 0 : rawBal;
        return {
            category: s.category,
            label: s.label,
            customTitle: s.customTitle,
            itemCount: s.itemCount,
            reportData: s.sectionReportData,
            printConfig: s.sectionConfig,
            totals: {
                grandTotal: s.grand,
                discount,
                totalPaid,
                balance,
            },
        };
    });
};

export const generateSplitBillsHTML = (
    hospital: any,
    patient: any,
    admission: any,
    reportData: any,
    totals: any,
    printConfig: any,
    options?: TransactionReportPrintOptions & { splitCategory?: SplitBillCategory; isOPD?: boolean }
) => {
    const sections = getSplitBillSections(reportData, totals, printConfig, {
        isFinalBill: options?.isFinalBill,
        isOPD: options?.isOPD,
    });

    const selected = options?.splitCategory && options.splitCategory !== 'all'
        ? sections.filter((s) => s.category === options.splitCategory)
        : sections;

    if (selected.length === 0) {
        return generateTransactionReportHTML(hospital, patient, admission, reportData, totals, printConfig, options);
    }

    const baseInvoiceNo = `K-PRB${new Date().getTime().toString().slice(-8)}`;
    const bodyParts = selected.map((sec, idx) => {
        const showReceiptsOnThisBill = printConfig?.receipts !== false && sec.reportData.payments.length > 0;
        const { bodyHtml } = buildReportBodyHTML(
            hospital,
            patient,
            admission,
            sec.reportData,
            sec.totals,
            { ...sec.printConfig, receipts: showReceiptsOnThisBill },
            {
                ...options,
                customTitle: sec.customTitle,
                invoiceNoOverride: `${baseInvoiceNo}-${String(idx + 1).padStart(2, '0')}`,
            }
        );
        return bodyHtml;
    });

    const combinedBody = bodyParts.join(
        `<div class="split-page-break"><span>--- Next Split Bill (Separate Page on Print) ---</span></div>`
    );

    return `
    <!DOCTYPE html>
    <html>
    <head>
        <title>Split Bills - ${baseInvoiceNo}</title>
        <style>${REPORT_DOCUMENT_STYLES}</style>
    </head>
    <body>
        ${combinedBody}
    </body>
    </html>
    `;
};

export interface PaymentModeSplitSection {
    modeKey: string;
    label: string;
    receiptCount: number;
    totalAmount: number;
    payments: any[];
}

const normalizePaymentModeLabel = (rawMode: unknown): string => {
    const clean = String(rawMode || 'Cash').trim();
    const low = clean.toLowerCase();
    if (!low || low === 'advance' || low === 'paid' || low === 'settlement') return 'Cash';
    if (low === 'cash') return 'Cash';
    if (low === 'upi') return 'UPI';
    if (low === 'card' || low.includes('credit card') || low.includes('debit card')) return 'Card';
    if (low === 'bank' || low === 'banktransfer' || low === 'bank transfer' || low === 'neft' || low === 'rtgs' || low === 'imps') return 'Bank';
    if (low.includes('wallet')) return 'Digital Wallet';
    if (low === 'cheque' || low === 'check') return 'Cheque';
    return clean.replace(/\b\w/g, (ch) => ch.toUpperCase());
};

/**
 * Expands Mixed payments into individual Cash / UPI / Card / Bank entries so
 * payment-mode split bills reflect exact amounts collected per mode.
 */
const expandPaymentsByMode = (payments: any[] = []): Array<any & { normalizedMode: string }> => {
    const expanded: Array<any & { normalizedMode: string }> = [];
    for (const p of payments) {
        if (!isPaidReceipt(p)) continue;
        const rawMode = String(p.mode || p.paymentMode || 'Cash').trim();
        const amt = Number(p.amount || 0);
        if (rawMode.toLowerCase() === 'mixed' && p.paymentDetails) {
            const pd = p.paymentDetails;
            const breakdownPairs: Array<[string, number]> = [
                ['Cash', Number(pd.cash || 0)],
                ['UPI', Number(pd.upi || 0)],
                ['Card', Number(pd.card || 0)],
                ['Bank', Number(pd.bankTransfer || 0)],
            ];
            let allocated = 0;
            breakdownPairs.forEach(([modeLabel, subAmt]) => {
                if (subAmt > 0) {
                    allocated += subAmt;
                    expanded.push({
                        ...p,
                        amount: subAmt,
                        mode: `${modeLabel} (Mixed)`,
                        paymentMode: `${modeLabel} (Mixed)`,
                        paymentDetails: undefined,
                        normalizedMode: modeLabel,
                    });
                }
            });
            if (amt - allocated > 0.5 && allocated > 0) {
                expanded.push({
                    ...p,
                    amount: Math.round((amt - allocated) * 100) / 100,
                    mode: 'Other (Mixed)',
                    paymentDetails: undefined,
                    normalizedMode: 'Other',
                });
            } else if (allocated === 0 && amt > 0) {
                expanded.push({ ...p, normalizedMode: 'Mixed' });
            }
        } else {
            expanded.push({
                ...p,
                normalizedMode: normalizePaymentModeLabel(rawMode),
            });
        }
    }
    return expanded;
};

export const getPaymentModeSplitSections = (payments: any[] = []): PaymentModeSplitSection[] => {
    const expanded = expandPaymentsByMode(payments);
    const grouped = new Map<string, PaymentModeSplitSection>();

    for (const entry of expanded) {
        const key = entry.normalizedMode.toLowerCase();
        const existing: PaymentModeSplitSection = grouped.get(key) || {
            modeKey: key,
            label: entry.normalizedMode,
            receiptCount: 0,
            totalAmount: 0,
            payments: [],
        };
        existing.receiptCount += 1;
        existing.totalAmount += Number(entry.amount || 0);
        existing.payments.push(entry);
        grouped.set(key, existing);
    }

    const order = ['cash', 'upi', 'card', 'bank', 'digital wallet', 'cheque', 'mixed', 'other'];
    return Array.from(grouped.values()).sort((a, b) => {
        const ia = order.indexOf(a.modeKey);
        const ib = order.indexOf(b.modeKey);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return b.totalAmount - a.totalAmount;
    });
};

export const generatePaymentModeSplitBillsHTML = (
    hospital: any,
    patient: any,
    admission: any,
    reportData: any,
    totals: any,
    printConfig: any,
    options?: TransactionReportPrintOptions & { selectedModeKey?: string; isOPD?: boolean }
) => {
    const modeSections = getPaymentModeSplitSections(reportData?.payments || []);
    const selected = options?.selectedModeKey && options.selectedModeKey !== 'all'
        ? modeSections.filter((s) => s.modeKey === options.selectedModeKey)
        : modeSections;

    if (selected.length === 0) {
        return generateTransactionReportHTML(hospital, patient, admission, reportData, totals, printConfig, options);
    }

    const combinedPaid = Number(totals?.totalPaid || modeSections.reduce((s, m) => s + m.totalAmount, 0));
    const isIPD = Boolean((admission && Object.keys(admission).length > 0) || (reportData?.admissions && reportData.admissions.length > 0) || !options?.isOPD);
    const baseTitlePrefix = isIPD
        ? (options?.isFinalBill ? 'IP Final Bill' : 'IP Interim Bill')
        : 'OP Bill';
    const baseInvoiceNo = `K-PRB${new Date().getTime().toString().slice(-8)}`;

    const bodyParts = selected.map((sec, idx) => {
        const otherPaid = Math.max(0, combinedPaid - sec.totalAmount);
        const modeCode = sec.label.replace(/[^A-Za-z]/g, '').slice(0, 4).toUpperCase() || String(idx + 1);
        const { bodyHtml } = buildReportBodyHTML(
            hospital,
            patient,
            admission,
            { ...reportData, payments: sec.payments },
            totals,
            { ...printConfig, receipts: printConfig?.receipts !== false },
            {
                ...options,
                customTitle: `${baseTitlePrefix} - ${sec.label} Payment`,
                invoiceNoOverride: `${baseInvoiceNo}-${modeCode}`,
                paymentModeSplit: {
                    modeLabel: sec.label,
                    modePaid: sec.totalAmount,
                    otherPaid,
                },
            }
        );
        return bodyHtml;
    });

    const combinedBody = bodyParts.join(
        `<div class="split-page-break"><span>--- Next Payment Mode Bill (Separate Page on Print) ---</span></div>`
    );

    return `
    <!DOCTYPE html>
    <html>
    <head>
        <title>Payment Mode Split Bills - ${baseInvoiceNo}</title>
        <style>${REPORT_DOCUMENT_STYLES}</style>
    </head>
    <body>
        ${combinedBody}
    </body>
    </html>
    `;
};
