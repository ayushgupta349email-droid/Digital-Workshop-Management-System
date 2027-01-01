import React from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { BillStatus, SyncState, WorkBillingStatus } from '../../types';

export function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  const hasCustomBg = Boolean(className && /(?:^|\s)(?:dark:)?bg-(?!opacity)/.test(className));
  return (
    <div
      className={cn(
        'rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs transition-colors',
        !hasCustomBg && 'bg-white dark:bg-slate-900',
        className
      )}
    >
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  sublabel,
  icon: Icon,
  tone = 'slate',
  onClick,
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: 'slate' | 'blue' | 'emerald' | 'amber' | 'rose';
  onClick?: () => void;
}) {
  const tones = {
    slate: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
    blue: 'bg-sky-50 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300',
    emerald: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300',
    amber: 'bg-amber-50 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300',
    rose: 'bg-rose-50 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300',
  };
  return (
    <div
      onClick={onClick}
      className={cn(
        'bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs p-4 sm:p-5 flex items-start justify-between gap-3 transition-all',
        onClick && 'cursor-pointer hover:border-slate-300 dark:hover:border-slate-700 hover:shadow-sm'
      )}
    >
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</p>
        <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums truncate">{value}</p>
        {sublabel && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{sublabel}</p>}
      </div>
      <div className={cn('p-2.5 rounded-xl shrink-0', tones[tone])}>
        <Icon className="w-5 h-5" />
      </div>
    </div>
  );
}

export function Badge({
  children,
  variant = 'slate',
  className,
}: {
  children: React.ReactNode;
  variant?: 'slate' | 'emerald' | 'amber' | 'rose' | 'sky' | 'violet';
  className?: string;
}) {
  const variants = {
    slate: 'bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
    emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800',
    amber: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800',
    rose: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800',
    sky: 'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800',
    violet: 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:ring-violet-800',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap',
        variants[variant],
        className
      )}
    >
      {children}
    </span>
  );
}

export function BillStatusBadge({ status }: { status: BillStatus }) {
  const map: Record<BillStatus, { label: string; variant: 'slate' | 'emerald' | 'amber' | 'rose' | 'sky' }> = {
    draft: { label: 'Draft', variant: 'slate' },
    issued: { label: 'Issued', variant: 'sky' },
    partially_paid: { label: 'Partially Paid', variant: 'amber' },
    paid: { label: 'Paid', variant: 'emerald' },
    overdue: { label: 'Overdue', variant: 'rose' },
    cancelled: { label: 'Cancelled', variant: 'slate' },
  };
  const cfg = map[status];
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}

export function WorkStatusBadge({ status }: { status: WorkBillingStatus }) {
  const map: Record<WorkBillingStatus, { label: string; variant: 'slate' | 'emerald' | 'amber' | 'sky' }> = {
    unbilled: { label: 'Unbilled', variant: 'amber' },
    selected: { label: 'In Draft', variant: 'sky' },
    billed: { label: 'Billed', variant: 'emerald' },
    cancelled: { label: 'Cancelled', variant: 'slate' },
  };
  const cfg = map[status];
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}

export function SyncBadge({ state }: { state: SyncState }) {
  if (state === 'synced') return <Badge variant="emerald">Synced</Badge>;
  if (state === 'pending_sync') return <Badge variant="amber">Pending Sync</Badge>;
  if (state === 'sync_error') return <Badge variant="rose">Sync Error</Badge>;
  return <Badge variant="slate">Local</Badge>;
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">{title}</h1>
        {subtitle && <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  size = 'lg',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'md' | 'lg' | 'xl' | '2xl';
  children: React.ReactNode;
}) {
  if (!open) return null;
  const maxW = {
    md: 'max-w-md',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
    '2xl': 'max-w-5xl',
  }[size];
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/65 backdrop-blur-[2px]">
      <div
        className={cn(
          'w-full bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[92vh]',
          maxW
        )}
      >
        <div className="no-print flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">{title}</h2>
            {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
      <div className="p-3 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 mb-3">
        <Icon className="w-7 h-7" />
      </div>
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{title}</h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mt-1">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
