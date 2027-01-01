export interface ScannedDiaryLine {
  id: string;
  itemName: string;
  quantity: number;
  unit: string;
  partyName: string;
  amount?: number;
  notes?: string;
}

const API_KEY_STORAGE = 'wms_gemini_api_key_v1';

export function getGeminiApiKey(): string {
  return (localStorage.getItem(API_KEY_STORAGE) || '').trim();
}

export function setGeminiApiKey(key: string): void {
  const clean = key.trim();
  if (!clean) localStorage.removeItem(API_KEY_STORAGE);
  else localStorage.setItem(API_KEY_STORAGE, clean);
}

/**
 * Resizes large phone camera photos down to max 1600px JPEG (~250-450KB)
 * so diary scanning stays fast & reliable even on mobile 4G networks.
 */
export async function compressImageForScan(file: File): Promise<{ base64: string; mimeType: string; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const maxDim = 1600;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas compression unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressedUrl = canvas.toDataURL('image/jpeg', 0.85);
        const base64 = compressedUrl.split(',')[1] || '';
        resolve({ base64, mimeType: 'image/jpeg', previewUrl: compressedUrl });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

const PROMPT = `You are reading a handwritten or printed hydraulic fittings & hose workshop daily sales diary page from Ayush Enterprise (India).

Extract EVERY work/sales line from the image into a strict JSON array. No markdown, no explanation, ONLY the raw JSON array.

Each line in the diary typically follows a pattern like:
- "5/16\\" LPG hose x 1500mm long x 5/16\\" BSP F/F - 1pcs - Mondal Da - 850"
- "1/2\\" R2 x 1200mm long x 1/2\\" BSP F/F - 2 pcs - Rahul Traders"
- "3/4\\" hex nipple - 3 pcs - Sharma Enterprise - 450"

Pay extra careful attention to hydraulic terms & fractions:
- Fractions/sizes: 1/4", 5/16", 3/8", 1/2", 5/8", 3/4", 1", 1-1/4", 1-1/2", 2"
- Hose types: R1, R2, R4, LPG hose, PTFE, braided hose
- End fittings: BSP F/F, BSP M/F, BSP M/M, JIC, NPT, ORFS, banjo, elbow, hex nipple, hand fitting, coupling
- Lengths: e.g. 1200mm long, 1500mm long, 2mtr

Return strictly this JSON format:
[
  {
    "itemName": "exact item description preserving fractions, x separators, and terms",
    "quantity": 1,
    "unit": "pcs",
    "partyName": "customer/company name or empty string if unclear",
    "amount": 850,
    "notes": ""
  }
]
If amount is missing or blank, omit "amount" or set it to null.
If quantity is missing, use 1. Valid units: pcs, job, set, mtr, ft, kg, ltr.`;

async function callGeminiModel(
  model: string,
  apiKey: string,
  base64: string,
  mimeType: string
): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: PROMPT },
            { inline_data: { mime_type: mimeType, data: base64 } },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    let msg = `Gemini API error (${resp.status})`;
    try {
      const parsed = JSON.parse(errText) as { error?: { message?: string } };
      if (parsed.error?.message) msg = parsed.error.message;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  const data = (await resp.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  return data.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
}

export async function checkServerScannerStatus(): Promise<boolean> {
  try {
    const resp = await fetch('/api/scan-diary', { method: 'GET' });
    if (!resp.ok) return false;
    const data = (await resp.json()) as { configured?: boolean };
    return Boolean(data.configured);
  } catch {
    return false;
  }
}

export async function scanDiaryImageWithGemini(
  base64: string,
  mimeType: string,
  localApiKey?: string
): Promise<ScannedDiaryLine[]> {
  // 1. Primary path: server-side Vercel proxy (/api/scan-diary) — works on ALL devices with ZERO per-phone setup!
  try {
    const proxyResp = await fetch('/api/scan-diary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64, mimeType }),
    });
    if (proxyResp.ok) {
      const data = (await proxyResp.json()) as { lines?: Array<Omit<ScannedDiaryLine, 'id'>> };
      return (data.lines ?? []).map((row) => ({
        ...row,
        id: Math.random().toString(36).slice(2, 10),
      })) as ScannedDiaryLine[];
    }
    // If server responded with a real error other than missing key / 404, surface it directly
    if (proxyResp.status !== 404 && proxyResp.status !== 503) {
      const errData = (await proxyResp.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || `Diary scan failed (${proxyResp.status})`);
    }
  } catch (err) {
    // Only fall back to local browser key if proxy is missing/unavailable
    if (!localApiKey?.trim()) {
      throw err instanceof Error
        ? err
        : new Error('Diary scanner server is not configured yet. Add GEMINI_API_KEY in Vercel or local Settings.');
    }
  }

  // 2. Fallback: optional per-device local key configured inside Business Settings
  const key = (localApiKey || '').trim();
  if (!key) {
    throw new Error('Add GEMINI_API_KEY in Vercel Environment Variables (works on all devices) or paste a key in Business Settings.');
  }

  let rawText = '';
  try {
    rawText = await callGeminiModel('gemini-2.5-flash', key, base64, mimeType);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.toLowerCase().includes('not found') || msg.toLowerCase().includes('model')) {
      rawText = await callGeminiModel('gemini-2.0-flash', key, base64, mimeType);
    } else {
      throw err;
    }
  }

  // Strip code fences if any slipped in
  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
  const parsed = JSON.parse(cleaned) as Array<Record<string, unknown>>;
  if (!Array.isArray(parsed)) {
    throw new Error('Could not parse AI response into entry lines.');
  }

  return parsed
    .map((row) => {
      const itemName = String(row.itemName ?? row.item ?? '').trim();
      if (!itemName) return null;
      const qtyNum = Number(row.quantity ?? 1);
      const amtRaw = row.amount;
      const amtNum = amtRaw !== null && amtRaw !== undefined && amtRaw !== '' ? Number(amtRaw) : undefined;
      return {
        id: Math.random().toString(36).slice(2, 10),
        itemName,
        quantity: Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 1,
        unit: String(row.unit ?? 'pcs').trim() || 'pcs',
        partyName: String(row.partyName ?? row.customer ?? '').trim(),
        amount: amtNum !== undefined && Number.isFinite(amtNum) && amtNum >= 0 ? amtNum : undefined,
        notes: row.notes ? String(row.notes).trim() : undefined,
      } as ScannedDiaryLine;
    })
    .filter((x): x is ScannedDiaryLine => x !== null);
}
