import React, { useEffect, useState } from 'react';
import { Megaphone, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../api/client';
import type { Branch, NewsAnnouncement, NewsAudience, NewsSeverity, User } from '../shared/types';

interface NewsManagerViewProps {
  activeUser: User;
  branches: Branch[];
  onRefresh: () => Promise<void>;
}

const AUDIENCE_LABELS: Record<NewsAudience, string> = {
  all: 'Everyone (Managers, Staff & Customers)',
  managers: 'Branch Managers Only',
  staff: 'Branch Staff Only',
  customers: 'Customers Only',
  staff_and_customers: 'Staff & Customers',
};

export const NewsManagerView: React.FC<NewsManagerViewProps> = ({
  activeUser,
  branches,
  onRefresh,
}) => {
  const isSuperAdmin = activeUser.role === 'super-admin';
  const allowedAudiences: NewsAudience[] = isSuperAdmin
    ? ['all', 'managers', 'staff', 'customers', 'staff_and_customers']
    : ['staff', 'customers', 'staff_and_customers'];

  const [items, setItems] = useState<NewsAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [audience, setAudience] = useState<NewsAudience>(isSuperAdmin ? 'all' : 'customers');
  const [severity, setSeverity] = useState<NewsSeverity>('update');
  const [branchId, setBranchId] = useState<string>(
    isSuperAdmin ? '' : String(activeUser.branchId ?? '')
  );
  const [expiresAt, setExpiresAt] = useState('');

  const loadManagedNews = async () => {
    setLoading(true);
    try {
      const list = await apiRequest<NewsAnnouncement[]>('/api/news?manage=1');
      setItems(Array.isArray(list) ? list : []);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load news.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadManagedNews();
  }, [activeUser.id]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    setSubmitting(true);
    setNotice(null);
    try {
      await apiRequest('/api/news', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          message: message.trim(),
          audience,
          severity,
          branchId: isSuperAdmin ? (branchId ? Number(branchId) : null) : activeUser.branchId,
          expiresAt: expiresAt || null,
        }),
      });
      setTitle('');
      setMessage('');
      setExpiresAt('');
      setNotice({ type: 'ok', text: 'News announcement published and pushed to target portals.' });
      await Promise.all([loadManagedNews(), onRefresh()]);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not publish news.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (item: NewsAnnouncement) => {
    try {
      await apiRequest(`/api/news/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      await Promise.all([loadManagedNews(), onRefresh()]);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update announcement.',
      });
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/news/${id}`, { method: 'DELETE' });
      await Promise.all([loadManagedNews(), onRefresh()]);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete announcement.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
              <Megaphone className="w-5 h-5 text-blue-700" />
              News Bar &amp; Targeted Announcements
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              {isSuperAdmin
                ? 'Publish announcements flowing downward to branch managers, staff, and customers across all or selected branches.'
                : 'Publish news strictly for your branch staff, customers, or both. Customers will only see customer-targeted alerts.'}
            </p>
          </div>
        </div>

        {notice && (
          <div
            className={`mb-4 px-4 py-2.5 text-xs font-medium rounded-lg border ${
              notice.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {notice.text}
          </div>
        )}

        <form onSubmit={handlePublish} className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-6">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Headline</label>
            <input
              required
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Scheduled Fiber Maintenance Tonight"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Target Audience</label>
            <select
              value={audience}
              onChange={(e) => setAudience(e.target.value as NewsAudience)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {allowedAudiences.map((aud) => (
                <option key={aud} value={aud}>
                  {AUDIENCE_LABELS[aud]}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Severity</label>
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as NewsSeverity)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="info">Info / Notice</option>
              <option value="update">New Feature / Update</option>
              <option value="maintenance">Maintenance</option>
              <option value="alert">Urgent Alert</option>
            </select>
          </div>

          <div className="md:col-span-12">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Message</label>
            <textarea
              required
              rows={2}
              maxLength={600}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Clear message shown in the top news bar and pushed as a portal notification..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          {isSuperAdmin && (
            <div className="md:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Branch Scope</label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">All Branches (Global)</option>
                {branches.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.name} ({b.prefix})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="md:col-span-4">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Optional Expiry Date
            </label>
            <input
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className={`${isSuperAdmin ? 'md:col-span-4' : 'md:col-span-8'} flex items-end justify-end`}>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {submitting ? 'Publishing...' : 'Publish News Alert'}
            </button>
          </div>
        </form>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Published Announcements ({items.length})
          </h3>
        </div>
        {loading ? (
          <div className="p-6 text-xs text-slate-500">Loading announcements...</div>
        ) : items.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">
            No announcements published yet. Create one above to broadcast downwards.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {items.map((item) => {
              const targetBranch = item.branchId
                ? branches.find((b) => b.id === item.branchId)?.name ?? `Branch #${item.branchId}`
                : 'All Branches';
              const canEdit =
                isSuperAdmin ||
                (item.branchId === activeUser.branchId && item.createdByRole === 'branch-manager');
              return (
                <div
                  key={item.id}
                  className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900">{item.title}</span>
                      <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                        {item.severity}
                      </span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">
                        {AUDIENCE_LABELS[item.audience]}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">{targetBranch}</span>
                      {!item.isActive && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                          Paused
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-700">{item.message}</p>
                    <p className="text-[11px] text-slate-500">
                      Posted by {item.createdByName} ({item.createdByRole}) ·{' '}
                      {item.createdAt.slice(0, 16).replace('T', ' ')}
                      {item.expiresAt ? ` · Expires ${item.expiresAt.slice(0, 10)}` : ''}
                    </p>
                  </div>
                  {canEdit && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(item)}
                        className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        {item.isActive ? 'Pause' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item.id)}
                        aria-label={`Delete ${item.title}`}
                        className="p-2 text-red-600 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
