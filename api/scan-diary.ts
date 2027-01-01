// Server-side Gemini Vision proxy so "Scan Diary Photo" works on EVERY device
// without ever exposing GEMINI_API_KEY in the browser or requiring per-phone setup.
//
// Add GEMINI_API_KEY in Vercel -> Project Settings -> Environment Variables.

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

async function callGemini(model: string, apiKey: string, base64: string, mimeType: string): Promise<string> {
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

interface ReqLike {
  method?: string;
  body?: { base64?: string; mimeType?: string } | string;
}
interface ResLike {
  status: (code: number) => { json: (body: unknown) => void };
}

export default async function handler(req: ReqLike, res: ResLike) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();

  // Lightweight status check so all devices show "Ready (All Devices)" automatically
  if (req.method === 'GET') {
    res.status(200).json({ configured: Boolean(apiKey) });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (!apiKey) {
    res.status(503).json({
      error: 'Server GEMINI_API_KEY is not configured in Vercel Environment Variables.',
      code: 'MISSING_SERVER_KEY',
    });
    return;
  }

  try {
    const parsedBody =
      typeof req.body === 'string'
        ? (JSON.parse(req.body) as { base64?: string; mimeType?: string })
        : req.body || {};

    const base64 = String(parsedBody.base64 || '').trim();
    const mimeType = String(parsedBody.mimeType || 'image/jpeg').trim();
    if (!base64) {
      res.status(400).json({ error: 'Missing image data (base64).' });
      return;
    }

    let rawText = '';
    try {
      rawText = await callGemini('gemini-2.5-flash', apiKey, base64, mimeType);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('not found') || msg.toLowerCase().includes('model')) {
        rawText = await callGemini('gemini-2.0-flash', apiKey, base64, mimeType);
      } else {
        throw err;
      }
    }

    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
    const parsed = JSON.parse(cleaned) as Array<Record<string, unknown>>;
    if (!Array.isArray(parsed)) {
      res.status(502).json({ error: 'AI returned an unexpected format. Please retry with a clearer photo.' });
      return;
    }

    const lines = parsed
      .map((row) => {
        const itemName = String(row.itemName ?? row.item ?? '').trim();
        if (!itemName) return null;
        const qtyNum = Number(row.quantity ?? 1);
        const amtRaw = row.amount;
        const amtNum = amtRaw !== null && amtRaw !== undefined && amtRaw !== '' ? Number(amtRaw) : undefined;
        return {
          itemName,
          quantity: Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 1,
          unit: String(row.unit ?? 'pcs').trim() || 'pcs',
          partyName: String(row.partyName ?? row.customer ?? '').trim(),
          amount: amtNum !== undefined && Number.isFinite(amtNum) && amtNum >= 0 ? amtNum : undefined,
          notes: row.notes ? String(row.notes).trim() : undefined,
        };
      })
      .filter(Boolean);

    res.status(200).json({ lines });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Diary photo scan failed.',
    });
  }
}
