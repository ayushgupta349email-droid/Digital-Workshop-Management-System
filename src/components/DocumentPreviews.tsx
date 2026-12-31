import React, { useEffect, useState } from 'react';
import type { Bill, BusinessSettings, Challan, Customer, Payment, PaymentAllocation } from '../types';
import { formatCurrency, formatDate } from '../lib/utils';
import { buildUpiPaymentUri, generateUpiQrDataUrl, hasUpiConfigured } from '../lib/upi';
import { BillStatusBadge } from './ui/Primitives';

export function ChallanPreview({
  challan,
  settings,
  customer,
}: {
  challan: Challan;
  settings: BusinessSettings;
  customer?: Customer;
}) {
  return (
    <div className="print-area bg-white border border-slate-200 rounded-2xl overflow-hidden max-w-2xl mx-auto shadow-xs">
      <div className="bg-slate-900 text-white px-6 py-5 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-extrabold tracking-wide uppercase">{settings.businessName}</h2>
          <p className="text-xs text-slate-300 mt-0.5">{settings.tagline}</p>
          {settings.address && <p className="text-[11px] text-slate-400 mt-1">{settings.address}</p>}
          {settings.phone && <p className="text-[11px] text-slate-400">{settings.phone}</p>}
        </div>
        <div className="text-right shrink-0">
          <p className="text-xs font-bold uppercase tracking-wider text-amber-400">Work Challan</p>
          <p className="text-base font-bold mt-0.5 tabular-nums">{challan.challanNumber}</p>
          <p className="text-[11px] text-slate-300 mt-1">{formatDate(challan.challanDate)}</p>
        </div>
      </div>

      <div className="p-6 space-y-5">
        <div className="flex flex-wrap justify-between gap-4 text-sm border-b border-slate-100 pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase text-slate-400">Customer</p>
            <p className="font-bold text-slate-900 mt-0.5">{challan.customerName}</p>
            {customer?.phone && <p className="text-xs text-slate-500">{customer.phone}</p>}
          </div>
          <div className="text-right">
            <p className="text-[11px] font-semibold uppercase text-slate-400">Period</p>
            <p className="font-medium text-slate-800 mt-0.5">
              {formatDate(challan.periodFrom, 'dd MMM')} – {formatDate(challan.periodTo)}
            </p>
          </div>
        </div>

        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
              <th className="py-2 text-left">Work Description</th>
              <th className="py-2 text-right">Qty</th>
              {challan.showAmounts && <th className="py-2 text-right">Rate</th>}
              {challan.showAmounts && <th className="py-2 text-right">Amount</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {challan.items.map((item, idx) => (
              <tr key={idx}>
                <td className="py-2.5">
                  <p className="font-medium text-slate-900">{item.itemName}</p>
                  {item.description && <p className="text-xs text-slate-500">{item.description}</p>}
                </td>
                <td className="py-2.5 text-right tabular-nums text-slate-700">
                  {item.quantity} {item.unit}
                </td>
                {challan.showAmounts && (
                  <td className="py-2.5 text-right tabular-nums text-slate-700">{formatCurrency(item.rate)}</td>
                )}
                {challan.showAmounts && (
                  <td className="py-2.5 text-right tabular-nums font-medium text-slate-900">
                    {formatCurrency(item.amount)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex items-center justify-between pt-3 border-t border-slate-200">
          <span className="text-sm font-bold text-slate-700">Total Items / Qty</span>
          <span className="text-lg font-extrabold text-slate-900 tabular-nums">
            {challan.totalItems}
            {challan.showAmounts && (
              <span className="ml-4 text-emerald-700">{formatCurrency(challan.totalAmount)}</span>
            )}
          </span>
        </div>

        {challan.notes && (
          <p className="text-xs text-slate-500 bg-slate-50 rounded-xl p-3">Notes: {challan.notes}</p>
        )}
      </div>
    </div>
  );
}

export function BillPreview({
  bill,
  settings,
  customer,
}: {
  bill: Bill;
  settings: BusinessSettings;
  customer?: Customer;
}) {
  const combinedRemaining = Math.max(0, bill.totalPayable - bill.paidAmount);
  const [qrMode, setQrMode] = useState<'this_bill' | 'combined'>('this_bill');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const qrAmount = qrMode === 'combined' && bill.previousBalance > 0 ? combinedRemaining : bill.balanceDue;
  const showQr =
    hasUpiConfigured(settings) &&
    bill.status !== 'cancelled' &&
    bill.status !== 'paid' &&
    qrAmount > 0;

  useEffect(() => {
    if (!showQr || !settings.upiId) {
      setQrDataUrl('');
      return;
    }
    let mounted = true;
    void generateUpiQrDataUrl({
      upiId: settings.upiId,
      payeeName: settings.upiPayeeName || settings.businessName,
      amount: qrAmount,
      note: `${bill.billNumber} - ${bill.customerName}`,
      width: 200,
    }).then((url) => {
      if (mounted) setQrDataUrl(url);
    });
    return () => {
      mounted = false;
    };
  }, [showQr, settings.upiId, settings.upiPayeeName, settings.businessName, qrAmount, bill.billNumber, bill.customerName]);

  const upiLink = showQr && settings.upiId
    ? buildUpiPaymentUri({
        upiId: settings.upiId,
        payeeName: settings.upiPayeeName || settings.businessName,
        amount: qrAmount,
        note: `${bill.billNumber} - ${bill.customerName}`,
      })
    : '';
  return (
    <div className="print-area bg-white border border-slate-200 rounded-2xl overflow-hidden max-w-2xl mx-auto shadow-xs">
      <div className="bg-slate-900 text-white px-6 py-5 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-extrabold tracking-wide uppercase">{settings.businessName}</h2>
          <p className="text-xs text-slate-300 mt-0.5">{settings.tagline}</p>
          {settings.address && <p className="text-[11px] text-slate-400 mt-1">{settings.address}</p>}
          {(settings.phone || settings.gstin) && (
            <p className="text-[11px] text-slate-400">
              {[settings.phone, settings.gstin ? `GSTIN: ${settings.gstin}` : ''].filter(Boolean).join(' • ')}
            </p>
          )}
        </div>
        <div className="text-right shrink-0">
          <p className="text-xs font-bold uppercase tracking-wider text-amber-400">Work Bill</p>
          <p className="text-base font-bold mt-0.5 tabular-nums">{bill.billNumber}</p>
          <div className="mt-1.5">
            <BillStatusBadge status={bill.status} />
          </div>
        </div>
      </div>

      <div className="p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm border-b border-slate-100 pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase text-slate-400">Bill To</p>
            <p className="font-bold text-slate-900 mt-0.5">{bill.customerName}</p>
            {customer?.address && <p className="text-xs text-slate-500 mt-0.5">{customer.address}</p>}
            {customer?.phone && <p className="text-xs text-slate-500">{customer.phone}</p>}
          </div>
          <div className="sm:text-right space-y-1 text-xs">
            <p>
              <span className="text-slate-400">Bill Date:</span>{' '}
              <span className="font-semibold text-slate-800">{formatDate(bill.billDate)}</span>
            </p>
            <p>
              <span className="text-slate-400">Billing Period:</span>{' '}
              <span className="font-semibold text-slate-800">
                {formatDate(bill.periodFrom, 'dd MMM')} – {formatDate(bill.periodTo)}
              </span>
            </p>
            <p>
              <span className="text-slate-400">Due Date:</span>{' '}
              <span className="font-semibold text-slate-800">{formatDate(bill.dueDate)}</span>
            </p>
          </div>
        </div>

        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
              <th className="py-2 text-left">Particulars</th>
              <th className="py-2 text-right">Qty</th>
              <th className="py-2 text-right">Rate</th>
              <th className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {bill.items.map((item, idx) => (
              <tr key={idx}>
                <td className="py-2.5">
                  <p className="font-medium text-slate-900">{item.itemName}</p>
                  <p className="text-[11px] text-slate-400">
                    {formatDate(item.workDate, 'dd MMM')}
                    {item.description ? ` • ${item.description}` : ''}
                  </p>
                </td>
                <td className="py-2.5 text-right tabular-nums text-slate-700">
                  {item.quantity} {item.unit}
                </td>
                <td className="py-2.5 text-right tabular-nums text-slate-700">{formatCurrency(item.rate)}</td>
                <td className="py-2.5 text-right tabular-nums font-medium text-slate-900">
                  {formatCurrency(item.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals Breakdown */}
        <div className="bg-slate-50 rounded-2xl p-4 space-y-2 text-sm border border-slate-200/70">
          <div className="flex justify-between text-slate-600">
            <span>Subtotal</span>
            <span className="tabular-nums font-medium">{formatCurrency(bill.subtotal)}</span>
          </div>
          {bill.discount > 0 && (
            <div className="flex justify-between text-emerald-700">
              <span>Discount</span>
              <span className="tabular-nums">- {formatCurrency(bill.discount)}</span>
            </div>
          )}
          {bill.adjustment !== 0 && (
            <div className="flex justify-between text-slate-600">
              <span>Adjustment</span>
              <span className="tabular-nums">{formatCurrency(bill.adjustment)}</span>
            </div>
          )}
          {bill.taxAmount > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>
                {settings.taxLabel} ({bill.taxRate}%)
              </span>
              <span className="tabular-nums">{formatCurrency(bill.taxAmount)}</span>
            </div>
          )}
          <div className="flex justify-between font-semibold text-slate-900 pt-2 border-t border-slate-200">
            <span>Current Bill Amount</span>
            <span className="tabular-nums">{formatCurrency(bill.netAmount)}</span>
          </div>
          {bill.previousBalance !== 0 && (
            <div className="flex justify-between text-amber-800">
              <span>Previous Balance (Carried Forward)</span>
              <span className="tabular-nums font-medium">{formatCurrency(bill.previousBalance)}</span>
            </div>
          )}
          <div className="flex justify-between font-bold text-slate-900 pt-2 border-t border-slate-200">
            <span>Total Payable</span>
            <span className="tabular-nums">{formatCurrency(bill.totalPayable)}</span>
          </div>
          {bill.paidAmount > 0 && (
            <div className="flex justify-between text-emerald-700">
              <span>Amount Received (Against This Bill)</span>
              <span className="tabular-nums font-medium">- {formatCurrency(bill.paidAmount)}</span>
            </div>
          )}
          <div className="flex items-end justify-between pt-3 border-t-2 border-slate-900">
            <div>
              <p className="text-xs font-bold uppercase text-slate-500">
                {bill.previousBalance !== 0 ? 'Balance Due (This Bill)' : 'Balance Due'}
              </p>
              {bill.previousBalance !== 0 && (
                <p className="text-[11px] text-slate-500">
                  Incl. previous carried-forward: {formatCurrency(combinedRemaining)}
                </p>
              )}
            </div>
            <p className="text-2xl font-extrabold text-slate-900 tabular-nums">{formatCurrency(bill.balanceDue)}</p>
          </div>
        </div>

        {/* Dynamic Amount-Locked UPI QR Code */}
        {showQr && qrDataUrl && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 flex flex-col sm:flex-row items-center gap-4">
            <div className="bg-white p-2 rounded-xl border border-slate-200 shadow-xs shrink-0">
              <img src={qrDataUrl} alt={`UPI QR for ${formatCurrency(qrAmount)}`} className="w-28 h-28" />
            </div>
            <div className="flex-1 text-center sm:text-left space-y-1.5">
              <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-800">
                Scan & Pay Exact Bill Amount
              </p>
              <p className="text-xl font-black text-slate-900 tabular-nums">{formatCurrency(qrAmount)}</p>
              <p className="text-[11px] text-slate-600">
                Amount is pre-filled in GPay / PhonePe / Paytm — just enter your UPI PIN.
              </p>
              <p className="text-[11px] font-mono text-slate-500">UPI ID: {settings.upiId}</p>
              <div className="no-print flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                {bill.previousBalance > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setQrMode('this_bill')}
                      className={`text-[10px] font-bold px-2.5 py-1 rounded-lg border ${
                        qrMode === 'this_bill'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      This Bill ({formatCurrency(bill.balanceDue)})
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrMode('combined')}
                      className={`text-[10px] font-bold px-2.5 py-1 rounded-lg border ${
                        qrMode === 'combined'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      Incl. Prev ({formatCurrency(combinedRemaining)})
                    </button>
                  </>
                )}
                <a
                  href={upiLink}
                  className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                >
                  Open UPI App
                </a>
              </div>
            </div>
          </div>
        )}

        {bill.cancelReason && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
            <strong>Cancelled:</strong> {bill.cancelReason}
          </div>
        )}
        {bill.notes && <p className="text-xs text-slate-500">Notes: {bill.notes}</p>}
        {settings.billFooterNote && (
          <p className="text-[11px] text-slate-400 border-t border-slate-100 pt-3">{settings.billFooterNote}</p>
        )}
      </div>
    </div>
  );
}

export function ReceiptPreview({
  payment,
  settings,
  allocations,
  totalCustomerDue,
}: {
  payment: Payment;
  settings: BusinessSettings;
  allocations: PaymentAllocation[];
  totalCustomerDue: number;
}) {
  const activeAllocs = allocations.filter((a) => !a.isReversed);
  return (
    <div className="print-area bg-white border border-slate-200 rounded-2xl overflow-hidden max-w-xl mx-auto shadow-xs">
      <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-extrabold uppercase">{settings.businessName}</h2>
          <p className="text-[11px] text-slate-300">{settings.phone}</p>
        </div>
        <div className="text-right">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-400">Payment Receipt</p>
          <p className="text-sm font-bold tabular-nums">{payment.receiptNumber}</p>
        </div>
      </div>

      <div className="p-6 space-y-4">
        <div className="flex justify-between text-sm">
          <div>
            <p className="text-[11px] uppercase font-semibold text-slate-400">Received From</p>
            <p className="font-bold text-slate-900">{payment.customerName}</p>
          </div>
          <div className="text-right">
            <p className="text-[11px] uppercase font-semibold text-slate-400">Payment Date</p>
            <p className="font-semibold text-slate-800">{formatDate(payment.paymentDate)}</p>
          </div>
        </div>

        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center justify-between">
          <span className="text-sm font-semibold text-emerald-900">Amount Received</span>
          <span className="text-2xl font-extrabold text-emerald-700 tabular-nums">
            {formatCurrency(payment.amount)}
          </span>
        </div>

        <div className="divide-y divide-slate-100 text-sm">
          <div className="py-2 flex justify-between">
            <span className="text-slate-500">Payment Mode</span>
            <span className="font-medium uppercase">{payment.paymentMode.replace('_', ' ')}</span>
          </div>
          {payment.referenceNumber && (
            <div className="py-2 flex justify-between">
              <span className="text-slate-500">Reference #</span>
              <span className="font-medium">{payment.referenceNumber}</span>
            </div>
          )}
          <div className="py-2 flex justify-between gap-4">
            <span className="text-slate-500">Allocated Against</span>
            <span className="font-medium text-right">
              {activeAllocs.length
                ? activeAllocs.map((a) => `${a.billNumber} (${formatCurrency(a.amount)})`).join(', ')
                : payment.unallocatedAmount > 0
                ? `Advance (${formatCurrency(payment.unallocatedAmount)})`
                : '—'}
            </span>
          </div>
          {payment.unallocatedAmount > 0 && activeAllocs.length > 0 && (
            <div className="py-2 flex justify-between text-sky-700">
              <span>Unallocated Advance</span>
              <span className="font-semibold tabular-nums">{formatCurrency(payment.unallocatedAmount)}</span>
            </div>
          )}
          <div className="py-2.5 flex justify-between font-bold text-slate-900">
            <span>Total Customer Outstanding</span>
            <span className="tabular-nums">{formatCurrency(totalCustomerDue)}</span>
          </div>
        </div>

        {payment.status === 'reversed' && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
            <strong>REVERSED:</strong> {payment.reversalReason}
          </div>
        )}
        {payment.notes && <p className="text-xs text-slate-500">Notes: {payment.notes}</p>}
        <p className="text-[11px] text-slate-400 pt-2 border-t border-slate-100">{settings.receiptFooterNote}</p>
      </div>
    </div>
  );
}
