import QRCode from 'qrcode';
import type { BusinessSettings } from '../types';

/**
 * Builds a standard NPCI UPI deep-link URI with pre-filled exact amount.
 * Supported by GPay, PhonePe, Paytm, BHIM, Amazon Pay, CRED, etc.
 */
export function buildUpiPaymentUri(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note?: string;
}): string {
  const cleanId = params.upiId.trim();
  const amt = Math.max(0, Number(params.amount || 0));
  const query = new URLSearchParams();
  query.set('pa', cleanId);
  query.set('pn', (params.payeeName || 'Ayush Enterprise').trim());
  if (amt > 0) {
    query.set('am', amt.toFixed(2));
  }
  query.set('cu', 'INR');
  if (params.note?.trim()) {
    query.set('tn', params.note.trim().slice(0, 50));
  }
  return `upi://pay?${query.toString()}`;
}

export async function generateUpiQrDataUrl(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note?: string;
  width?: number;
}): Promise<string> {
  const uri = buildUpiPaymentUri(params);
  return QRCode.toDataURL(uri, {
    width: params.width ?? 220,
    margin: 1,
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
    errorCorrectionLevel: 'M',
  });
}

export function hasUpiConfigured(settings: BusinessSettings): boolean {
  return Boolean(settings.upiId && settings.upiId.trim().includes('@'));
}
