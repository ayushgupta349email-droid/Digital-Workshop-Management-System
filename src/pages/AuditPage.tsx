import React, { useEffect, useState } from 'react';
import { History, Search } from 'lucide-react';
import { db } from '../db/database';
import { useApp } from '../context/AppContext';
import { formatDateTime } from '../lib/utils';
import { Badge, Card, PageHeader } from '../components/ui/Primitives';
import type { AuditLog } from '../types';

export function AuditPage() {
  const { dataVersion } = useApp();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('all');

  useEffect(() => {
    db.auditLogs.toArray().then((list) => setLogs(list.sort((a, b) => b.createdAt.localeCompare(a.createdAt))));
  }, [dataVersion]);

  const filtered = logs.filter((l) => {
    if (actionFilter !== 'all' && l.action !== actionFilter) return false;
    const q = search.toLowerCase().trim();
    if (!q) return true;
    return (
      (l.entityLabel ?? '').toLowerCase().includes(q) ||
      (l.reason ?? '').toLowerCase().includes(q) ||
      l.performedByName.toLowerCase().includes(q) ||
      l.entityType.toLowerCase().includes(q)
    );
  });

  const badgeColor = (action: AuditLog['action']) => {
    if (action === 'cancel' || action === 'reverse') return 'rose';
    if (action === 'issue' || action === 'create') return 'emerald';
    if (action === 'update' || action === 'allocate') return 'amber';
    return 'sky';
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit & History"
        subtitle="Immutable trail of creations, edits, bill issues, cancellations, payments, reversals & adjustments."
      />

      <Card className="p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search bill #, customer, reason, user..."
            className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
          <option value="all">All Actions</option>
          <option value="create">Create</option>
          <option value="update">Update</option>
          <option value="issue">Issue Bill</option>
          <option value="cancel">Cancel</option>
          <option value="reverse">Reverse Payment</option>
          <option value="allocate">Allocate</option>
          <option value="migrate">Migration</option>
          <option value="settings">Settings</option>
        </select>
      </Card>

      <Card className="overflow-hidden">
        <div className="divide-y divide-slate-100">
          {filtered.map((l) => (
            <div key={l.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={badgeColor(l.action)}>{l.action.toUpperCase()}</Badge>
                  <span className="font-semibold text-sm text-slate-900">{l.entityLabel || l.entityType}</span>
                  <span className="text-xs text-slate-400">({l.entityType.replace('_', ' ')})</span>
                </div>
                {l.reason && <p className="text-xs text-slate-700">{l.reason}</p>}
                {l.newValues && (
                  <p className="text-[11px] font-mono text-slate-400 break-all">
                    {JSON.stringify(l.newValues)}
                  </p>
                )}
              </div>
              <div className="sm:text-right shrink-0 text-xs text-slate-500">
                <p className="font-semibold text-slate-700">{l.performedByName}</p>
                <p>{formatDateTime(l.createdAt)}</p>
              </div>
            </div>
          ))}
          {!filtered.length && (
            <div className="p-10 text-center text-slate-400 text-sm">
              <History className="w-8 h-8 mx-auto mb-2 opacity-40" /> No audit records found.
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
