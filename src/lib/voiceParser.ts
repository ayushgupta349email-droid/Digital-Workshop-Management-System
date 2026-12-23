import type { Customer, PaymentMode } from '../types';
import { similarityScore, todayISO } from './utils';

export interface ParsedWorkItemDraft {
  itemName: string;
  quantity: number;
  unit: string;
  rate?: number;
  amount?: number;
  description?: string;
}

export interface ParsedWorkResult {
  transcript: string;
  customerId?: string;
  customerName: string;
  customerConfidence: number;
  items: ParsedWorkItemDraft[];
  notes?: string;
}

export interface ParsedPaymentResult {
  transcript: string;
  customerId?: string;
  customerName: string;
  customerConfidence: number;
  amount?: number;
  paymentMode: PaymentMode;
  paymentDate: string;
  notes?: string;
}

// Spoken number words in English & Hindi/Hinglish
const WORD_NUMBERS: Record<string, number> = {
  zero: 0, ek: 1, one: 1, do: 2, two: 2, teen: 3, tin: 3, three: 3,
  char: 4, chaar: 4, four: 4, panch: 5, paanch: 5, five: 5,
  chhe: 6, chhah: 6, six: 6, saat: 7, seven: 7, aath: 8, eight: 8,
  nau: 9, nine: 9, das: 10, ten: 10, gyarah: 11, barah: 12,
  pandrah: 15, bees: 20, pachees: 25, tees: 30, chalis: 40, pachas: 50,
  sau: 100, hazaar: 1000, hajar: 1000,
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5,
  'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10,
};

const UNIT_ALIASES: Array<[RegExp, string]> = [
  [/\b(pcs|pc|piece|pieces|nag|nos|number|numbers|नग|पीस)\b/i, 'pcs'],
  [/\b(job|jobs|work|kaam|काम)\b/i, 'job'],
  [/\b(set|sets|pair|jodi|सेट|जोड़ी)\b/i, 'set'],
  [/\b(meter|meters|metre|mtr|m|मीटर)\b/i, 'mtr'],
  [/\b(feet|foot|ft|फीट)\b/i, 'ft'],
  [/\b(kg|kilo|kilos|kilogram|किलो)\b/i, 'kg'],
  [/\b(ltr|liter|litre|liters|लीटर)\b/i, 'ltr'],
];

function normalizeNumbers(text: string): string {
  let out = text.replace(/(\d),(\d)/g, '$1$2');
  Object.entries(WORD_NUMBERS).forEach(([word, num]) => {
    const regex = new RegExp(`(^|\\s)${word}(?=\\s|$)`, 'gi');
    out = out.replace(regex, `$1${num}`);
  });
  return out;
}

function detectUnit(segment: string, fallback = 'pcs'): string {
  for (const [rx, unit] of UNIT_ALIASES) {
    if (rx.test(segment)) return unit;
  }
  return fallback;
}

function findBestCustomer(
  text: string,
  customers: Customer[]
): { customer?: Customer; confidence: number } {
  const lower = text.toLowerCase();
  let best: Customer | undefined;
  let bestScore = 0;

  for (const c of customers) {
    if (c.status !== 'active') continue;
    const cname = c.name.toLowerCase();
    if (lower.includes(cname)) {
      return { customer: c, confidence: 1 };
    }
    const score = similarityScore(cname, lower);
    const firstWord = cname.split(/\s+/)[0];
    const wordBonus = firstWord && firstWord.length >= 3 && lower.includes(firstWord) ? 0.65 : 0;
    const finalScore = Math.max(score, wordBonus);
    if (finalScore > bestScore) {
      bestScore = finalScore;
      best = c;
    }
  }
  return { customer: bestScore >= 0.55 ? best : undefined, confidence: bestScore };
}

function capitalizeWords(str: string): string {
  return str
    .trim()
    .split(/\s+/)
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

/**
 * Free-form natural voice parser — NO item directory required!
 * Records exact spoken/written item descriptions directly from speech.
 * Example: "Rahul Traders ke liye 2 hydraulic pipe 1 inch aur 3 elbow fitting 1500 rupaye"
 */
export function parseNaturalWorkSpeech(
  rawTranscript: string,
  customers: Customer[]
): ParsedWorkResult {
  const normalized = normalizeNumbers(rawTranscript.trim());
  const { customer, confidence } = findBestCustomer(normalized, customers);

  let customerName = customer?.name ?? '';
  if (!customerName) {
    const m = normalized.match(/^(.+?)\s+(?:ke liye|ki liye|for|ko|ka|ki|के लिए|को)\b/i);
    if (m?.[1]) customerName = capitalizeWords(m[1].trim());
  }

  let body = normalized;
  if (customer) {
    const esc = customer.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    body = body.replace(new RegExp(esc, 'i'), ' ');
  } else if (customerName) {
    const esc = customerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    body = body.replace(new RegExp(esc, 'i'), ' ');
  }

  body = body
    .replace(/\b(ke liye|ki liye|for|record|entry|add|aaj|today|के लिए|का|की|आज)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Split multi-item speech clauses by "aur", "and", ",", "+", "&", "और"
  const clauses = body
    .split(/\s*(?:\baur\b|\band\b|\bplus\b|,|\+|&|और|अने)\s*/i)
    .map((c) => c.trim())
    .filter((c) => c.length >= 2);

  const parsedItems: ParsedWorkItemDraft[] = [];

  for (const clause of clauses) {
    let amount: number | undefined;
    let cleaned = clause;

    // Extract explicit amount if spoken ("1500 rupaye", "₹500", "rs 800")
    const amtMatch = cleaned.match(
      /(?:₹|rs\.?|inr)\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*(?:rupaye|rupees?|rs\.?|रुपये|रुपए|₹)/i
    );
    if (amtMatch) {
      amount = Number(amtMatch[1] || amtMatch[2]);
      cleaned = cleaned.replace(amtMatch[0], ' ').trim();
    }

    // Extract quantity (first number at start or anywhere remaining)
    let quantity = 1;
    const qtyMatch = cleaned.match(/^\s*(\d+(?:\.\d{1,2})?)\b/) || cleaned.match(/\b(\d+(?:\.\d{1,2})?)\b/);
    if (qtyMatch) {
      quantity = Number(qtyMatch[1]) || 1;
      cleaned = cleaned.replace(qtyMatch[0], ' ').trim();
    }

    const unit = detectUnit(clause, 'pcs');
    // Remove only trailing standalone unit words so the spoken description remains natural & exact
    const freeTextName = cleaned
      .replace(/\b(pcs|pc|piece|pieces|nag|nos|job|jobs|set|sets|mtr|meter|meters|ft|feet|kg|ltr|नग|पीस)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!freeTextName) continue;

    const rate =
      amount !== undefined && quantity > 0
        ? Math.round((amount / quantity) * 100) / 100
        : undefined;

    parsedItems.push({
      itemName: capitalizeWords(freeTextName),
      quantity,
      unit,
      rate,
      amount,
    });
  }

  return {
    transcript: rawTranscript,
    customerId: customer?.id,
    customerName,
    customerConfidence: confidence,
    items: parsedItems,
  };
}

/**
 * Parse natural spoken payment entry.
 * Example: "Rahul Traders se aaj 3000 rupaye cash mile"
 */
export function parseNaturalPaymentSpeech(
  rawTranscript: string,
  customers: Customer[]
): ParsedPaymentResult {
  const normalized = normalizeNumbers(rawTranscript.trim());
  const { customer, confidence } = findBestCustomer(normalized, customers);

  let customerName = customer?.name ?? '';
  if (!customerName) {
    const m = normalized.match(/^(.+?)\s+(?:se|from|ne|द्वारा|से|ने)\b/i);
    if (m?.[1]) customerName = capitalizeWords(m[1].trim());
  }

  let amount: number | undefined;
  const amtMatch = normalized.match(
    /(?:₹|rs\.?|inr)\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*(?:rupaye|rupees?|rs\.?|रुपये|रुपए|₹)?/i
  );
  if (amtMatch) {
    const val = Number(amtMatch[1] || amtMatch[2]);
    if (val > 0) amount = val;
  }

  let paymentMode: PaymentMode = 'cash';
  if (/\b(upi|gpay|google pay|phonepe|paytm|qr|online|यूपीआई)\b/i.test(normalized)) {
    paymentMode = 'upi';
  } else if (/\b(bank|neft|rtgs|imps|transfer|account|बैंक)\b/i.test(normalized)) {
    paymentMode = 'bank_transfer';
  } else if (/\b(cheque|check|chq|चेक)\b/i.test(normalized)) {
    paymentMode = 'cheque';
  } else if (/\b(cash|nakad|रोकड़|कैश)\b/i.test(normalized)) {
    paymentMode = 'cash';
  }

  return {
    transcript: rawTranscript,
    customerId: customer?.id,
    customerName,
    customerConfidence: confidence,
    amount,
    paymentMode,
    paymentDate: todayISO(),
    notes: rawTranscript.trim(),
  };
}
