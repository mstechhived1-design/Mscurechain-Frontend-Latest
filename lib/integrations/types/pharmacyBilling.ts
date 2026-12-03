export interface BillItem {
  drug?: string; // Align with backend 'drug' field
  productId?: string; // Keep for frontend legacy
  productName: string;
  itemName?: string; // Alias for productName
  qty: number;
  freeQty?: number;
  unitRate: number;
  rate?: number; // Alias for unitRate
  mrp?: number;
  hsn?: string;
  gstPct: number;
  gst?: number; // Alias for gstPct
  amount: number;
  total?: number; // Alias for amount
  batch?: string;
  expiry?: string;
  discountPct?: number;
  discount?: number;
  returnedQty?: number;
}

export interface PaymentSummary {
  subtotal: number;
  taxableAmount: number;
  taxGST: number;
  discount: number;
  discountName?: string;
  discountReason?: string;
  grandTotal: number;
  paidAmount: number;
  balanceDue: number;
  paymentMode: "Cash" | "UPI" | "Card" | "Mixed" | "Credit" | "IPD SETTLED" | "IPD BILLING" | string;
  status: "Paid" | "Partial" | "Due" | "RETURN" | string;
  transactionId?: string;
  paymentDetails?: {
    cash: number;
    card: number;
    upi: number;
  };
}

export interface PharmacyBillPayload {
  patientName: string;
  customerPhone: string;
  patientAddress?: string;
  mrn?: string;
  patientType?: string;
  isIPD?: boolean;
  doctorName?: string;
  discountName?: string;
  discountReason?: string;
  items: BillItem[];
  paymentSummary: PaymentSummary;
  orderId?: string;
  prescriptionSource?: "DOCTOR_DIGITAL" | "DIRECT_PHARMACY";
  notes?: string;
  honorific?: string;
  patient?: any;
  patientDetails?: any;
}

export interface PharmacyBill extends PharmacyBillPayload {
  _id: string;
  invoiceId: string;
  pharmacyId: string;
  createdAt: string;
  updatedAt: string;
}

export interface PharmacyBillsResponse {
  bills: PharmacyBill[];
  currentPage: number;
  totalPages: number;
  totalBills: number;
}
