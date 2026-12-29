export function slugifyBlogTitle(title: string, suffix?: string): string {
  const base = String(title || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  const safeBase = base || 'blog-update';
  if (!suffix) return safeBase;
  const cleanSuf = suffix.toLowerCase().replace(/[^a-z0-9]+/g, '');
  return cleanSuf ? `${safeBase}-${cleanSuf}` : safeBase;
}

export function getBlogPostPath(slug: string): string {
  return `/blog/${encodeURIComponent(slug.trim().toLowerCase())}`;
}

export function parseBlogPostSlug(pathname: string): string | null {
  const normalized = pathname.replace(/\/+$/, '');
  const m = normalized.match(/^\/blog\/([A-Za-z0-9_-]+)$/i);
  return m ? m[1].toLowerCase() : null;
}

export function sanitizeBlogImageUrl(url: string): string {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

export const BLOG_CATEGORIES = [
  'Announcements',
  'Network Updates',
  'Maintenance',
  'FTTH Guides',
  'Offers',
  'Security',
] as const;
