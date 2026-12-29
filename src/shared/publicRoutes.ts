import type { Branch, CoverageArea } from './types.ts';

export type PublicPageSlug =
  | 'home'
  | 'about'
  | 'blog'
  | 'business'
  | 'offers'
  | 'coverage'
  | 'packages'
  | 'services'
  | 'careers'
  | 'contact'
  | 'manuals'
  | 'hardware'
  | 'payments'
  | 'faqs'
  | 'security'
  | 'register'
  | 'privacy'
  | 'terms'
  | 'hse';

export const PUBLIC_PAGE_PATHS: Record<PublicPageSlug, string> = {
  home: '/',
  about: '/about',
  blog: '/blog',
  business: '/business',
  offers: '/offers',
  coverage: '/coverage',
  packages: '/packages',
  services: '/services',
  careers: '/careers',
  contact: '/contact',
  manuals: '/manuals',
  hardware: '/hardware',
  payments: '/payments',
  faqs: '/faqs',
  security: '/security',
  register: '/register',
  privacy: '/privacy',
  terms: '/terms',
  hse: '/hse',
};

const PATH_TO_PUBLIC_PAGE = new Map<string, PublicPageSlug>(
  Object.entries(PUBLIC_PAGE_PATHS).map(([slug, path]) => [path, slug as PublicPageSlug])
);

export function parsePublicPageFromPath(pathname: string): PublicPageSlug {
  const normalized = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  return PATH_TO_PUBLIC_PAGE.get(normalized) ?? 'home';
}

export function getPublicPagePath(slug: PublicPageSlug): string {
  return PUBLIC_PAGE_PATHS[slug] ?? '/';
}

export function parseDedicatedBranchCode(pathname: string): string | null {
  const normalized = pathname.replace(/\/+$/, '');
  const match = normalized.match(/^\/(?:branches|b)\/([A-Za-z0-9_-]+)$/i);
  return match ? match[1].toUpperCase() : null;
}

export function getDedicatedBranchPath(branchCode: string): string {
  return `/branches/${encodeURIComponent(branchCode.trim().toLowerCase())}`;
}

export function parseCareerJobSlug(pathname: string): string | null {
  const normalized = pathname.replace(/\/+$/, '');
  const match = normalized.match(/^\/careers\/([A-Za-z0-9_-]+)$/i);
  return match ? match[1].toLowerCase() : null;
}

export function getCareerJobPath(slug: string): string {
  return `/careers/${encodeURIComponent(slug.trim().toLowerCase())}`;
}

export function parseBlogPostSlug(pathname: string): string | null {
  const normalized = pathname.replace(/\/+$/, '');
  const match = normalized.match(/^\/blog\/([A-Za-z0-9_-]+)$/i);
  return match ? match[1].toLowerCase() : null;
}

export function getBlogPostPath(slug: string): string {
  return `/blog/${encodeURIComponent(slug.trim().toLowerCase())}`;
}

export interface CityCoverageSummary {
  city: string;
  branchId: number | null;
  branchName: string;
  areas: CoverageArea[];
  activeAreaCount: number;
  expandingAreaCount: number;
  totalHouseholds: number;
}

export function groupCoverageByCity(
  coverageAreas: CoverageArea[],
  branches: Branch[]
): CityCoverageSummary[] {
  const cityMap = new Map<string, CoverageArea[]>();

  for (const area of coverageAreas) {
    const key = area.city.trim();
    if (!key) continue;
    const existing = cityMap.get(key);
    if (existing) {
      existing.push(area);
    } else {
      cityMap.set(key, [area]);
    }
  }

  for (const branch of branches) {
    const key = branch.city.trim();
    if (key && !cityMap.has(key)) {
      cityMap.set(key, []);
    }
  }

  return Array.from(cityMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([city, areas]) => {
      const matchedBranch =
        branches.find((b) => b.city.trim().toLowerCase() === city.toLowerCase()) ??
        (areas[0] ? branches.find((b) => b.id === areas[0].branchId) : undefined);

      return {
        city,
        branchId: matchedBranch?.id ?? areas[0]?.branchId ?? null,
        branchName: matchedBranch?.name ?? `${city} Regional Node`,
        areas,
        activeAreaCount: areas.filter((a) => a.status === 'active').length,
        expandingAreaCount: areas.filter(
          (a) => a.status === 'planned' || a.status === 'under_construction'
        ).length,
        totalHouseholds: areas.reduce((sum, a) => sum + (a.householdsCovered || 0), 0),
      };
    });
}

export function filterCityAreas(areas: CoverageArea[], query: string): CoverageArea[] {
  const q = query.trim().toLowerCase();
  if (!q) return areas;
  return areas.filter(
    (area) =>
      area.areaName.toLowerCase().includes(q) ||
      area.city.toLowerCase().includes(q) ||
      area.status.toLowerCase().includes(q)
  );
}
