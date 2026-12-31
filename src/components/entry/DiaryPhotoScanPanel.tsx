import React, { useState } from 'react';
import { Camera, CheckCircle2, KeyRound, Plus, Sparkles, Trash2, Upload } from 'lucide-react';
import { createCustomer, createWorkEntries } from '../../db/operations';
import {
  compressImageForScan,
  getGeminiApiKey,
  scanDiaryImageWithGemini,
  setGeminiApiKey,
  type ScannedDiaryLine,
} from '../../lib/diaryScanner';
import { useApp } from '../../context/AppContext';
import { similarityScore } from '../../lib/utils';
import { Badge } from '../ui/Primitives';
import type { Customer } from '../../types';

function matchCustomerId(name: string, customers: Customer[]): string | undefined {
  const q = name.trim().toLowerCase();
  if (!q) return undefined;
  let best: Customer | undefined;
  let bestScore = 0;
  for (const c of customers) {
    if (c.status !== 'active') continue;
    if (c.name.toLowerCase() === q) return c.id;
    const score = similarityScore(c.name, name);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return bestScore >= 0.6 ? best?.id : undefined;
}

export function DiaryPhotoScanPanel({
  customers,
  workDate,
  onSaved,
}: {
  customers: Customer[];
  workDate: string;
  onSaved: () => void;
}) {
  const { currentUser, toast } = useApp();
  const [apiKey, setApiKey] = useState(() => getGeminiApiKey());
  const [showKeyBox, setShowKeyBox] = useState(() => !getGeminiApiKey());
  const [keyDraft, setKeyDraft] = useState(() => getGeminiApiKey());

  const [previewUrl, setPreviewUrl] = useState('');
  const [base64, setBase64] = useState('');
  const [mimeType, setMimeType] = useState('image/jpeg');
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rows, setRows] = useState<ScannedDiaryLine[]>([]);
  const [defaultParty, setDefaultParty] = useState('');

  const handleSaveKey = () => {
    setGeminiApiKey(keyDraft);
    setApiKey(keyDraft.trim());
    setShowKeyBox(false);
    toast(keyDraft.trim() ? 'Gemini API key saved on this device!' : 'API key cleared', 'success');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageForScan(file);
      setPreviewUrl(compressed.previewUrl);
      setBase64(compressed.base64);
      setMimeType(compressed.mimeType);
      setRows([]);
      toast('Photo ready — tap "Scan Handwriting with AI"', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to load photo', 'error');
    }
  };

  const handleScan = async () => {
    if (!apiKey) {
      setShowKeyBox(true);
      toast('Add your Gemini API key first to scan photos.', 'error');
      return;
    }
    if (!base64) {
      toast('Take or upload a diary photo first.', 'error');
      return;
    }
    setScanning(true);
    try {
      const extracted = await scanDiaryImageWithGemini(base64, mimeType, apiKey);
      if (!extracted.length) {
        toast('No readable lines detected. Try a clearer photo with good lighting.', 'info');
      } else {
        setRows(extracted);
        toast(`Found ${extracted.length} line(s)! Review carefully before saving.`, 'success');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Scan failed', 'error');
    } finally {
      setScanning(false);
    }
  };

  const updateRow = (id: string, patch: Partial<ScannedDiaryLine>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleSaveAll = async () => {
    const valid = rows.filter((r) => r.itemName.trim() && (r.partyName.trim() || defaultParty.trim()));
    if (!valid.length) {
      toast('Each line needs an Item Name and a Party Name (or select a fallback Party above).', 'error');
      return;
    }

    setSaving(true);
    try {
      const cache = new Map<string, string>();
      customers.forEach((c) => cache.set(c.name.toLowerCase().trim(), c.id));

      const entries = [];
      for (const r of valid) {
        const partyText = (r.partyName.trim() || defaultParty.trim());
        const matched = matchCustomerId(partyText, customers) ?? cache.get(partyText.toLowerCase());
        let customerId = matched;
        if (!customerId) {
          const created = await createCustomer({ name: partyText, customerType: 'company' }, currentUser);
          customerId = created.id;
          cache.set(created.name.toLowerCase().trim(), created.id);
        }
        const qty = r.quantity > 0 ? r.quantity : 1;
        const rate = r.amount !== undefined ? Math.round((r.amount / qty) * 100) / 100 : undefined;
        entries.push({
          customerId,
          itemName: r.itemName.trim(),
          quantity: qty,
          unit: r.unit || 'pcs',
          rate,
          amount: r.amount,
          description: r.notes,
          workDate,
          recordedVia: 'manual' as const,
        });
      }

      await createWorkEntries(entries, currentUser);
      toast(`Saved ${entries.length} scanned entry(s) into Work Register!`, 'success');
      setRows([]);
      setPreviewUrl('');
      setBase64('');
      onSaved();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to save scanned entries', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Gemini Key Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <span className="text-sm font-bold text-slate-900 dark:text-white">
              AI Handwriting Scanner (Gemini Vision)
            </span>
            <Badge variant={apiKey ? 'emerald' : 'amber'}>
              {apiKey ? 'API Key Ready' : 'Needs Free API Key'}
            </Badge>
          </div>
          <button
            type="button"
            onClick={() => setShowKeyBox((v) => !v)}
            className="text-xs font-semibold text-sky-600 hover:underline"
          >
            {showKeyBox ? 'Hide Key Setup' : 'Edit Key'}
          </button>
        </div>

        {showKeyBox && (
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <p className="text-xs text-slate-500">
              Your key is stored <strong>only in this browser</strong> (never uploaded to GitHub or Supabase). Get a free key from{' '}
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="text-sky-600 underline font-semibold"
              >
                Google AI Studio
              </a>
              .
            </p>
            <div className="flex gap-2">
              <input
                type="password"
                value={keyDraft}
                onChange={(e) => setKeyDraft(e.target.value)}
                placeholder="Paste Gemini API key (AIza...)"
                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono"
              />
              <button
                type="button"
                onClick={handleSaveKey}
                className="rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-bold px-4 py-2"
              >
                Save Key
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Camera / Upload Hero */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 p-6 text-center space-y-4">
        <div className="flex flex-wrap justify-center gap-3">
          <label className="cursor-pointer inline-flex items-center gap-2 rounded-xl bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 text-white dark:text-slate-950 font-bold text-sm px-5 py-3 shadow-xs">
            <Camera className="w-4 h-4" /> Take Diary Photo
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
          </label>
          <label className="cursor-pointer inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-sm px-5 py-3">
            <Upload className="w-4 h-4" /> Upload from Gallery
            <input
              type="file"
              accept="image/*"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
          </label>
        </div>
        <p className="text-xs text-slate-500">
          Keep writing in your copy during rush hours — snap 1 clear photo at closing time and review every line below.
        </p>

        {previewUrl && (
          <div className="max-w-lg mx-auto space-y-3 pt-2">
            <img
              src={previewUrl}
              alt="Diary preview"
              className="w-full max-h-80 object-contain rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-950"
            />
            <button
              type="button"
              disabled={scanning}
              onClick={() => void handleScan()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white font-bold text-sm px-6 py-2.5 w-full sm:w-auto"
            >
              <Sparkles className="w-4 h-4" />
              {scanning ? 'Reading Handwriting...' : 'Scan Handwriting with AI'}
            </button>
          </div>
        )}
      </div>

      {/* Editable Review Table */}
      {rows.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                Verify Scanned Lines ({rows.length})
              </h3>
              <p className="text-xs text-slate-500">
                Always double-check fractions (1/2", 5/16", R1/R2) before saving.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                list="scan-party-list"
                value={defaultParty}
                onChange={(e) => setDefaultParty(e.target.value)}
                placeholder="Fallback party (optional)"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() =>
                  setRows((p) => [
                    ...p,
                    { id: Math.random().toString(36).slice(2, 10), itemName: '', quantity: 1, unit: 'pcs', partyName: defaultParty },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-bold"
              >
                <Plus className="w-3.5 h-3.5" /> Row
              </button>
            </div>
          </div>

          <datalist id="scan-party-list">
            {customers.map((c) => (
              <option key={c.id} value={c.name} />
            ))}
          </datalist>

          <div className="space-y-2.5">
            {rows.map((r) => {
              const effParty = r.partyName.trim() || defaultParty.trim();
              const matched = effParty ? matchCustomerId(effParty, customers) : undefined;
              return (
                <div
                  key={r.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 grid grid-cols-12 gap-2 items-end"
                >
                  <div className="col-span-12 lg:col-span-5">
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Item Description</label>
                    <input
                      value={r.itemName}
                      onChange={(e) => updateRow(r.id, { itemName: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-sm font-mono"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2 lg:col-span-1">
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Qty</label>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={r.quantity}
                      onChange={(e) => updateRow(r.id, { quantity: Number(e.target.value) || 1 })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-sm tabular-nums"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2 lg:col-span-1">
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Unit</label>
                    <input
                      value={r.unit}
                      onChange={(e) => updateRow(r.id, { unit: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-sm"
                    />
                  </div>
                  <div className="col-span-12 sm:col-span-4 lg:col-span-3">
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Party {effParty && !matched && <span className="text-amber-600">(New!)</span>}
                    </label>
                    <input
                      list="scan-party-list"
                      value={r.partyName}
                      onChange={(e) => updateRow(r.id, { partyName: e.target.value })}
                      placeholder={defaultParty || 'Customer name'}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div className="col-span-8 sm:col-span-3 lg:col-span-1">
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Amt ₹</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={r.amount ?? ''}
                      onChange={(e) =>
                        updateRow(r.id, { amount: e.target.value === '' ? undefined : Number(e.target.value) })
                      }
                      placeholder="Opt"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-sm tabular-nums"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setRows((p) => p.filter((x) => x.id !== r.id))}
                      className="p-2 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveAll()}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm px-6 py-2.5"
            >
              <CheckCircle2 className="w-4 h-4" /> Save All Verified Entries ({rows.length})
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
