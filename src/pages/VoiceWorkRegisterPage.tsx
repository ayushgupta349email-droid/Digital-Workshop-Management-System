import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Mic,
  MicOff,
  Plus,
  Sparkles,
  Trash2,
  UserPlus,
  Wallet,
  Zap,
} from 'lucide-react';
import { db } from '../db/database';
import { createCustomer, createWorkEntries, recordPayment } from '../db/operations';
import { useApp } from '../context/AppContext';
import {
  parseNaturalPaymentSpeech,
  parseNaturalWorkSpeech,
  type ParsedWorkItemDraft,
} from '../lib/voiceParser';
import { formatCurrency, formatDate, todayISO } from '../lib/utils';
import { Badge, Card, Modal, PageHeader, WorkStatusBadge } from '../components/ui/Primitives';
import { TapBuilderPanel } from '../components/entry/TapBuilderPanel';
import { DiaryPhotoScanPanel } from '../components/entry/DiaryPhotoScanPanel';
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

type MainCategory = 'tap' | 'scan' | 'voice_manual';

export function VoiceWorkRegisterPage() {
  const { currentUser, isAdmin, dataVersion, refreshData, toast } = useApp();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [recentEntries, setRecentEntries] = useState<WorkEntry[]>([]);
  const [workDate, setWorkDate] = useState(todayISO());

  // 3 Work Entry Categories
  const [category, setCategory] = useState<MainCategory>('tap');
  // Standalone Voice Payment panel (OUTSIDE the 3 work entry categories!)
  const [voicePayOpen, setVoicePayOpen] = useState(false);

  // Voice / Manual sub-mode
  const [voiceMode, setVoiceMode] = useState<'natural' | 'guided' | 'manual'>('natural');
  const [lang, setLang] = useState('en-IN');
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [speechSupported] = useState(
    typeof window !== 'undefined' &&
      Boolean(
        (window as unknown as Record<string, unknown>).SpeechRecognition ||
          (window as unknown as Record<string, unknown>).webkitSpeechRecognition
      )
  );
  const recognitionRef = useRef<SpeechRecInstance | null>(null);

  // Voice/Manual work draft state
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [draftItems, setDraftItems] = useState<ParsedWorkItemDraft[]>([
    { itemName: '', quantity: 1, unit: 'pcs' },
  ]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [guidedStep, setGuidedStep] = useState(0);

  // Quick-add customer modal
  const [quickCusOpen, setQuickCusOpen] = useState(false);
  const [newCusName, setNewCusName] = useState('');
  const [newCusPhone, setNewCusPhone] = useState('');

  // Standalone Voice Payment state
  const [payCustomerId, setPayCustomerId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<PaymentMode>('cash');
  const [payNotes, setPayNotes] = useState('');
  const [payTranscript, setPayTranscript] = useState('');

  useEffect(() => {
    (async () => {
      const [c, w] = await Promise.all([
        db.customers.where('status').equals('active').toArray(),
        db.workEntries.toArray(),
      ]);
      setCustomers(c.sort((a, b) => a.name.localeCompare(b.name)));
      const mine = isAdmin ? w : w.filter((x) => x.workerId === currentUser.id);
      setRecentEntries(mine.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 15));
    })();
  }, [dataVersion, isAdmin, currentUser.id]);

  const stopListening = () => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setListening(false);
  };

  const applyWorkTranscript = (text: string) => {
    if (!text.trim()) return;
    const res = parseNaturalWorkSpeech(text, customers);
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

  const applyPaymentTranscript = (text: string) => {
    if (!text.trim()) return;
    const res = parseNaturalPaymentSpeech(text, customers);
    if (res.customerId) setPayCustomerId(res.customerId);
    if (res.amount) setPayAmount(String(res.amount));
    setPayMode(res.paymentMode);
    setPayNotes(res.notes || text);
    toast('Parsed payment speech — please verify & confirm!', 'info');
  };

  const startListening = (target: 'work' | 'payment') => {
    if (!speechSupported) {
      toast('Voice recognition requires Chrome/Edge on Android or Desktop.', 'error');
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
      if (target === 'payment') setPayTranscript(combined);
      else setTranscript(combined);
    };
    rec.onerror = (ev) => {
      toast(`Voice error: ${ev.error}`, 'error');
      setListening(false);
    };
    rec.onend = () => {
      setListening(false);
      const resultText = finalStr.trim();
      if (resultText) {
        if (target === 'payment') applyPaymentTranscript(resultText);
        else applyWorkTranscript(resultText);
      }
    };
    recognitionRef.current = rec;
    if (target === 'payment') setPayTranscript('');
    else setTranscript('');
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
      await createWorkEntries(
        valid.map((item) => ({
          customerId: selectedCustomerId,
          itemName: item.itemName.trim(),
          quantity: Number(item.quantity),
          unit: item.unit || 'pcs',
          rate: item.rate !== undefined && !Number.isNaN(item.rate) ? Number(item.rate) : undefined,
          amount: item.amount !== undefined && !Number.isNaN(item.amount) ? Number(item.amount) : undefined,
          description: item.description || notes || undefined,
          workDate,
          recordedVia: voiceMode === 'natural' ? 'voice_natural' : voiceMode === 'guided' ? 'voice_guided' : 'manual',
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
      setPayTranscript('');
      setVoicePayOpen(false);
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
    { title: '1. Customer Name', hint: 'Select the customer / business name' },
    { title: '2. Work Description', hint: 'Type or speak exact item/service done' },
    { title: '3. Quantity & Unit', hint: 'How many pieces/jobs?' },
    { title: '4. Rate (Optional)', hint: 'Leave blank if priced later from office' },
    { title: '5. Confirm & Save', hint: 'Review details and save' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Work Entry Hub"
        subtitle="Record jobs fast via Tap Builder, Diary Photo Scan, or Voice / Manual — all flow straight into billing."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={workDate}
              onChange={(e) => setWorkDate(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold"
              aria-label="Work Date"
            />
            <select
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold"
              aria-label="Voice Language"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>

            {/* STANDALONE VOICE PAYMENT BUTTON — OUTSIDE the 3 Work Entry Categories */}
            {isAdmin && (
              <button
                type="button"
                onClick={() => setVoicePayOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold border transition-all ${
                  voicePayOpen
                    ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700'
                }`}
              >
                <Wallet className="w-4 h-4" /> Voice Payment
              </button>
            )}
          </div>
        }
      />

      {/* STANDALONE VOICE PAYMENT PANEL (Outside the 3 Work Categories!) */}
      {isAdmin && voicePayOpen && (
        <Card className="p-5 border-emerald-300 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-slate-900 dark:text-white text-sm flex items-center gap-2">
                <Wallet className="w-4 h-4 text-emerald-600" /> Quick Voice Payment (Admin)
              </h2>
              <p className="text-xs text-slate-500">
                Example: &ldquo;Rahul Traders se aaj 3000 rupaye cash mile&rdquo;
              </p>
            </div>
            <button
              type="button"
              onClick={() => (listening ? stopListening() : startListening('payment'))}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
                listening
                  ? 'bg-red-500 text-white voice-pulse'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              {listening ? 'Stop Mic' : 'Speak Payment'}
            </button>
          </div>

          <div className="flex gap-2">
            <input
              value={payTranscript}
              onChange={(e) => setPayTranscript(e.target.value)}
              placeholder='Or type: "Rahul Traders se 3000 cash mile"'
              className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
            <button
              type="button"
              onClick={() => applyPaymentTranscript(payTranscript)}
              className="rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 px-4 py-2 text-xs font-bold"
            >
              Parse
            </button>
          </div>

          <form onSubmit={handleSaveVoicePayment} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Customer *</label>
              <select
                required
                value={payCustomerId}
                onChange={(e) => setPayCustomerId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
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
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Amount (₹) *</label>
              <input
                type="number"
                required
                min="1"
                step="0.01"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Mode</label>
              <select
                value={payMode}
                onChange={(e) => setPayMode(e.target.value as PaymentMode)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cheque">Cheque</option>
                <option value="other">Other</option>
              </select>
            </div>
            <button
              type="submit"
              className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm py-2.5 inline-flex items-center justify-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" /> Save Receipt
            </button>
          </form>
        </Card>
      )}

      {/* THE 3 WORK ENTRY CATEGORY TABS */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {[
          { key: 'tap' as MainCategory, label: 'Tap Builder', sub: 'Fast chips • Zero typos • Offline', icon: Zap },
          { key: 'scan' as MainCategory, label: 'Scan Diary Photo', sub: 'AI reads handwritten copy page', icon: Camera },
          { key: 'voice_manual' as MainCategory, label: 'Voice / Manual', sub: 'Natural, Guided & plain form', icon: Mic },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = category === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setCategory(tab.key)}
              className={`text-left rounded-2xl p-4 border-2 transition-all flex items-center gap-3 ${
                active
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-amber-500/15 dark:border-amber-500 shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-slate-300'
              }`}
            >
              <div
                className={`p-2.5 rounded-xl shrink-0 ${
                  active ? 'bg-amber-500 text-slate-950' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Icon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="font-extrabold text-sm">{tab.label}</p>
                <p className={`text-[11px] truncate ${active ? 'text-slate-300 dark:text-amber-200' : 'text-slate-500'}`}>
                  {tab.sub}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* CATEGORY 1: TAP BUILDER */}
      {category === 'tap' && (
        <TapBuilderPanel
          customers={customers}
          recentEntries={recentEntries}
          workDate={workDate}
          onSaved={refreshData}
        />
      )}

      {/* CATEGORY 2: SCAN DIARY PHOTO */}
      {category === 'scan' && (
        <DiaryPhotoScanPanel
          customers={customers}
          workDate={workDate}
          onSaved={refreshData}
        />
      )}

      {/* CATEGORY 3: VOICE / MANUAL (Current system kept intact!) */}
      {category === 'voice_manual' && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            {[
              { key: 'natural', label: 'Natural Voice', icon: Mic },
              { key: 'guided', label: 'Guided Q&A', icon: Sparkles },
              { key: 'manual', label: 'Manual Entry', icon: Plus },
            ].map((m) => {
              const Icon = m.icon;
              const active = voiceMode === m.key;
              return (
                <button
                  key={m.key}
                  onClick={() => {
                    setVoiceMode(m.key as typeof voiceMode);
                    setTranscript('');
                  }}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold border transition-all ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-amber-500 dark:text-slate-950'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Icon className="w-4 h-4" /> {m.label}
                </button>
              );
            })}
          </div>

          {voiceMode === 'natural' && (
            <Card className="p-6 text-center bg-gradient-to-b from-slate-900 to-slate-800 text-white border-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                Tap Mic & Speak Naturally
              </p>
              <p className="text-sm text-slate-300 mt-1 max-w-lg mx-auto">
                Example: &ldquo;Rahul Traders ke liye 2 hydraulic pipe aur 3 hydraulic fitting 1500 rupaye&rdquo;
              </p>

              <button
                type="button"
                onClick={() => (listening ? stopListening() : startListening('work'))}
                className={`mt-5 w-20 h-20 rounded-full inline-flex items-center justify-center transition-transform active:scale-95 ${
                  listening
                    ? 'bg-red-500 hover:bg-red-600 voice-pulse'
                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                }`}
              >
                {listening ? <MicOff className="w-8 h-8 text-white" /> : <Mic className="w-8 h-8" />}
              </button>

              <div className="mt-4 max-w-xl mx-auto flex gap-2">
                <input
                  type="text"
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  placeholder="Or type phrase here..."
                  className="flex-1 rounded-xl bg-slate-950/70 border border-slate-700 px-3.5 py-2 text-sm text-white placeholder:text-slate-400"
                />
                <button
                  type="button"
                  onClick={() => applyWorkTranscript(transcript)}
                  className="rounded-xl bg-white/10 hover:bg-white/20 px-4 py-2 text-xs font-bold text-white border border-white/15 shrink-0"
                >
                  Parse
                </button>
              </div>
            </Card>
          )}

          <Card className="p-5">
            {voiceMode === 'guided' && (
              <div className="mb-5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase text-sky-700 dark:text-sky-300">
                    Guided Step {guidedStep + 1} of {GUIDED_STEPS.length}
                  </p>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{GUIDED_STEPS[guidedStep].title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{GUIDED_STEPS[guidedStep].hint}</p>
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
                >
                  <UserPlus className="w-4 h-4" /> New
                </button>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">
                    Work Items ({draftItems.length})
                  </label>
                  <button
                    type="button"
                    onClick={() => setDraftItems((p) => [...p, { itemName: '', quantity: 1, unit: 'pcs' }])}
                    className="text-xs font-semibold text-amber-600 inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Another Item
                  </button>
                </div>

                {draftItems.map((row, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 grid grid-cols-12 gap-2.5 items-end"
                  >
                    <div className="col-span-12 sm:col-span-4">
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Work / Item Description *
                      </label>
                      <input
                        value={row.itemName}
                        onChange={(e) => updateDraft(idx, { itemName: e.target.value })}
                        placeholder="Speak or type exact work done..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      />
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
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Rate (Opt)</label>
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
                          className="p-2 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Notes / special instructions (optional)"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <p className="text-xs text-slate-500">
                  Recorded by <strong>{currentUser.fullName}</strong> • Saved as <strong>Unbilled</strong>
                </p>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 font-semibold text-sm px-6 py-2.5 inline-flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" /> Save {draftItems.length} Entry(s)
                </button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Recent Entries */}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-bold text-slate-900 dark:text-white text-sm">Recent Recorded Entries</h2>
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
              {recentEntries.slice(0, 10).map((w) => (
                <tr key={w.id}>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{w.workCode}</td>
                  <td className="px-4 py-2.5 text-xs whitespace-nowrap">{formatDate(w.workDate)}</td>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{w.customerName}</td>
                  <td className="px-4 py-2.5 text-slate-700 font-mono text-xs">{w.itemName}</td>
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
          <input
            value={newCusName}
            onChange={(e) => setNewCusName(e.target.value)}
            placeholder="Business / Person Name *"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="tel"
            value={newCusPhone}
            onChange={(e) => setNewCusPhone(e.target.value)}
            placeholder="Phone (Optional)"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button onClick={() => setQuickCusOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-sm">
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
