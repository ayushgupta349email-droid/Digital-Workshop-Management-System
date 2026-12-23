import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Mic,
  MicOff,
  Plus,
  Sparkles,
  Trash2,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { db } from '../db/database';
import { createCustomer, createWorkEntries, recordPayment, saveItem } from '../db/operations';
import { useApp } from '../context/AppContext';
import {
  parseNaturalPaymentSpeech,
  parseNaturalWorkSpeech,
  type ParsedWorkItemDraft,
} from '../lib/voiceParser';
import { formatCurrency, formatDate, todayISO } from '../lib/utils';
import { Badge, Card, Modal, PageHeader, WorkStatusBadge } from '../components/ui/Primitives';
import type { Customer, PaymentMode, WorkEntry, WorkshopItem } from '../types';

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

export function VoiceWorkRegisterPage() {
  const { currentUser, canAccessFinance, dataVersion, refreshData, toast } = useApp();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [items, setItems] = useState<WorkshopItem[]>([]);
  const [recentEntries, setRecentEntries] = useState<WorkEntry[]>([]);

  const [mode, setMode] = useState<'natural' | 'guided' | 'manual' | 'payment'>('natural');
  const [lang, setLang] = useState('en-IN');
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [speechSupported] = useState(
    typeof window !== 'undefined' &&
      Boolean((window as unknown as Record<string, unknown>).SpeechRecognition || (window as unknown as Record<string, unknown>).webkitSpeechRecognition)
  );
  const recognitionRef = useRef<SpeechRecInstance | null>(null);

  // Shared draft state for saving work entries
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [workDate, setWorkDate] = useState(todayISO());
  const [draftItems, setDraftItems] = useState<ParsedWorkItemDraft[]>([
    { itemName: '', quantity: 1, unit: 'pcs' },
  ]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Guided Q&A step state
  const [guidedStep, setGuidedStep] = useState(0);

  // Quick-add customer modal
  const [quickCusOpen, setQuickCusOpen] = useState(false);
  const [newCusName, setNewCusName] = useState('');
  const [newCusPhone, setNewCusPhone] = useState('');

  // Voice Payment state
  const [payCustomerId, setPayCustomerId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<PaymentMode>('cash');
  const [payNotes, setPayNotes] = useState('');

  useEffect(() => {
    (async () => {
      const [c, allItems, w] = await Promise.all([
        db.customers.where('status').equals('active').toArray(),
        db.items.toArray(),
        db.workEntries.toArray(),
      ]);
      setCustomers(c.sort((a, b) => a.name.localeCompare(b.name)));
      const activeItems = allItems.filter((x) => x.isActive);
      setItems(activeItems.sort((a, b) => a.name.localeCompare(b.name)));
      const mine = canAccessFinance ? w : w.filter((x) => x.workerId === currentUser.id);
      setRecentEntries(mine.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 10));
    })();
  }, [dataVersion, canAccessFinance, currentUser.id]);

  const stopListening = () => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setListening(false);
  };

  const applyParsedTranscript = (text: string) => {
    if (!text.trim()) return;
    if (mode === 'payment') {
      const res = parseNaturalPaymentSpeech(text, customers);
      if (res.customerId) setPayCustomerId(res.customerId);
      if (res.amount) setPayAmount(String(res.amount));
      setPayMode(res.paymentMode);
      setPayNotes(res.notes || text);
      toast('Parsed payment speech — please verify & confirm!', 'info');
      return;
    }

    const res = parseNaturalWorkSpeech(text, customers, items);
    if (res.customerId) {
      setSelectedCustomerId(res.customerId);
    } else if (res.customerName) {
      setNewCusName(res.customerName);
      toast(`New customer "${res.customerName}" detected — select or quick-add.`, 'info');
    }
    if (res.items.length) {
      setDraftItems(res.items);
      toast(`Parsed ${res.items.length} item(s). Review before saving!`, 'success');
    } else {
      toast('Could not detect items automatically. Edit manually below.', 'info');
    }
  };

  const startListening = (onResultOverride?: (text: string) => void) => {
    if (!speechSupported) {
      toast('Voice recognition requires Chrome/Edge on Android or Desktop. Use manual input below.', 'error');
      return;
    }
    const win = window as unknown as Record<string, new () => SpeechRecInstance>;
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    const rec = new SR();
    rec.lang = lang;
    rec.continuous = false;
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
      setTranscript(combined);
    };
    rec.onerror = (ev) => {
      toast(`Voice error: ${ev.error}`, 'error');
      setListening(false);
    };
    rec.onend = () => {
      setListening(false);
      const resultText = finalStr.trim() || transcript.trim();
      if (resultText) {
        if (onResultOverride) onResultOverride(resultText);
        else applyParsedTranscript(resultText);
      }
    };
    recognitionRef.current = rec;
    setTranscript('');
    setListening(true);
    rec.start();
  };

  const handleSaveWork = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedCustomerId) {
      toast('Please select a customer first', 'error');
      return;
    }
    const valid = draftItems.filter((i) => i.itemName.trim() && Number(i.quantity) > 0);
    if (!valid.length) {
      toast('Add at least one item with quantity', 'error');
      return;
    }
    setSaving(true);
    try {
      // Auto-add completely new item names to directory? Keep clean — only create if user wants, or store name.
      await createWorkEntries(
        valid.map((item) => ({
          customerId: selectedCustomerId,
          itemId: item.itemId,
          itemName: item.itemName.trim(),
          quantity: Number(item.quantity),
          unit: item.unit || 'pcs',
          rate: item.rate !== undefined && !Number.isNaN(item.rate) ? Number(item.rate) : undefined,
          amount: item.amount !== undefined && !Number.isNaN(item.amount) ? Number(item.amount) : undefined,
          description: item.description || notes || undefined,
          workDate,
          recordedVia: mode === 'natural' ? 'voice_natural' : mode === 'guided' ? 'voice_guided' : 'manual',
          voiceTranscript: transcript || undefined,
        })),
        currentUser
      );
      toast(`Saved ${valid.length} work entry(s)!`, 'success');
      setTranscript('');
      setNotes('');
      setDraftItems([{ itemName: '', quantity: 1, unit: 'pcs' }]);
      setGuidedStep(0);
      refreshData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to save work entry', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickAddCustomer = async () => {
    if (!newCusName.trim()) return;
    const cus = await createCustomer(
      { name: newCusName.trim(), phone: newCusPhone.trim(), customerType: 'company' },
      currentUser
    );
    setSelectedCustomerId(cus.id);
    setPayCustomerId(cus.id);
    setNewCusName('');
    setNewCusPhone('');
    setQuickCusOpen(false);
    refreshData();
    toast(`Customer "${cus.name}" created!`, 'success');
  };

  const handleSaveNewItemQuick = async (idx: number) => {
    const draft = draftItems[idx];
    if (!draft.itemName.trim()) return;
    const created = await saveItem(
      {
        name: draft.itemName.trim(),
        category: 'Hydraulic',
        defaultUnit: draft.unit || 'pcs',
        defaultRate: draft.rate,
      },
      currentUser
    );
    setDraftItems((prev) => prev.map((it, i) => (i === idx ? { ...it, itemId: created.id } : it)));
    refreshData();
    toast(`Added "${created.name}" to Item Directory`, 'success');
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
      setTranscript('');
      refreshData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to record payment', 'error');
    }
  };

  const updateDraft = (idx: number, patch: Partial<ParsedWorkItemDraft>) => {
    setDraftItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        if ('rate' in patch || 'quantity' in patch) {
          if (next.rate !== undefined && !Number.isNaN(next.rate) && next.quantity > 0) {
            next.amount = Math.round(next.rate * next.quantity * 100) / 100;
          }
        }
        return next;
      })
    );
  };

  const GUIDED_STEPS = [
    { title: '1. Customer Name', hint: 'Speak or pick the customer/company name' },
    { title: '2. Item / Service', hint: 'Speak or select hydraulic pipe, fitting, repair, etc.' },
    { title: '3. Quantity & Unit', hint: 'How many pieces/jobs?' },
    { title: '4. Rate (Optional)', hint: 'Leave blank if rate will be added later from office' },
    { title: '5. Confirm & Save', hint: 'Review the details and save' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Voice Work Register"
        subtitle="Record workshop jobs once — works offline, supports multiple items, and links directly to billing."
        actions={
          <select
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        }
      />

      {/* Mode Switcher */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'natural', label: 'Natural Voice', icon: Mic },
          { key: 'guided', label: 'Guided Q&A', icon: Sparkles },
          { key: 'manual', label: 'Manual Entry', icon: Plus },
          ...(canAccessFinance ? [{ key: 'payment', label: 'Voice Payment', icon: Wallet }] : []),
        ].map((m) => {
          const Icon = m.icon;
          const active = mode === m.key;
          return (
            <button
              key={m.key}
              onClick={() => {
                setMode(m.key as typeof mode);
                setTranscript('');
              }}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all border ${
                active
                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              {m.label}
            </button>
          );
        })}
      </div>

      {/* NATURAL VOICE MIC HERO */}
      {(mode === 'natural' || mode === 'payment') && (
        <Card className="p-6 text-center bg-gradient-to-b from-slate-900 to-slate-800 text-white border-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-amber-400">
            {mode === 'payment' ? 'Voice Payment Recording' : 'Tap Mic & Speak Naturally'}
          </p>
          <p className="text-sm text-slate-300 mt-1 max-w-lg mx-auto">
            {mode === 'payment'
              ? 'Example: "Rahul Traders se aaj 3000 rupaye cash mile"'
              : 'Example: "Rahul Traders ke liye 2 hydraulic pipe aur 3 hydraulic fitting 1500 rupaye"'}
          </p>

          <button
            type="button"
            onClick={() => (listening ? stopListening() : startListening())}
            className={`mt-5 w-20 h-20 rounded-full inline-flex items-center justify-center transition-transform active:scale-95 ${
              listening
                ? 'bg-red-500 hover:bg-red-600 voice-pulse'
                : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
            }`}
            aria-label={listening ? 'Stop recording' : 'Start recording'}
          >
            {listening ? <MicOff className="w-8 h-8 text-white" /> : <Mic className="w-8 h-8" />}
          </button>

          <p className="mt-3 text-xs text-slate-300">
            {listening
              ? 'Listening... tap to stop'
              : speechSupported
              ? 'Ready to listen'
              : 'Speech API unavailable in this browser — type or paste phrase below'}
          </p>

          {/* Editable transcript box + Demo parse button */}
          <div className="mt-4 max-w-xl mx-auto flex gap-2">
            <input
              type="text"
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder={
                mode === 'payment'
                  ? 'Or type: Rahul Traders se 3000 cash mile'
                  : 'Or type: Rahul Traders ke liye 2 hydraulic pipe aur 3 fitting'
              }
              className="flex-1 rounded-xl bg-slate-950/70 border border-slate-700 px-3.5 py-2 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
            <button
              type="button"
              onClick={() => applyParsedTranscript(transcript)}
              className="rounded-xl bg-white/10 hover:bg-white/20 px-4 py-2 text-xs font-bold text-white border border-white/15 shrink-0"
            >
              Parse
            </button>
          </div>
          {!speechSupported && (
            <button
              type="button"
              onClick={() => {
                const sample =
                  mode === 'payment'
                    ? 'Rahul Traders se aaj 3000 rupaye cash mile'
                    : 'Rahul Traders ke liye 2 hydraulic pipe aur 3 hydraulic fitting 1500 rupaye';
                setTranscript(sample);
                applyParsedTranscript(sample);
              }}
              className="mt-2 text-xs text-amber-300 underline"
            >
              Try sample phrase
            </button>
          )}
        </Card>
      )}

      {/* VOICE PAYMENT FORM */}
      {mode === 'payment' && canAccessFinance ? (
        <Card className="p-5 max-w-2xl">
          <h2 className="font-bold text-slate-900 mb-4">Confirm & Save Voice Payment</h2>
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
                  placeholder="3000"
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
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                  placeholder="Allocated to oldest bill automatically (FIFO)"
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
        /* GUIDED Q&A OR NATURAL/MANUAL WORK FORM */
        <Card className="p-5">
          {mode === 'guided' && (
            <div className="mb-5 rounded-xl bg-sky-50 border border-sky-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase text-sky-700">
                  Guided Step {guidedStep + 1} of {GUIDED_STEPS.length}
                </p>
                <h3 className="text-base font-bold text-slate-900">{GUIDED_STEPS[guidedStep].title}</h3>
                <p className="text-xs text-slate-600">{GUIDED_STEPS[guidedStep].hint}</p>
              </div>
              <div className="flex gap-2">
                {guidedStep > 0 && (
                  <button
                    type="button"
                    onClick={() => setGuidedStep((s) => s - 1)}
                    className="rounded-lg bg-white border border-slate-300 px-3 py-1.5 text-xs font-semibold"
                  >
                    Back
                  </button>
                )}
                {guidedStep < GUIDED_STEPS.length - 1 && (
                  <button
                    type="button"
                    onClick={() => setGuidedStep((s) => s + 1)}
                    className="rounded-lg bg-sky-600 text-white px-3.5 py-1.5 text-xs font-semibold"
                  >
                    Next Step
                  </button>
                )}
              </div>
            </div>
          )}

          <form onSubmit={handleSaveWork} className="space-y-5">
            {/* Customer & Date */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">Customer / Business *</label>
                <div className="flex gap-2">
                  <select
                    required
                    value={selectedCustomerId}
                    onChange={(e) => setSelectedCustomerId(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
                  >
                    <option value="">Select customer...</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.customerCode})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setQuickCusOpen(true)}
                    className="rounded-xl border border-slate-300 hover:bg-slate-50 px-3 py-2 text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                    title="Quick-create customer"
                  >
                    <UserPlus className="w-4 h-4" /> New
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Work Date</label>
                <input
                  type="date"
                  value={workDate}
                  onChange={(e) => setWorkDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>
            </div>

            {/* Multiple Items List */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">
                  Work Items ({draftItems.length})
                </label>
                <button
                  type="button"
                  onClick={() => setDraftItems((p) => [...p, { itemName: '', quantity: 1, unit: 'pcs' }])}
                  className="text-xs font-semibold text-amber-600 hover:text-amber-700 inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Another Item
                </button>
              </div>

              <div className="space-y-3">
                {draftItems.map((row, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 grid grid-cols-12 gap-2.5 items-end"
                  >
                    <div className="col-span-12 sm:col-span-4">
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Item / Service *</label>
                      <input
                        list="workshop-items-list"
                        value={row.itemName}
                        onChange={(e) => {
                          const val = e.target.value;
                          const matched = items.find((it) => it.name.toLowerCase() === val.toLowerCase());
                          updateDraft(idx, {
                            itemName: val,
                            itemId: matched?.id,
                            unit: matched?.defaultUnit ?? row.unit,
                            rate: row.rate ?? matched?.defaultRate,
                          });
                        }}
                        placeholder="e.g. Hydraulic Pipe"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      />
                      {!row.itemId && row.itemName.trim().length >= 3 && (
                        <button
                          type="button"
                          onClick={() => void handleSaveNewItemQuick(idx)}
                          className="text-[10px] font-semibold text-sky-600 hover:underline mt-0.5"
                        >
                          + Save "{row.itemName}" to directory
                        </button>
                      )}
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Qty *</label>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={row.quantity}
                        onChange={(e) => updateDraft(idx, { quantity: Number(e.target.value) })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Unit</label>
                      <select
                        value={row.unit}
                        onChange={(e) => updateDraft(idx, { unit: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm"
                      >
                        <option value="pcs">pcs</option>
                        <option value="job">job</option>
                        <option value="set">set</option>
                        <option value="mtr">mtr</option>
                        <option value="ft">ft</option>
                        <option value="kg">kg</option>
                        <option value="ltr">ltr</option>
                      </select>
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Rate (Optional)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={row.rate ?? ''}
                        onChange={(e) =>
                          updateDraft(idx, { rate: e.target.value === '' ? undefined : Number(e.target.value) })
                        }
                        placeholder="Later"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
                      />
                    </div>
                    <div className="col-span-10 sm:col-span-1 text-right">
                      <p className="text-[11px] text-slate-400">Amt</p>
                      <p className="text-xs font-bold text-slate-800 tabular-nums py-2">
                        {row.amount !== undefined ? formatCurrency(row.amount) : '—'}
                      </p>
                    </div>
                    <div className="col-span-2 sm:col-span-1 flex justify-end">
                      {draftItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setDraftItems((p) => p.filter((_, i) => i !== idx))}
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <datalist id="workshop-items-list">
                {items.map((it) => (
                  <option key={it.id} value={it.name} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Notes / Special Instructions (Optional)</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Machine number, urgent delivery note, pipe size..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <p className="text-xs text-slate-500">
                Recorded by <strong>{currentUser.fullName}</strong> • Saved as <strong>Unbilled</strong>
              </p>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-semibold text-sm px-6 py-2.5 inline-flex items-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" /> Save {draftItems.length} Entry(s)
              </button>
            </div>
          </form>
        </Card>
      )}

      {/* Recent Entries */}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="font-bold text-slate-900 text-sm">Recent Recorded Entries</h2>
          <Badge variant="slate">{recentEntries.length} latest</Badge>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5 text-left">Code</th>
                <th className="px-4 py-2.5 text-left">Date</th>
                <th className="px-4 py-2.5 text-left">Customer</th>
                <th className="px-4 py-2.5 text-left">Item</th>
                <th className="px-4 py-2.5 text-right">Qty</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
                <th className="px-4 py-2.5 text-left">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentEntries.map((w) => (
                <tr key={w.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{w.workCode}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-600 whitespace-nowrap">{formatDate(w.workDate)}</td>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{w.customerName}</td>
                  <td className="px-4 py-2.5 text-slate-700">{w.itemName}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                    {w.quantity} {w.unit}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums font-medium">
                    {w.amount !== undefined ? formatCurrency(w.amount) : <span className="text-slate-400">Pending</span>}
                  </td>
                  <td className="px-4 py-2.5">
                    <WorkStatusBadge status={w.billingStatus} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Quick Create Customer Modal */}
      <Modal open={quickCusOpen} onClose={() => setQuickCusOpen(false)} title="Quick Add Customer" size="md">
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Business / Person Name *</label>
            <input
              type="text"
              value={newCusName}
              onChange={(e) => setNewCusName(e.target.value)}
              placeholder="e.g. Mahesh Hydraulics"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Phone (Optional)</label>
            <input
              type="tel"
              value={newCusPhone}
              onChange={(e) => setNewCusPhone(e.target.value)}
              placeholder="98250 00000"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setQuickCusOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium">
              Cancel
            </button>
            <button
              onClick={() => void handleQuickAddCustomer()}
              className="px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold"
            >
              Create & Select
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
