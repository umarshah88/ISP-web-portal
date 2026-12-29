import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  Copy,
  Megaphone,
  Share2,
  User as UserIcon,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { getBlogPostPath } from '../shared/blog';
import type { BlogPost, SiteCmsConfig } from '../shared/types';

interface BlogPublicSectionProps {
  cmsPostsFallback?: SiteCmsConfig['subpages']['blog']['posts'];
  initialBlogSlug?: string | null;
  onSelectBlogSlug?: (slug: string | null) => void;
}

export const BlogPublicSection: React.FC<BlogPublicSectionProps> = ({
  cmsPostsFallback = [],
  initialBlogSlug,
  onSelectBlogSlug,
}) => {
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeSlug, setActiveSlug] = useState<string | null>(initialBlogSlug ?? null);
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setActiveSlug(initialBlogSlug ?? null);
  }, [initialBlogSlug]);

  useEffect(() => {
    let cancelled = false;
    void apiRequest<{ posts: BlogPost[] }>('/api/public/blog')
      .then((res) => {
        if (!cancelled) setPosts(res.posts ?? []);
      })
      .catch(() => {
        if (!cancelled) setPosts([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectPost = (slug: string | null) => {
    setActiveSlug(slug);
    onSelectBlogSlug?.(slug);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const selectedPost = activeSlug
    ? posts.find((p) => p.slug.toLowerCase() === activeSlug.toLowerCase()) ?? null
    : null;

  const categories = ['All', ...Array.from(new Set(posts.map((p) => p.category).filter(Boolean)))];
  const filteredPosts =
    activeCategory === 'All' ? posts : posts.filter((p) => p.category === activeCategory);

  const handleCopyShare = async (slug: string) => {
    const shareUrl = `${window.location.origin}${getBlogPostPath(slug)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  if (loading) {
    return (
      <section className="mx-auto max-w-5xl px-6 py-12 text-center text-sm text-slate-500">
        Loading latest news and blog articles...
      </section>
    );
  }

  if (activeSlug && selectedPost) {
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${getBlogPostPath(selectedPost.slug)}`
        : getBlogPostPath(selectedPost.slug);
    const shareText = encodeURIComponent(selectedPost.title);
    const encodedUrl = encodeURIComponent(shareUrl);

    return (
      <section className="mx-auto max-w-4xl px-6 py-12 space-y-6">
        <button
          type="button"
          onClick={() => selectPost(null)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to All Articles
        </button>

        <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
          {selectedPost.coverImageUrl && (
            <img
              src={selectedPost.coverImageUrl}
              alt={selectedPost.title}
              className="w-full max-h-[380px] object-cover bg-slate-100"
            />
          )}
          <div className="p-6 sm:p-8 space-y-5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-0.5 rounded bg-blue-100 text-blue-800 font-semibold">
                {selectedPost.category}
              </span>
              {selectedPost.isAlertBanner && (
                <span className="px-2.5 py-0.5 rounded bg-red-100 text-red-800 font-semibold inline-flex items-center gap-1">
                  <Megaphone className="w-3 h-3" /> Active Alert
                </span>
              )}
              <span className="inline-flex items-center gap-1 text-slate-500">
                <Calendar className="w-3.5 h-3.5" />
                {(selectedPost.publishedAt || selectedPost.createdAt).slice(0, 10)}
              </span>
              <span className="inline-flex items-center gap-1 text-slate-500">
                <UserIcon className="w-3.5 h-3.5" />
                {selectedPost.authorName}
              </span>
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white leading-tight">
              {selectedPost.title}
            </h1>

            <p className="text-base text-slate-600 dark:text-slate-300 font-medium leading-relaxed border-l-4 border-amber-400 pl-4">
              {selectedPost.excerpt}
            </p>

            <div className="text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed space-y-4 whitespace-pre-line">
              {selectedPost.content}
            </div>

            <div className="pt-6 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <Share2 className="w-3.5 h-3.5" />
                Share this article:
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyShare(selectedPost.slug)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy Link'}
                </button>
                <a
                  href={`https://wa.me/?text=${shareText}%20${encodedUrl}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                >
                  WhatsApp
                </a>
                <a
                  href={`https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
                >
                  Facebook
                </a>
                <a
                  href={`https://twitter.com/intent/tweet?text=${shareText}&url=${encodedUrl}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800"
                >
                  X
                </a>
              </div>
            </div>
          </div>
        </article>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-6xl px-6 py-12 space-y-6">
      {categories.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                activeCategory === cat
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {filteredPosts.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {filteredPosts.map((post) => (
            <article
              key={post.id}
              onClick={() => selectPost(post.slug)}
              className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all cursor-pointer flex flex-col"
            >
              {post.coverImageUrl && (
                <img
                  src={post.coverImageUrl}
                  alt={post.title}
                  loading="lazy"
                  className="w-full h-44 object-cover bg-slate-100"
                />
              )}
              <div className="p-6 flex-1 flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono text-amber-700 font-semibold">
                    {post.category} · {(post.publishedAt || post.createdAt).slice(0, 10)}
                  </span>
                  {post.isAlertBanner && (
                    <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-bold uppercase tracking-wide inline-flex items-center gap-1">
                      <Megaphone className="w-3 h-3" /> Alert
                    </span>
                  )}
                </div>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white group-hover:text-blue-700 transition-colors">
                  {post.title}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-3">
                  {post.excerpt}
                </p>
                <div className="mt-auto pt-3 flex items-center justify-between text-xs text-slate-500">
                  <span>{post.authorName}</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                    Read Article <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          {cmsPostsFallback.map((post, idx) => (
            <article key={idx} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-2">
              <div className="text-xs font-mono text-amber-700 font-semibold">
                {post.tag} · {post.date}
              </div>
              <h2 className="font-display text-xl font-bold text-slate-900">{post.title}</h2>
              <p className="text-sm text-slate-600 leading-relaxed">{post.summary}</p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
