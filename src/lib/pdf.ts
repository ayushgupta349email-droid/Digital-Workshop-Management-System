import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Bill, BusinessSettings, Challan, Customer, LedgerEntry, Payment, PaymentAllocation } from '../types';
import { formatDate } from './utils';

// Helvetica in jsPDF does not include the Unicode ₹ glyph; use "Rs. " for crisp PDF output everywhere.
function pdfMoney(val: number): string {
  const n = Number(val ?? 0);
  const abs = Math.abs(n);
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return `${n < 0 ? '-' : ''}Rs. ${formatted}`;
}

function addBusinessHeader(doc: jsPDF, settings: BusinessSettings, docTitle: string, docNumber: string): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  // Dark slate header band
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 30, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(settings.businessName.toUpperCase(), 14, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  const sub = [settings.tagline, settings.address].filter(Boolean).join(' | ');
  if (sub) doc.text(sub.slice(0, 95), 14, 19);
  const contact = [settings.phone, settings.email, settings.gstin ? `GSTIN: ${settings.gstin}` : '']
    .filter(Boolean)
    .join(' | ');
  if (contact) doc.text(contact, 14, 24.5);

  doc.setTextColor(245, 158, 11);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(docTitle, pageWidth - 14, 13, { align: 'right' });

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(10);
  doc.text(docNumber, pageWidth - 14, 20, { align: 'right' });

  doc.setTextColor(15, 23, 42);
  return 38;
}

export function generateChallanPDF(challan: Challan, settings: BusinessSettings, customer?: Customer): Blob {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = addBusinessHeader(doc, settings, 'WORK CHALLAN', challan.challanNumber);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('Customer:', 14, y);
  doc.setFont('helvetica', 'normal');
  doc.text(challan.customerName, 36, y);
  doc.setFont('helvetica', 'bold');
  doc.text('Date:', 135, y);
  doc.setFont('helvetica', 'normal');
  doc.text(formatDate(challan.challanDate), 152, y);
  y += 6;
  if (customer?.phone) {
    doc.text(`Phone: ${customer.phone}`, 36, y);
  }
  doc.setFont('helvetica', 'bold');
  doc.text('Period:', 135, y);
  doc.setFont('helvetica', 'normal');
  doc.text(`${formatDate(challan.periodFrom, 'dd MMM')} - ${formatDate(challan.periodTo)}`, 152, y);
  y += 8;

  const head = challan.showAmounts
    ? [['#', 'Work Description', 'Date', 'Qty', 'Rate', 'Amount']]
    : [['#', 'Work Description', 'Date', 'Qty', 'Unit']];

  const body = challan.items.map((item, idx) =>
    challan.showAmounts
      ? [
          String(idx + 1),
          item.description ? `${item.itemName}\n${item.description}` : item.itemName,
          formatDate(item.workDate, 'dd MMM'),
          `${item.quantity} ${item.unit}`,
          pdfMoney(item.rate),
          pdfMoney(item.amount),
        ]
      : [
          String(idx + 1),
          item.description ? `${item.itemName}\n${item.description}` : item.itemName,
          formatDate(item.workDate, 'dd MMM'),
          String(item.quantity),
          item.unit,
        ]
  );

  autoTable(doc, {
    startY: y,
    head,
    body,
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontSize: 9 },
    styles: { fontSize: 9, cellPadding: 3 },
  });

  const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`Total Items / Qty: ${challan.totalItems}`, 14, finalY);
  if (challan.showAmounts) {
    doc.text(`Total Value: ${pdfMoney(challan.totalAmount)}`, 196, finalY, { align: 'right' });
  }
  if (challan.notes) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(`Notes: ${challan.notes}`, 14, finalY + 8);
  }

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('Receiver Signature', 14, 275);
  doc.text(`For ${settings.businessName}`, 196, 275, { align: 'right' });

  return doc.output('blob');
}

export function generateBillPDF(
  bill: Bill,
  settings: BusinessSettings,
  customer?: Customer,
  qrDataUrl?: string,
  qrAmountOverride?: number
): Blob {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = addBusinessHeader(doc, settings, 'WORK BILL', bill.billNumber);

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text('BILL TO:', 14, y);
  doc.setFont('helvetica', 'normal');
  doc.text(bill.customerName, 14, y + 5.5);
  if (customer?.address) doc.text(customer.address.slice(0, 50), 14, y + 10.5);
  if (customer?.phone) doc.text(`Phone: ${customer.phone}`, 14, y + (customer.address ? 15.5 : 10.5));

  doc.setFont('helvetica', 'bold');
  doc.text('Bill Date:', 132, y);
  doc.setFont('helvetica', 'normal');
  doc.text(formatDate(bill.billDate), 196, y, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.text('Billing Period:', 132, y + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`${formatDate(bill.periodFrom, 'dd MMM')} - ${formatDate(bill.periodTo)}`, 196, y + 5.5, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.text('Due Date:', 132, y + 11);
  doc.setFont('helvetica', 'normal');
  doc.text(formatDate(bill.dueDate), 196, y + 11, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.text('Status:', 132, y + 16.5);
  doc.setFont('helvetica', 'normal');
  doc.text(bill.status.replace('_', ' ').toUpperCase(), 196, y + 16.5, { align: 'right' });

  y += 25;

  autoTable(doc, {
    startY: y,
    head: [['#', 'Particulars', 'Date', 'Qty', 'Rate', 'Amount']],
    body: bill.items.map((item, idx) => [
      String(idx + 1),
      item.description ? `${item.itemName}\n${item.description}` : item.itemName,
      formatDate(item.workDate, 'dd MMM'),
      `${item.quantity} ${item.unit}`,
      pdfMoney(item.rate),
      pdfMoney(item.amount),
    ]),
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 9 },
    columnStyles: {
      0: { cellWidth: 10 },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
    },
    styles: { fontSize: 9, cellPadding: 3 },
  });

  let sy = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  const summaryRows: Array<[string, string, boolean?]> = [['Subtotal', pdfMoney(bill.subtotal)]];
  if (bill.discount > 0) summaryRows.push(['Discount', `- ${pdfMoney(bill.discount)}`]);
  if (bill.adjustment !== 0) summaryRows.push(['Adjustment', pdfMoney(bill.adjustment)]);
  if (bill.taxAmount > 0) summaryRows.push([`${settings.taxLabel} (${bill.taxRate}%)`, pdfMoney(bill.taxAmount)]);
  summaryRows.push(['Current Bill Amount', pdfMoney(bill.netAmount), true]);
  if (bill.previousBalance !== 0) {
    summaryRows.push(['Previous Balance (Carried Fwd)', pdfMoney(bill.previousBalance)]);
  }
  summaryRows.push(['Total Payable', pdfMoney(bill.totalPayable), true]);
  if (bill.paidAmount > 0) {
    summaryRows.push(['Amount Received (This Bill)', `- ${pdfMoney(bill.paidAmount)}`]);
  }
  const netBalanceAfterThis = Math.max(0, bill.totalPayable - bill.paidAmount);
  summaryRows.push(['Remaining This Bill', pdfMoney(bill.balanceDue)]);
  if (bill.previousBalance !== 0) {
    summaryRows.push(['Total Incl. Previous Due', pdfMoney(netBalanceAfterThis), true]);
  }

  for (const [label, val, bold] of summaryRows) {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 10 : 9);
    doc.text(label, 120, sy);
    doc.text(val, pageWidth - 14, sy, { align: 'right' });
    sy += bold ? 6.5 : 5.5;
  }

  if (bill.notes) {
    sy += 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`Notes: ${bill.notes}`, 14, sy);
  }

  // Embed amount-locked UPI Payment QR code directly in the Bill PDF
  if (qrDataUrl && settings.upiId && bill.status !== 'cancelled' && bill.status !== 'paid') {
    const qrAmt = qrAmountOverride ?? bill.balanceDue;
    if (qrAmt > 0) {
      const qrY = Math.min(Math.max(sy + 4, 212), 232);
      doc.setFillColor(236, 253, 245);
      doc.setDrawColor(167, 243, 208);
      doc.roundedRect(14, qrY, 96, 36, 2, 2, 'FD');
      doc.addImage(qrDataUrl, 'PNG', 17, qrY + 3, 30, 30);
      doc.setTextColor(6, 95, 70);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('SCAN TO PAY (UPI)', 51, qrY + 10);
      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      doc.text(pdfMoney(qrAmt), 51, qrY + 17.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text('Amount pre-filled. Just enter PIN.', 51, qrY + 23.5);
      doc.text(`UPI: ${settings.upiId}`, 51, qrY + 29);
    }
  }

  if (settings.billFooterNote) {
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(settings.billFooterNote, 14, 276);
  }
  doc.text(`Authorised Signatory (${settings.businessName})`, pageWidth - 14, 276, { align: 'right' });

  return doc.output('blob');
}

export function generateReceiptPDF(
  payment: Payment,
  settings: BusinessSettings,
  allocations: PaymentAllocation[],
  totalCustomerDue: number,
  remainingBillDue?: number
): Blob {
  const doc = new jsPDF({ unit: 'mm', format: 'a5', orientation: 'landscape' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = addBusinessHeader(doc, settings, 'PAYMENT RECEIPT', payment.receiptNumber);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('Received From:', 14, y);
  doc.setFont('helvetica', 'normal');
  doc.text(payment.customerName, 46, y);

  doc.setFont('helvetica', 'bold');
  doc.text('Date:', 140, y);
  doc.setFont('helvetica', 'normal');
  doc.text(formatDate(payment.paymentDate), pageWidth - 14, y, { align: 'right' });
  y += 8;

  doc.setFillColor(241, 245, 249);
  doc.roundedRect(14, y, pageWidth - 28, 18, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Amount Received:', 20, y + 11);
  doc.setFontSize(15);
  doc.setTextColor(21, 128, 61);
  doc.text(pdfMoney(payment.amount), pageWidth - 20, y + 11.5, { align: 'right' });
  doc.setTextColor(15, 23, 42);
  y += 26;

  doc.setFontSize(9.5);
  const rows: Array<[string, string]> = [
    ['Payment Mode', payment.paymentMode.replace('_', ' ').toUpperCase()],
    ['Reference / UTR', payment.referenceNumber || '—'],
    [
      'Allocated Against',
      allocations.length
        ? allocations.filter((a) => !a.isReversed).map((a) => `${a.billNumber} (${pdfMoney(a.amount)})`).join(', ')
        : payment.unallocatedAmount > 0
        ? `Unallocated Advance (${pdfMoney(payment.unallocatedAmount)})`
        : '—',
    ],
  ];
  if (remainingBillDue !== undefined) {
    rows.push(['Remaining Selected Bill Balance', pdfMoney(remainingBillDue)]);
  }
  rows.push(['Total Customer Outstanding Balance', pdfMoney(totalCustomerDue)]);
  if (payment.notes) rows.push(['Notes', payment.notes]);

  autoTable(doc, {
    startY: y,
    body: rows,
    theme: 'plain',
    styles: { fontSize: 9.5, cellPadding: 2.2 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 68 } },
  });

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(settings.receiptFooterNote || 'Payment received with thanks.', 14, 136);
  doc.text(`For ${settings.businessName}`, pageWidth - 14, 136, { align: 'right' });

  return doc.output('blob');
}

export function generateStatementPDF(
  customer: Customer,
  entries: LedgerEntry[],
  settings: BusinessSettings,
  periodLabel: string
): Blob {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = addBusinessHeader(doc, settings, 'ACCOUNT STATEMENT', customer.customerCode);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text(customer.name, 14, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  if (customer.phone) doc.text(`Phone: ${customer.phone}`, 14, y + 5);
  doc.text(`Period: ${periodLabel}`, 196, y, { align: 'right' });
  y += 12;

  let running = 0;
  let totalDebit = 0;
  let totalCredit = 0;
  const body = entries.map((e) => {
    totalDebit += e.debit;
    totalCredit += e.credit;
    running += e.debit - e.credit;
    return [
      formatDate(e.entryDate, 'dd MMM yy'),
      e.referenceNumber || '—',
      e.particulars,
      e.debit > 0 ? pdfMoney(e.debit) : '—',
      e.credit > 0 ? pdfMoney(e.credit) : '—',
      pdfMoney(running),
    ];
  });

  autoTable(doc, {
    startY: y,
    head: [['Date', 'Ref #', 'Particulars', 'Debit', 'Credit', 'Balance']],
    body,
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
    styles: { fontSize: 8.2, cellPadding: 2.5 },
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right', fontStyle: 'bold' },
    },
  });

  const fy = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`Total Debits: ${pdfMoney(totalDebit)}`, 14, fy);
  doc.text(`Total Credits: ${pdfMoney(totalCredit)}`, 90, fy);
  doc.text(`Closing Balance: ${pdfMoney(running)}`, 196, fy, { align: 'right' });

  return doc.output('blob');
}

export function generateReportPDF(
  title: string,
  subtitle: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  settings: BusinessSettings
): Blob {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: headers.length > 6 ? 'landscape' : 'portrait' });
  const y = addBusinessHeader(doc, settings, 'REPORT', formatDate(new Date().toISOString()));
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text(title, 14, y);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text(subtitle, 14, y + 5.5);

  autoTable(doc, {
    startY: y + 10,
    head: [headers],
    body: rows.map((r) => r.map((v) => String(v ?? ''))),
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontSize: 8 },
    styles: { fontSize: 8, cellPadding: 2.2 },
  });

  return doc.output('blob');
}
