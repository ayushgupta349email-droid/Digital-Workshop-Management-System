import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  CornerDownLeft,
  Mic,
  MicOff,
  Plus,
  Sparkles,
  Trash2,
  Wallet,
} from 'lucide-react';
import { db } from '../db/database';
import { createCustomer, createWorkEntries, recordPayment } from '../db/operations';
import { useApp } from '../context/AppContext';
import {
  findBestCustomer,
  formatPatternLineDisplay,
  parseAmountValue,
  parseNaturalPaymentSpeech,
  parseQtyAndUnit,
  parseStructuredPatternLines,
  type PatternLineDraft,
} from '../lib/voiceParser';
import { formatCurrency, formatDate, todayISO } from '../lib/utils';
import { Badge, Card, PageHeader, WorkStatusBadge } from '../components/ui/Primitives';
import type { Customer, PaymentMode, WorkEntry } from '../types';

type SpeechRecInstance = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

const LANGUAGES = [
  { code: 'en-IN', label: 'English / Hinglish' },
  { code: 'hi-IN', label: 'Hindi (हिन्दी)' },
  { code: 'gu-IN', label: 'Gujarati (ગુજરાતી)' },
  { code: 'mr-IN', label: 'Marathi (मराठी)' },
];

const emptyLine = (): PatternLineDraft => ({
  id: Math.random().toString(36).slice(2, 10),
  itemName: '',
  qtyUnitRaw: '1pcs',
  quantity: 1,
  unit: 'pcs',
  partyName: '',
  amountRaw: '',
});

export function VoiceWorkRegisterPage() {
  const { currentUser, isAdmin, dataVersion, refreshData, toast } = useApp();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [recentEntries, setRecentEntries] = useState<WorkEntry[]>([]);

  const [mode, setMode] = useState<'pattern' | 'payment'>('pattern');
  const [lang, setLang] = useState('en-IN');
  const [listening, setListening] = useState(false);
  const [rawInput, setRawInput] = useState('');
  const [workDate, setWorkDate] = useState(todayISO());
  const [lines, setLines] = useState<PatternLineDraft[]>([emptyLine()]);
  const [saving, setSaving] = useState(false);

  const [speechSupported] = useState(
    typeof window !== 'undefined' &&
      Boolean(
        (window as unknown as Record<string, unknown>).SpeechRecognition ||
          (window as unknown as Record<string, unknown>).webkitSpeechRecognition
      )
  );
  const recognitionRef = useRef<SpeechRecInstance | null>(null);

  // Voice Payment state (Admin only)
  const [payCustomerId, setPayCustomerId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<PaymentMode>('cash');
  const [payNotes, setPayNotes] = useState('');

  useEffect(() => {
    (async () => {
      const [c, w] = await Promise.all([
        db.customers.where('status').equals('active').toArray(),
        db.workEntries.toArray(),
      ]);
      setCustomers(c.sort((a, b) => a.name.localeCompare(b.name)));
      const mine = isAdmin ? w : w.filter((x) => x.workerId === currentUser.id);
      setRecentEntries(mine.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 12));
    })();
  }, [dataVersion, isAdmin, currentUser.id]);

  const stopListening = () => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setListening(false);
  };

  const parseRawIntoLines = (text: string) => {
    if (!text.trim()) return;
    if (mode === 'payment') {
      const res = parseNaturalPaymentSpeech(text, customers);
      if (res.customerId) setPayCustomerId(res.customerId);
      if (res.amount) setPayAmount(String(res.amount));
      setPayMode(res.paymentMode);
      setPayNotes(res.notes || text);
      toast('Parsed payment speech — verify & confirm!', 'info');
      return;
    }

    const parsed = parseStructuredPatternLines(text, customers);
    if (parsed.length) {
      setLines(parsed);
      toast(`Parsed ${parsed.length} single-line item(s)! Review below.`, 'success');
    } else {
      toast('Nothing to parse — speak or type using Star / Space / Enter.', 'info');
    }
  };

  const startListening = () => {
    if (!speechSupported) {
      toast('Voice requires Chrome/Edge on Android or Desktop. You can type/paste below!', 'error');
      return;
    }
    const win = window as unknown as Record<string, new () => SpeechRecInstance>;
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    const rec = new SR();
    rec.lang = lang;
    rec.continuous = mode === 'pattern';
    rec.interimResults = true;

    let finalStr = '';
    rec.onresult = (ev) => {
      let interim = '';
      for (let i = 0; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (res.isFinal) finalStr += res[0].transcript + ' ';
        else interim += res[0].transcript;
      }
      const combined = (finalStr + interim).trim();
      setRawInput(combined);
      if (mode === 'pattern' && combined) {
        const liveParsed = parseStructuredPatternLines(combined, customers);
        if (liveParsed.length) setLines(liveParsed);
      }
    };
    rec.onerror = (ev) => {
      if (ev.error !== 'no-speech') toast(`Voice error: ${ev.error}`, 'error');
      setListening(false);
    };
    rec.onend = () => {
      setListening(false);
      const finalText = finalStr.trim();
      if (finalText) {
        setRawInput(finalText);
        parseRawIntoLines(finalText);
      }
    };
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const appendToken = (token: string) => {
    const next = `${rawInput}${rawInput.endsWith(' ') || !rawInput ? '' : ' '}${token}`;
    setRawInput(next);
    const parsed = parseStructuredPatternLines(next, customers);
    if (parsed.length) setLines(parsed);
  };

  const updateLine = (id: string, patch: Partial<PatternLineDraft>) => {
    setLines((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const next = { ...row, ...patch };
        if ('qtyUnitRaw' in patch) {
          const qu = parseQtyAndUnit(next.qtyUnitRaw);
          next.quantity = qu.quantity;
          next.unit = qu.unit;
        }
        if ('partyName' in patch) {
          const match = findBestCustomer(next.partyName, customers);
          next.customerId = match.customer?.id;
        }
        if ('amountRaw' in patch) {
          next.amount = parseAmountValue(next.amountRaw);
        }
        next.rate =
          next.amount !== undefined && next.quantity > 0
            ? Math.round((next.amount / next.quantity) * 100) / 100
            : undefined;
        return next;
      })
    );
  };

  const handleSaveAllLines = async () => {
    const validLines = lines.filter((l) => l.itemName.trim() && l.partyName.trim());
    if (!validLines.length) {
      toast('Enter at least one line with Item Name and Party Name.', 'error');
      return;
    }

    setSaving(true);
    try {
      // Auto-resolve or create any brand-new party names on the fly!
      const partyCache = new Map<string, string>();
      customers.forEach((c) => partyCache.set(c.name.toLowerCase().trim(), c.id));

      const payload = [];
      for (const l of validLines) {
        let cusId = l.customerId ?? partyCache.get(l.partyName.toLowerCase().trim());
        if (!cusId) {
          const created = await createCustomer(
            { name: l.partyName.trim(), customerType: 'company' },
            currentUser
          );
          cusId = created.id;
          partyCache.set(created.name.toLowerCase().trim(), created.id);
        }
        payload.push({
          customerId: cusId,
          itemName: l.itemName.trim(),
          quantity: l.quantity > 0 ? l.quantity : 1,
          unit: l.unit || 'pcs',
          rate: l.rate,
          amount: l.amount,
          workDate,
          recordedVia: rawInput.trim() ? ('voice_natural' as const) : ('manual' as const),
          voiceTranscript: rawInput.trim() || undefined,
        });
      }

      await createWorkEntries(payload, currentUser);
      toast(`Saved ${payload.length} line(s) into Work Register!`, 'success');
      setRawInput('');
      setLines([emptyLine()]);
      refreshData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to save work lines', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveVoicePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payCustomerId || !(Number(payAmount) > 0)) {
      toast('Select customer and enter valid amount', 'error');
      return;
    }
    try {
      const { payment } = await recordPayment(
        {
          customerId: payCustomerId,
          amount: Number(payAmount),
          paymentMode: payMode,
          allocationMode: 'fifo',
          notes: payNotes || 'Recorded via voice',
          recordedVia: 'voice',
        },
        currentUser
      );
      toast(`Receipt ${payment.receiptNumber} recorded (${formatCurrency(payment.amount)})`, 'success');
      setPayAmount('');
      setPayNotes('');
      setRawInput('');
      refreshData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to record payment', 'error');
    }
  };

  const loadSamplePhrase = () => {
    const sample =
      '5/16 inch LPG hose star 1500mm long star 5/16 inch BSP F/F space 1pcs space Mondal Da space 850 enter 1/2 inch R2 star 1200mm long star 1/2 inch BSP F/F space 2pcs space Rahul Traders space 2400 enter 3/4 inch hex nipple space 3pcs space Mondal Da';
    setRawInput(sample);
    parseRawIntoLines(sample);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Voice Work Register"
        subtitle="Single-line copy format: Item (with x) - Qty & Unit - Party - Amount"
        actions={
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={workDate}
              onChange={(e) => setWorkDate(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold"
            />
            <select
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
        }
      />

      {/* Mode Switcher */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            setMode('pattern');
            setRawInput('');
          }}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold border transition-all ${
            mode === 'pattern'
              ? 'bg-slate-900 text-white border-slate-900 dark:bg-amber-500 dark:text-slate-950 dark:border-amber-500'
              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
          }`}
        >
          <Sparkles className="w-4 h-4" /> Single-Line Pattern (Star / Space / Enter)
        </button>
        {isAdmin && (
          <button
            type="button"
            onClick={() => {
              setMode('payment');
              setRawInput('');
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold border transition-all ${
              mode === 'payment'
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-amber-500 dark:text-slate-950 dark:border-amber-500'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
            }`}
          >
            <Wallet className="w-4 h-4" /> Voice Payment
          </button>
        )}
      </div>

      {/* Voice Mic Card */}
      <Card className="p-5 sm:p-6 bg-gradient-to-b from-slate-900 to-slate-800 text-white border-0">
        {mode === 'pattern' && (
          <div className="flex flex-wrap items-center justify-center gap-2 mb-4">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 border border-amber-400/40 px-3 py-1 text-xs font-bold text-amber-300">
              Say <strong>"STAR"</strong> → <code>x</code> (next part)
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/20 border border-sky-400/40 px-3 py-1 text-xs font-bold text-sky-300">
              Say <strong>"SPACE"</strong> → <code>-</code> (next column)
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 px-3 py-1 text-xs font-bold text-emerald-300">
              Say <strong>"ENTER"</strong> → <code>↵</code> (next line)
            </span>
          </div>
        )}

        <div className="text-center">
          <button
            type="button"
            onClick={() => (listening ? stopListening() : startListening())}
            className={`w-20 h-20 rounded-full inline-flex items-center justify-center transition-transform active:scale-95 ${
              listening
                ? 'bg-red-500 hover:bg-red-600 voice-pulse'
                : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
            }`}
            aria-label={listening ? 'Stop recording' : 'Start recording'}
          >
            {listening ? <MicOff className="w-8 h-8 text-white" /> : <Mic className="w-8 h-8" />}
          </button>
          <p className="mt-2.5 text-xs text-slate-300">
            {listening
              ? 'Listening continuously... tap mic when done'
              : mode === 'pattern'
              ? 'Tap mic & speak continuously, OR type/paste lines below'
              : 'Example: "Rahul Traders se aaj 3000 rupaye cash mile"'}
          </p>
        </div>

        <div className="mt-4 max-w-3xl mx-auto space-y-2.5">
          <textarea
            rows={mode === 'pattern' ? 3 : 2}
            value={rawInput}
            onChange={(e) => {
              setRawInput(e.target.value);
              if (mode === 'pattern' && e.target.value.trim()) {
                setLines(parseStructuredPatternLines(e.target.value, customers));
              }
            }}
            placeholder={
              mode === 'pattern'
                ? '5/16" LPG hose x 1500mm long x 5/16" BSP F/F - 1pcs - Mondal Da - 850'
                : 'Rahul Traders se 3000 cash mile'
            }
            className="w-full rounded-xl bg-slate-950/70 border border-slate-700 px-3.5 py-2.5 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            {mode === 'pattern' ? (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => appendToken('star ')}
                  className="rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 px-2.5 py-1 text-xs font-bold text-amber-200"
                >
                  + STAR (x)
                </button>
                <button
                  type="button"
                  onClick={() => appendToken('space ')}
                  className="rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 px-2.5 py-1 text-xs font-bold text-sky-200"
                >
                  + SPACE (-)
                </button>
                <button
                  type="button"
                  onClick={() => appendToken('enter ')}
                  className="rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 px-2.5 py-1 text-xs font-bold text-emerald-200 inline-flex items-center gap-1"
                >
                  <CornerDownLeft className="w-3 h-3" /> ENTER (new line)
                </button>
                <button
                  type="button"
                  onClick={loadSamplePhrase}
                  className="rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1 text-xs font-semibold text-slate-200"
                >
                  Try Sample
                </button>
              </div>
            ) : (
              <div />
            )}

            <button
              type="button"
              onClick={() => parseRawIntoLines(rawInput)}
              className="rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 px-4 py-1.5 text-xs font-extrabold"
            >
              Parse Now
            </button>
          </div>
        </div>
      </Card>

      {mode === 'payment' && isAdmin ? (
        <Card className="p-5 max-w-2xl">
          <h2 className="font-bold text-slate-900 dark:text-white mb-4">Confirm & Save Voice Payment</h2>
          <form onSubmit={handleSaveVoicePayment} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Customer *</label>
                <select
                  required
                  value={payCustomerId}
                  onChange={(e) => setPayCustomerId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white"
                >
                  <option value="">Select customer...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Amount Received (₹) *</label>
                <input
                  type="number"
                  required
                  min="1"
                  step="0.01"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Mode</label>
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value as PaymentMode)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white"
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cheque">Cheque</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Notes</label>
                <input
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm px-5 py-2.5 inline-flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" /> Confirm & Generate Receipt
            </button>
          </form>
        </Card>
      ) : (
        /* Editable Structured Lines */
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-slate-900 dark:text-white text-base">
                Copy Lines Preview & Edit ({lines.length})
              </h2>
              <p className="text-xs text-slate-500">
                Format: <code>Item (1–4 parts with x) - Qty & Unit - Party - Amount</code> (blank amount can be priced later by Admin)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLines((p) => [...p, emptyLine()])}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold hover:bg-slate-50"
            >
              <Plus className="w-3.5 h-3.5" /> Add Line
            </button>
          </div>

          <div className="space-y-3">
            {lines.map((line, idx) => (
              <div
                key={line.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-2.5"
              >
                {/* Exact Copy Preview Line */}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-semibold text-amber-700 dark:text-amber-400 break-all">
                    #{idx + 1} &nbsp;{formatPatternLineDisplay(line)}
                  </span>
                  {lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLines((p) => p.filter((x) => x.id !== line.id))}
                      className="text-slate-400 hover:text-rose-600 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* 4 Structured Columns */}
                <div className="grid grid-cols-12 gap-2">
                  <div className="col-span-12 lg:col-span-5">
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Item (use x between parts)
                    </label>
                    <input
                      value={line.itemName}
                      onChange={(e) => updateLine(line.id, { itemName: e.target.value })}
                      placeholder='5/16" LPG hose x 1500mm long x 5/16" BSP F/F'
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-mono"
                    />
                  </div>
                  <div className="col-span-5 sm:col-span-3 lg:col-span-2">
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Qty & Unit</label>
                    <input
                      value={line.qtyUnitRaw}
                      onChange={(e) => updateLine(line.id, { qtyUnitRaw: e.target.value })}
                      placeholder="1pcs"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm"
                    />
                  </div>
                  <div className="col-span-7 sm:col-span-5 lg:col-span-3">
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Party {line.partyName && !line.customerId && <span className="text-amber-600">(New!)</span>}
                    </label>
                    <input
                      list="party-datalist"
                      value={line.partyName}
                      onChange={(e) => updateLine(line.id, { partyName: e.target.value })}
                      placeholder="Mondal Da"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm"
                    />
                  </div>
                  <div className="col-span-12 sm:col-span-4 lg:col-span-2">
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Amount (₹)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={line.amountRaw}
                      onChange={(e) => updateLine(line.id, { amountRaw: e.target.value })}
                      placeholder="Optional"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm tabular-nums"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <datalist id="party-datalist">
            {customers.map((c) => (
              <option key={c.id} value={c.name} />
            ))}
          </datalist>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <p className="text-xs text-slate-500">
              Recorded by <strong>{currentUser.fullName}</strong> • New party names are created automatically
            </p>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveAllLines()}
              className="rounded-xl bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 dark:hover:bg-amber-400 text-white dark:text-slate-950 font-bold text-sm px-6 py-2.5 inline-flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" /> Save {lines.length} Line(s)
            </button>
          </div>
        </Card>
      )}

      {/* Recent Entries */}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-bold text-slate-900 dark:text-white text-sm">Recent Recorded Copy Lines</h2>
          <Badge variant="slate">{recentEntries.length} latest</Badge>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {recentEntries.map((w) => (
            <div key={w.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-mono font-semibold text-slate-900 dark:text-white break-words">
                  {w.itemName} - {w.quantity}
                  {w.unit} - {w.customerName}
                  {w.amount !== undefined ? ` - ${formatCurrency(w.amount)}` : ''}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {w.workCode} • {formatDate(w.workDate)} • {w.workerName.split(' ')[0]}
                </p>
              </div>
              <WorkStatusBadge status={w.billingStatus} />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
