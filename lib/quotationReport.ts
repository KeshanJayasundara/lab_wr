// Shape of the Private Samples report (/api/manager/private-quotations/report). No server-only imports.
import type { QuotationStatus } from "@/lib/quotationStatus";

export type ReportBill = {
  id: string;
  refNo: string;
  billDate: string; // YYYY-MM-DD
  customerName: string;
  customerAddress: string | null;
  customerPhone: string | null;
  customerEmail: string | null;
  receiptNo: string | null; // receipt number typed when the bill was started
  parameters: string[]; // the checked parameters (tests) of the bill
  category: string | null;
  samples: number;
  tests: number; // how many tests are on the bill
  testsAmount: number; // tests only (Rs.)
  testCost: number | null; // prices of the selected tests only; null = an older bill that did not save them
  transport: number;
  sscl: number;
  vat: number;
  total: number;
  status: QuotationStatus;
};

export type BillReport = {
  from: string;
  to: string;
  unit: "day" | "month"; // what one bar of the chart is
  truncated: boolean; // true if there were more bills than the report can hold
  summary: {
    bills: number;
    customers: number;
    samples: number;
    total: number; // everything billed (Rs.)
    tests: number;
    transport: number;
    sscl: number;
    vat: number;
    average: number; // average bill
  };
  byStatus: { status: QuotationStatus; count: number; total: number }[];
  periods: { key: string; count: number; total: number }[]; // key = YYYY-MM-DD or YYYY-MM
  topTests: { name: string; bills: number; samples: number; amount: number }[];
  topCustomers: { name: string; bills: number; total: number }[];
  byCategory: { name: string; bills: number; total: number }[];
  bills: ReportBill[];
};