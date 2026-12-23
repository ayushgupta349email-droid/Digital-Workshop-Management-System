import type { Customer, PaymentMode, WorkshopItem } from '../types';
import { similarityScore, todayISO } from './utils';

export interface ParsedWorkItemDraft {
  itemId?: string;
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
  let out = text;
  // Remove commas in numbers like 3,000
  out = out.replace(/(\d),(\d)/g, '$1$2');
  // Convert spoken word numbers surrounded by spaces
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
    // Also match first significant word of customer name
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

function findBestItem(segment: string, items: WorkshopItem[]): WorkshopItem | undefined {
  const lower = segment.toLowerCase();
  let best: WorkshopItem | undefined;
  let bestScore = 0;

  for (const item of items) {
    if (!item.isActive) continue;
    const candidates = [item.name, ...item.aliases].map((s) => s.toLowerCase());
    for (const cand of candidates) {
      if (!cand) continue;
      if (lower.includes(cand)) {
        const lenBonus = Math.min(0.15, cand.length / 100);
        const s = 0.9 + lenBonus;
        if (s > bestScore) {
          bestScore = s;
          best = item;
        }
      } else {
        const s = similarityScore(cand, lower);
        if (s > bestScore) {
          bestScore = s;
          best = item;
        }
      }
    }
  }
  return bestScore >= 0.45 ? best : undefined;
}

/**
 * Parse natural spoken workshop work entry into structured customer + multiple items.
 * Example: "Rahul Traders ke liye 2 hydraulic pipe aur 3 hydraulic fitting 1500 rupaye"
 */
export function parseNaturalWorkSpeech(
  rawTranscript: string,
  customers: Customer[],
  items: WorkshopItem[]
): ParsedWorkResult {
  const normalized = normalizeNumbers(rawTranscript.trim());
  const { customer, confidence } = findBestCustomer(normalized, customers);

  // Try extracting customer name before "ke liye" / "for" / "ka" / "ki" if unmatched
  let customerName = customer?.name ?? '';
  if (!customerName) {
    const m = normalized.match(/^(.+?)\s+(?:ke liye|ki liye|for|ko|ka|ki|के लिए|को)\b/i);
    if (m?.[1]) {
      customerName = m[1].trim();
    }
  }

  // Remove customer phrase prefix to focus on items
  let body = normalized;
  if (customer) {
    const esc = customer.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    body = body.replace(new RegExp(esc, 'i'), ' ');
  }
  body = body
    .replace(/\b(ke liye|ki liye|for|kaam|record|entry|add|aaj|today|के लिए|का|की|आज)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Split into multiple item clauses by "aur", "and", ",", "+", "और", "अने"
  const clauses = body
    .split(/\s*(?:\baur\b|\band\b|\bplus\b|,|\+|&|और|अने)\s*/i)
    .map((c) => c.trim())
    .filter((c) => c.length >= 2);

  const parsedItems: ParsedWorkItemDraft[] = [];

  for (const clause of clauses) {
    // Check explicit rupee amount: "1500 rupaye", "rs 500", "₹1200", "500 rupees"
    let amount: number | undefined;
    let cleaned = clause;
    const amtMatch = cleaned.match(
      /(?:₹|rs\.?|inr)\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*(?:rupaye|rupees?|rs\.?|रुपये|रुपए|₹)/i
    );
    if (amtMatch) {
      amount = Number(amtMatch[1] || amtMatch[2]);
      cleaned = cleaned.replace(amtMatch[0], ' ').trim();
    }

    // Extract quantity (first remaining number)
    let quantity = 1;
    const qtyMatch = cleaned.match(/\b(\d+(?:\.\d{1,2})?)\b/);
    if (qtyMatch) {
      quantity = Number(qtyMatch[1]) || 1;
      cleaned = cleaned.replace(qtyMatch[0], ' ').trim();
    }

    const matchedItem = findBestItem(cleaned, items);
    const unit = detectUnit(clause, matchedItem?.defaultUnit ?? 'pcs');
    const cleanName = matchedItem?.name ?? cleaned.replace(/\b(pcs|pc|piece|pieces|job|set|mtr|meter|ft|feet|kg|ltr)\b/gi, '').trim();

    if (!cleanName && !matchedItem) continue;

    const rate =
      amount !== undefined && quantity > 0
        ? Math.round((amount / quantity) * 100) / 100
        : matchedItem?.defaultRate;

    const finalAmount =
      amount !== undefined
        ? amount
        : rate !== undefined
        ? Math.round(rate * quantity * 100) / 100
        : undefined;

    parsedItems.push({
      itemId: matchedItem?.id,
      itemName: cleanName || 'Workshop Job',
      quantity,
      unit,
      rate,
      amount: finalAmount,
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
    if (m?.[1]) customerName = m[1].trim();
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
