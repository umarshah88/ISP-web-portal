import React, { useEffect } from 'react';
import { Printer, X } from 'lucide-react';
import { FIXED_HQ_COMPANY_DETAILS } from '../shared/ispRules';
import type { Branch, Customer, Invoice, Package } from '../shared/types';

interface PrintableInvoiceModalProps {
  invoice: Invoice;
  customer?: Customer;
  branch?: Branch;
  pkg?: Package;
  onClose: () => void;
}

function formatRs(amount: number): string {
  return `Rs ${Math.round(amount).toLocaleString('en-US')}`;
}

function formatInvoiceDate(dateStr?: string): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  const day = String(d.getUTCDate()).padStart(2, '0');
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = monthNames[d.getUTCMonth()];
  const year = d.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

function extractShortInvoiceNo(invoiceNumber: string): string {
  const parts = invoiceNumber.split('-');
  return parts.length >= 2 ? parts[parts.length - 1] : invoiceNumber;
}

export const PrintableInvoiceModal: React.FC<PrintableInvoiceModalProps> = ({
  invoice,
  customer,
  branch,
  pkg,
  onClose,
}) => {
  useEffect(() => {
    const cleanup = () => {
      document.body.classList.remove('printing-invoice-a4');
    };
    window.addEventListener('afterprint', cleanup);
    return () => {
      window.removeEventListener('afterprint', cleanup);
      cleanup();
    };
  }, []);

  const handlePrint = () => {
    document.body.classList.add('printing-invoice-a4');
    window.print();
    setTimeout(() => {
      document.body.classList.remove('printing-invoice-a4');
    }, 1000);
  };

  const isPaid = invoice.status === 'paid';
  const balanceDue = isPaid ? 0 : invoice.totalAmount;
  const invoiceDateFormatted = formatInvoiceDate(
    invoice.billingMonth ? `${invoice.billingMonth}-01` : invoice.dueDate
  );
  const dueDateFormatted = formatInvoiceDate(invoice.dueDate);
  const shortNumber = extractShortInvoiceNo(invoice.invoiceNumber);

  const cityLineParts = [customer?.city, customer?.province, customer?.postalCode].filter(Boolean);
  const itemDescription = pkg
    ? `Internet Package ${pkg.speedMbps}Mbps (${pkg.name})`
    : `Internet Package (${invoice.billingMonth})`;

  const bankAccountsText = branch?.bankAccountsText?.trim() || '';
  const invoiceNotes = branch?.invoiceNotes?.trim() || '';
  const pg = branch?.paymentGateway;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-start justify-center p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`Invoice ${invoice.invoiceNumber}`}
    >
      <div className="w-full max-w-[820px] space-y-3 my-2">
        {/* Toolbar (never printed) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 bg-slate-900 text-white px-4 py-2.5 rounded-xl">
          <div className="text-xs font-medium">
            Invoice Preview · <span className="font-mono text-amber-300">{invoice.invoiceNumber}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print A4 / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-200 border border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> Close
            </button>
          </div>
        </div>

        {/* Exact A4 Sheet matching DEC_a2a309c8.pdf (no Invoice Ninja logo) */}
        <div className="invoice-a4-print-sheet bg-white rounded-xl shadow-2xl border border-slate-200 p-8 sm:p-11 flex flex-col justify-between min-h-[1040px] text-slate-900">
          <div>
            {/* Top Row: Left Logo, Right FIXED HQ Company Details */}
            <div className="flex items-start justify-between gap-6">
              <div className="pt-1">
                <img
                  src="/brand/nexgen-logo.png"
                  alt="NexGen Telecommunication"
                  className="h-24 w-auto object-contain"
                />
              </div>
              <div className="text-right text-[12px] leading-[1.6] text-slate-400 font-normal">
                <div className="text-slate-500">{FIXED_HQ_COMPANY_DETAILS.companyName}</div>
                <div>{FIXED_HQ_COMPANY_DETAILS.phone}</div>
                <div>{FIXED_HQ_COMPANY_DETAILS.addressLine1}</div>
                <div>{FIXED_HQ_COMPANY_DETAILS.addressLine2}</div>
                <div>{FIXED_HQ_COMPANY_DETAILS.cityLine}</div>
                <div>{FIXED_HQ_COMPANY_DETAILS.country}</div>
                <div>{FIXED_HQ_COMPANY_DETAILS.website}</div>
                <div>{FIXED_HQ_COMPANY_DETAILS.email}</div>
                <div>{FIXED_HQ_COMPANY_DETAILS.ntn}</div>
              </div>
            </div>

            {/* Customer Issued To + Teal Invoice Summary Card */}
            <div className="mt-10 flex flex-col sm:flex-row sm:items-start justify-between gap-6">
              <div className="text-[12.5px] leading-[1.6] text-slate-800 max-w-sm">
                <div className="font-bold text-slate-900 mb-1">Invoice issued to:</div>
                <div className="font-medium text-slate-900">{customer?.name || 'Subscriber'}</div>
                {customer?.phone && <div>{customer.phone}</div>}
                {customer?.email && <div>{customer.email}</div>}
                {customer?.address && <div>{customer.address}</div>}
                {cityLineParts.length > 0 && <div>{cityLineParts.join(', ')}</div>}
                <div>Pakistan</div>
              </div>

              <div className="bg-[#2a9db5] text-white rounded-xl px-5 py-4 min-w-[235px] text-[12.5px] leading-[1.8] shadow-sm">
                <div className="flex items-center justify-between gap-4">
                  <span className="opacity-95">Invoice Number</span>
                  <span className="font-mono font-semibold">{shortNumber}</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="opacity-95">Invoice Date</span>
                  <span className="font-mono">{invoiceDateFormatted}</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="opacity-95">Due Date</span>
                  <span className="font-mono">{dueDateFormatted}</span>
                </div>
                <div className="flex items-center justify-between gap-4 font-semibold pt-0.5">
                  <span>Invoice Total</span>
                  <span className="font-mono tabular-nums">{formatRs(invoice.totalAmount)}</span>
                </div>
              </div>
            </div>

            {/* Line Item Table with Periwinkle/Indigo Header */}
            <div className="mt-9">
              <div className="grid grid-cols-12 bg-[#7882d6] text-white text-[12.5px] font-semibold rounded-md px-4 py-2.5">
                <div className="col-span-3">Item</div>
                <div className="col-span-4">Description</div>
                <div className="col-span-2 text-right">Unit Cost</div>
                <div className="col-span-1 text-center">Quantity</div>
                <div className="col-span-2 text-right">Line Total</div>
              </div>
              <div className="grid grid-cols-12 items-center text-[12.5px] text-slate-900 px-4 py-4 border-b border-slate-200">
                <div className="col-span-3 font-medium">Internet Package</div>
                <div className="col-span-4 text-slate-800">{itemDescription}</div>
                <div className="col-span-2 text-right font-mono tabular-nums">
                  {formatRs(invoice.amount)}
                </div>
                <div className="col-span-1 text-center font-mono">1</div>
                <div className="col-span-2 text-right font-mono font-medium tabular-nums">
                  {formatRs(invoice.amount)}
                </div>
              </div>
            </div>

            {/* Terms Left & Totals + Balance Due Right */}
            <div className="mt-7 flex flex-col sm:flex-row sm:items-start justify-between gap-6">
              <div className="text-[12px] leading-[1.6] text-slate-800 max-w-md space-y-2">
                <div>
                  <div className="font-bold text-slate-900">Invoice Terms:</div>
                  <div>
                    Invoice Terms: This is a Computer-Generated Invoice. It Does Not Require a
                    Stamp or Signature.
                  </div>
                </div>
                <div className="text-[11px] font-mono text-slate-500 pt-1">
                  Ref: {invoice.invoiceNumber} · Status: {invoice.status.toUpperCase()}
                  {invoice.transactionId ? ` · Tx: ${invoice.transactionId}` : ''}
                </div>
              </div>

              <div className="w-full sm:w-[250px] space-y-2 text-[12.5px]">
                <div className="flex items-center justify-between px-3">
                  <span className="text-slate-700">Net</span>
                  <span className="font-mono tabular-nums">{formatRs(invoice.amount)}</span>
                </div>
                {invoice.discountAmount > 0 && (
                  <div className="flex items-center justify-between px-3">
                    <span className="text-slate-700">Discount</span>
                    <span className="font-mono tabular-nums text-emerald-700">
                      -{formatRs(invoice.discountAmount)}
                    </span>
                  </div>
                )}
                {invoice.taxAmount > 0 && (
                  <div className="flex items-center justify-between px-3">
                    <span className="text-slate-700">Tax</span>
                    <span className="font-mono tabular-nums">{formatRs(invoice.taxAmount)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between px-3 font-medium">
                  <span className="text-slate-800">Total</span>
                  <span className="font-mono tabular-nums">{formatRs(invoice.totalAmount)}</span>
                </div>
                <div className="flex items-center justify-between bg-[#7882d6] text-white font-bold text-[14px] rounded-md px-3.5 py-2.5 mt-1">
                  <span>Balance Due</span>
                  <span className="font-mono tabular-nums">{formatRs(balanceDue)}</span>
                </div>
              </div>
            </div>

            {/* Dynamic Branch Bank Deposit & Credentials Area (editable per branch) */}
            <div className="mt-12 text-[12px] leading-[1.6] text-slate-900 space-y-3">
              {bankAccountsText ? (
                <div className="whitespace-pre-line">{bankAccountsText}</div>
              ) : (
                <div className="space-y-1.5">
                  <div className="font-semibold">For Bank Deposit / Payment:</div>
                  {(pg?.bankName || pg?.bankIban) && (
                    <div>
                      <div>Title: {pg.bankAccountTitle || branch?.name || FIXED_HQ_COMPANY_DETAILS.companyName}</div>
                      <div>Bank Name: {pg.bankName}</div>
                      {pg.bankIban && <div>IBAN / Account: {pg.bankIban}</div>}
                    </div>
                  )}
                  {(pg?.jazzcashMerchantId || pg?.easypaisaStoreId) && (
                    <div>
                      {pg.jazzcashMerchantId && <div>JazzCash: {pg.jazzcashMerchantId}</div>}
                      {pg.easypaisaStoreId && <div>EasyPaisa: {pg.easypaisaStoreId}</div>}
                    </div>
                  )}
                  {!pg?.bankName && !pg?.bankIban && !pg?.jazzcashMerchantId && !pg?.easypaisaStoreId && (
                    <div className="text-slate-600">
                      Contact your branch office for bank transfer or mobile wallet details.
                    </div>
                  )}
                </div>
              )}

              {invoiceNotes && (
                <div className="whitespace-pre-line text-slate-700 pt-1">{invoiceNotes}</div>
              )}

              <div className="pt-2 leading-[1.55]">
                <div className="font-bold text-slate-950">
                  {branch?.name || 'NexGen Telecommunication'}
                </div>
                {branch?.address && <div className="text-slate-700">{branch.address}</div>}
                {branch?.phone && <div className="font-bold text-slate-950">{branch.phone}</div>}
                {branch?.email && (
                  <div className="font-bold text-blue-700 underline">{branch.email}</div>
                )}
                <div className="font-bold text-blue-700 underline">
                  {FIXED_HQ_COMPANY_DETAILS.website}
                </div>
              </div>
            </div>
          </div>

          {/* Footer Page Indicator */}
          <div className="pt-10 text-center text-[11px] italic text-slate-400">Page 1 of 1</div>
        </div>
      </div>
    </div>
  );
};
