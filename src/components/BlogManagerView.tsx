import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FileText,
  Megaphone,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { BLOG_CATEGORIES, getBlogPostPath } from '../shared/blog';
import type { BlogPost, Branch, NewsSeverity, User } from '../shared/types';

interface BlogManagerViewProps {
  activeUser: User;
  branches: Branch[];
  onRefresh?: () => Promise<void> | void;
}

interface BlogFormState {
  title: string;
  category: string;
  excerpt: string;
  content: string;
  coverImageUrl: string;
  branchId: string;
  status: 'draft' | 'published';
  isAlertBanner: boolean;
  alertSeverity: NewsSeverity;
}

const EMPTY_FORM = (defaultBranchId: number | null): BlogFormState => ({
  title: '',
  category: BLOG_CATEGORIES[0],
  excerpt: '',
  content: '',
  coverImageUrl: '',
  branchId: defaultBranchId ? String(defaultBranchId) : '',
  status: 'published',
  isAlertBanner: false,
  alertSeverity: 'update',
});

export const BlogManagerView: React.FC<BlogManagerViewProps> = ({
  activeUser,
  branches,
  onRefresh,
}) => {
  const isSuperAdmin = activeUser.role === 'super-admin';
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [filterStatus, setFilterStatus] = useState<'all' | 'published' | 'draft'>('all');
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [form, setForm] = useState<BlogFormState>(() =>
    EMPTY_FORM(isSuperAdmin ? null : activeUser.branchId)
  );

  const loadPosts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ posts: BlogPost[] }>('/api/blog');
      setPosts(res.posts ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load blog articles.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  const visiblePosts = posts.filter((p) => {
    if (filterStatus === 'all') return true;
    return p.status === filterStatus;
  });

  const startCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM(isSuperAdmin ? null : activeUser.branchId));
    setError(null);
    setNotice(null);
    setShowForm(true);
  };

  const startEdit = (post: BlogPost) => {
    setEditingId(post.id);
    setForm({
      title: post.title,
      category: post.category || BLOG_CATEGORIES[0],
      excerpt: post.excerpt || '',
      content: post.content || '',
      coverImageUrl: post.coverImageUrl || '',
      branchId: post.branchId ? String(post.branchId) : '',
      status: post.status,
      isAlertBanner: Boolean(post.isAlertBanner),
      alertSeverity: post.alertSeverity || 'update',
    });
    setError(null);
    setNotice(null);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload = {
        title: form.title.trim(),
        category: form.category.trim(),
        excerpt: form.excerpt.trim(),
        content: form.content.trim(),
        coverImageUrl: form.coverImageUrl.trim(),
        branchId: isSuperAdmin
          ? form.branchId
            ? Number(form.branchId)
            : null
          : activeUser.branchId,
        status: form.status,
        isAlertBanner: form.isAlertBanner,
        alertSeverity: form.alertSeverity,
      };
      if (editingId) {
        await apiRequest(`/api/blog/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setNotice('Blog article updated successfully.');
      } else {
        await apiRequest('/api/blog', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setNotice(
          form.status === 'published' && form.isAlertBanner
            ? 'Article published and added to the flashing News Bar alert!'
            : 'Blog article created successfully.'
        );
      }
      setShowForm(false);
      setEditingId(null);
      await loadPosts();
      await onRefresh?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save blog article.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (post: BlogPost) => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/blog/${post.id}`, { method: 'DELETE' });
      setNotice(`Deleted "${post.title}".`);
      await loadPosts();
      await onRefresh?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete blog article.');
    }
  };

  const handleCopyLink = async (slug: string) => {
    const url = `${window.location.origin}${getBlogPostPath(slug)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSlug(slug);
      setTimeout(() => setCopiedSlug(null), 1800);
    } catch {
      setNotice(`Article URL: ${url}`);
    }
  };

  const publishedCount = posts.filter((p) => p.status === 'published').length;
  const alertCount = posts.filter((p) => p.status === 'published' && p.isAlertBanner).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FileText className="w-5 h-5 text-blue-700" />
            Blog & News Management
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Publish telecom news, maintenance advisories, and feature articles. Enable the News Bar
            alert toggle to broadcast any article in the animated flashing banner across the website
            and every portal dashboard.
          </p>
        </div>
        <button
          type="button"
          onClick={startCreate}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          New Article
        </button>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Total Articles</div>
          <div className="text-2xl font-display font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {posts.length}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Published Live</div>
          <div className="text-2xl font-display font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
            {publishedCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Flashing News Alerts</div>
          <div className="text-2xl font-display font-bold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
            {alertCount}
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-lg px-4 py-3 text-xs font-medium">
          {error}
        </div>
      )}
      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-4 py-3 text-xs font-medium">
          {notice}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              {editingId ? 'Edit Blog Article' : 'Create Blog Article'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              aria-label="Close article editor"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Headline / Title *
              </span>
              <input
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="e.g., 10G Fiber Ring Upgrade Complete in Downtown"
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Category
              </span>
              <select
                value={form.category}
                onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
              >
                {BLOG_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Cover Image URL (optional)
              </span>
              <input
                type="url"
                value={form.coverImageUrl}
                onChange={(e) => setForm((p) => ({ ...p, coverImageUrl: e.target.value }))}
                placeholder="https://example.com/banner.jpg"
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Status
                </span>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, status: e.target.value as 'draft' | 'published' }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
                >
                  <option value="published">Published</option>
                  <option value="draft">Draft</option>
                </select>
              </label>

              {isSuperAdmin && (
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Branch Scope
                  </span>
                  <select
                    value={form.branchId}
                    onChange={(e) => setForm((p) => ({ ...p, branchId: e.target.value }))}
                    className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
                  >
                    <option value="">All Branches (Global)</option>
                    {branches.map((b) => (
                      <option key={b.id} value={String(b.id)}>
                        {b.name} ({b.prefix})
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Short Summary / Excerpt *
            </span>
            <input
              type="text"
              required
              maxLength={280}
              value={form.excerpt}
              onChange={(e) => setForm((p) => ({ ...p, excerpt: e.target.value }))}
              placeholder="Brief 1-sentence summary shown on blog cards and in the flashing News Bar."
              className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Full Article Body *
            </span>
            <textarea
              required
              rows={7}
              value={form.content}
              onChange={(e) => setForm((p) => ({ ...p, content: e.target.value }))}
              placeholder="Write the full announcement, technical advisory, or guide here. Blank lines create new paragraphs."
              className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 leading-relaxed"
            />
          </label>

          <div className="rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-800 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isAlertBanner}
                onChange={(e) => setForm((p) => ({ ...p, isAlertBanner: e.target.checked }))}
                className="rounded border-slate-300"
              />
              <Megaphone className="w-4 h-4 text-amber-600" />
              Show as animated flashing alert in the top News Bar
            </label>
            {form.isAlertBanner && (
              <select
                aria-label="Alert severity"
                value={form.alertSeverity}
                onChange={(e) =>
                  setForm((p) => ({ ...p, alertSeverity: e.target.value as NewsSeverity }))
                }
                className="px-2.5 py-1.5 text-xs border border-amber-300 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="info">Info Notice (Blue)</option>
                <option value="update">Network Update (Emerald)</option>
                <option value="maintenance">Maintenance (Amber)</option>
                <option value="alert">Urgent Alert (Red)</option>
              </select>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Publish Article'}
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      <div className="flex items-center gap-2">
        {(['all', 'published', 'draft'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setFilterStatus(st)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer capitalize ${
              filterStatus === st
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      {/* Articles List */}
      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500">
          Loading blog articles...
        </div>
      ) : visiblePosts.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 text-center space-y-2">
          <FileText className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="font-display text-sm font-bold text-slate-800 dark:text-slate-200">
            No blog articles found
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Create your first article or network advisory to publish it on the public blog and
            optionally highlight it in the flashing News Bar.
          </p>
          <button
            type="button"
            onClick={startCreate}
            className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Write First Article
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visiblePosts.map((post) => {
            const branchName = post.branchId
              ? branches.find((b) => b.id === post.branchId)?.name ?? `Branch #${post.branchId}`
              : 'All Branches';
            const postPath = getBlogPostPath(post.slug);
            return (
              <article
                key={post.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col shadow-xs"
              >
                {post.coverImageUrl && (
                  <img
                    src={post.coverImageUrl}
                    alt={post.title}
                    loading="lazy"
                    className="w-full h-36 object-cover bg-slate-100"
                  />
                )}
                <div className="p-4 flex-1 flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded font-semibold uppercase tracking-wide text-[10px] ${
                          post.status === 'published'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {post.status}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-medium text-[10px]">
                        {post.category}
                      </span>
                      {post.isAlertBanner && (
                        <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 font-semibold text-[10px] inline-flex items-center gap-1">
                          <Megaphone className="w-3 h-3" /> News Bar
                        </span>
                      )}
                    </div>
                    <span className="text-slate-500 font-mono text-[10px]">{branchName}</span>
                  </div>

                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white leading-snug">
                    {post.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                    {post.excerpt}
                  </p>

                  <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>
                      {post.authorName} · {(post.publishedAt || post.createdAt).slice(0, 10)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleCopyLink(post.slug)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        title="Copy shareable link"
                      >
                        {copiedSlug === post.slug ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        Link
                      </button>
                      <a
                        href={postPath}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                        title="Open public article"
                      >
                        <ExternalLink className="w-3 h-3" /> View
                      </a>
                      <button
                        type="button"
                        onClick={() => startEdit(post)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-blue-200 text-blue-700 hover:bg-blue-50 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(post)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-200 text-red-700 hover:bg-red-50 cursor-pointer"
                        aria-label={`Delete ${post.title}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
