import { format, parseISO, differenceInDays, startOfWeek, endOfWeek } from 'date-fns';
import * as XLSX from 'xlsx';

export function uid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function todayISO(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

export function nowISO(): string {
  return new Date().toISOString();
}

export function formatCurrency(amount: number | undefined | null, currency = 'INR'): string {
  const val = Number(amount ?? 0);
  if (!Number.isFinite(val)) return '₹0';
  if (currency === 'INR') {
    const abs = Math.abs(val);
    const formatted = new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(abs);
    return `${val < 0 ? '-' : ''}₹${formatted}`;
  }
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(val);
}

export function formatDate(dateStr?: string | null, fmt = 'dd MMM yyyy'): string {
  if (!dateStr) return '—';
  try {
    return format(parseISO(dateStr.slice(0, 10)), fmt);
  } catch {
    return dateStr;
  }
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return format(new Date(iso), 'dd MMM yyyy, hh:mm a');
  } catch {
    return iso;
  }
}

export function getCurrentWeekRange(weekStartsOn: 0 | 1 | 2 | 3 | 4 | 5 | 6 = 1): { from: string; to: string } {
  const now = new Date();
  return {
    from: format(startOfWeek(now, { weekStartsOn }), 'yyyy-MM-dd'),
    to: format(endOfWeek(now, { weekStartsOn }), 'yyyy-MM-dd'),
  };
}

export function daysBetween(fromDateStr: string, toDateStr = todayISO()): number {
  try {
    return differenceInDays(parseISO(toDateStr.slice(0, 10)), parseISO(fromDateStr.slice(0, 10)));
  } catch {
    return 0;
  }
}

export function addDaysISO(dateStr: string, days: number): string {
  const d = parseISO(dateStr.slice(0, 10));
  d.setDate(d.getDate() + days);
  return format(d, 'yyyy-MM-dd');
}

export function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

/** Simple case-insensitive similarity score (0..1) for voice fuzzy matching */
export function similarityScore(a: string, b: string): number {
  const s1 = a.toLowerCase().trim();
  const s2 = b.toLowerCase().trim();
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s2.includes(s1) || s1.includes(s2)) return 0.85;

  const t1 = new Set(s1.split(/\s+/).filter((w) => w.length > 1));
  const t2 = new Set(s2.split(/\s+/).filter((w) => w.length > 1));
  if (t1.size === 0 || t2.size === 0) return 0;

  let overlap = 0;
  t1.forEach((word) => {
    if (t2.has(word)) {
      overlap += 1;
    } else {
      t2.forEach((w2) => {
        if (w2.length > 2 && word.length > 2 && (w2.startsWith(word) || word.startsWith(w2))) {
          overlap += 0.6;
        }
      });
    }
  });
  return Math.min(1, overlap / Math.max(t1.size, t2.size));
}

/** Export array of flat objects to CSV (with UTF-8 BOM so ₹ renders properly in Excel) */
export function exportToCSV(filename: string, rows: Array<Record<string, unknown>>): void {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const escape = (v: unknown) => {
    const str = v === null || v === undefined ? '' : String(v);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [
    headers.map(escape).join(','),
    ...rows.map((row) => headers.map((h) => escape(row[h])).join(',')),
  ].join('\r\n');

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

/** Export array of flat objects to Excel (.xlsx) */
export function exportToExcel(filename: string, sheetName: string, rows: Array<Record<string, unknown>>): void {
  const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Message: 'No records' }]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Share text (and optional PDF file via Web Share API on Android) to WhatsApp */
export async function shareViaWhatsApp(
  phone: string | undefined,
  message: string,
  pdfBlob?: Blob,
  pdfFilename?: string
): Promise<'native_share' | 'whatsapp_url'> {
  if (
    pdfBlob &&
    pdfFilename &&
    typeof navigator !== 'undefined' &&
    typeof File !== 'undefined' &&
    navigator.canShare
  ) {
    try {
      const file = new File([pdfBlob], pdfFilename, { type: 'application/pdf' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: pdfFilename.replace(/\.pdf$/i, ''),
          text: message,
        });
        return 'native_share';
      }
    } catch {
      // Fall back to WhatsApp link below
    }
  }
  const cleanPhone = (phone ?? '').replace(/[^\d]/g, '');
  const formattedPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
  const encoded = encodeURIComponent(message);
  const url = formattedPhone
    ? `https://wa.me/${formattedPhone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
  window.open(url, '_blank', 'noopener,noreferrer');
  return 'whatsapp_url';
}

export function formatPhoneForDisplay(phone?: string): string {
  return phone?.trim() || '—';
}
