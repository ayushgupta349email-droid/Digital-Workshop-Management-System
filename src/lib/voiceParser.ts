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

export interface PatternLineDraft {
  id: string;
  itemName: string;
  qtyUnitRaw: string;
  quantity: number;
  unit: string;
  partyName: string;
  customerId?: string;
  amountRaw: string;
  amount?: number;
  rate?: number;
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
  nau: 9, nine: 9, das: 10, ten: 10,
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

export function normalizeHydraulicShorthand(raw: string): string {
  return raw
    // "5/16 inch" or "1/2 inches" -> 5/16" or 1/2"
    .replace(/(\d+(?:\/\d+)?|\d+\.\d+)\s*(?:inch|inches|इंच)\b/gi, '$1"')
    // "1200 mm" -> 1200mm
    .replace(/(\d+)\s+mm\b/gi, '$1mm')
    // "f by f" / "f/f" -> F/F
    .replace(/\b([fm])\s*(?:by|\/)\s*([fm])\b/gi, (_, a: string, b: string) => `${a.toUpperCase()}/${b.toUpperCase()}`)
    // Common uppercase hydraulic acronyms
    .replace(/\blpg\b/gi, 'LPG')
    .replace(/\bbsp\b/gi, 'BSP')
    .replace(/\bnpt\b/gi, 'NPT')
    .replace(/\bjic\b/gi, 'JIC')
    .replace(/\borfs\b/gi, 'ORFS')
    .replace(/\br\s*([1246])\b/gi, 'R$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseQtyAndUnit(raw: string): { quantity: number; unit: string } {
  const cleaned = normalizeNumbers(raw.trim());
  const qtyMatch = cleaned.match(/(\d+(?:\.\d{1,3})?)/);
  const quantity = qtyMatch ? Number(qtyMatch[1]) || 1 : 1;
  let unit = 'pcs';
  for (const [rx, u] of UNIT_ALIASES) {
    if (rx.test(cleaned)) {
      unit = u;
      break;
    }
  }
  return { quantity, unit };
}

export function parseAmountValue(raw: string): number | undefined {
  const cleaned = normalizeNumbers(raw.trim())
    .replace(/[₹,]/g, '')
    .replace(/\b(rs\.?|inr|rupaye|rupees?|रुपये|रुपए|amount|none|nil|blank)\b/gi, '')
    .trim();
  if (!cleaned) return undefined;
  const m = cleaned.match(/(\d+(?:\.\d{1,2})?)/);
  if (!m) return undefined;
  const val = Number(m[1]);
  return Number.isFinite(val) && val >= 0 ? val : undefined;
}

export function findBestCustomer(
  text: string,
  customers: Customer[]
): { customer?: Customer; confidence: number } {
  const lower = text.toLowerCase().trim();
  if (!lower) return { confidence: 0 };
  let best: Customer | undefined;
  let bestScore = 0;

  for (const c of customers) {
    if (c.status !== 'active') continue;
    const cname = c.name.toLowerCase();
    if (lower === cname || lower.includes(cname)) {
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

/**
 * Formats a PatternLineDraft into the exact single-line workshop copy notation:
 * "5/16\" LPG hose x 1500mm long x 5/16\" BSP F/F - 1pcs - Mondal Da - ₹850"
 */
export function formatPatternLineDisplay(line: PatternLineDraft): string {
  const item = line.itemName.trim() || 'Item';
  const qty = `${line.quantity}${line.unit}`;
  const party = line.partyName.trim() || 'Party';
  const amt = line.amount !== undefined ? `₹${line.amount}` : 'Amount';
  return `${item} - ${qty} - ${party} - ${amt}`;
}

/**
 * Parses continuous voice speech OR literal typed copy lines using the exact command protocol:
 *  - "Star"  (or "x" / "cross" / "स्टार")        => divides item parts with " x "
 *  - "Space" (or " - " / "dash" / "स्पेस")       => moves column: Item -> Qty&Unit -> Party -> Amount
 *  - "Enter" (or newline / "next line" / "एंटर") => starts next item line
 *
 * Example spoken:
 *  "5/16 inch LPG hose star 1500mm long star 5/16 inch BSP F/F space 1 pcs space Mondal Da space 850 enter 3/4 inch hex nipple space 2 pcs space Mondal Da space 300"
 */
export function parseStructuredPatternLines(
  rawInput: string,
  customers: Customer[]
): PatternLineDraft[] {
  const text = rawInput.trim();
  if (!text) return [];

  // Split lines by spoken "enter" / "next line" / "new line" / actual newlines
  const rawLines = text
    .split(/(?:\r?\n|\b(?:enter|next line|new line)\b|एंटर|नई लाइन)/gi)
    .map((l) => l.trim())
    .filter(Boolean);

  const makeId = () => Math.random().toString(36).slice(2, 10);

  return rawLines.map((lineText) => {
    // Split columns by spoken "space" / "स्पेस" / "dash" OR literal " - "
    const cols = lineText
      .split(/(?:\s*-\s+|\s+-\s*|\b(?:space|dash)\b|स्पेस)/gi)
      .map((c) => c.trim());

    const rawItem = cols[0] ?? '';
    const rawQty = cols[1] ?? '1pcs';
    const rawParty = cols[2] ?? '';
    const rawAmt = cols[3] ?? '';

    // Convert spoken "star" / "cross" / "स्टार" / " x " inside the item column to crisp " x "
    const parts = rawItem
      .split(/(?:\b(?:star|cross|multiply)\b|स्टार|तारा|\s+[xX×]\s+)/gi)
      .map((p) => normalizeHydraulicShorthand(p))
      .filter(Boolean);
    const formattedItem = parts.join(' x ');

    const { quantity, unit } = parseQtyAndUnit(rawQty);
    const amount = parseAmountValue(rawAmt);
    const rate = amount !== undefined && quantity > 0 ? Math.round((amount / quantity) * 100) / 100 : undefined;
    const match = findBestCustomer(rawParty, customers);

    return {
      id: makeId(),
      itemName: formattedItem,
      qtyUnitRaw: `${quantity}${unit}`,
      quantity,
      unit,
      partyName: match.customer?.name ?? rawParty.trim(),
      customerId: match.customer?.id,
      amountRaw: amount !== undefined ? String(amount) : '',
      amount,
      rate,
    };
  });
}

/**
 * Legacy helper kept for simple single-phrase fallback parsing.
 */
export function parseNaturalWorkSpeech(
  rawTranscript: string,
  customers: Customer[]
): ParsedWorkResult {
  const lines = parseStructuredPatternLines(rawTranscript, customers);
  const first = lines[0];
  return {
    transcript: rawTranscript,
    customerId: first?.customerId,
    customerName: first?.partyName ?? '',
    customerConfidence: first?.customerId ? 1 : 0,
    items: lines.map((l) => ({
      itemName: l.itemName,
      quantity: l.quantity,
      unit: l.unit,
      rate: l.rate,
      amount: l.amount,
    })),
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
