import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Building2,
  Code2,
  Cpu,
  Globe,
  Menu,
  Network,
  Server,
  ShieldCheck,
  Wifi,
  Wrench,
  X,
} from 'lucide-react';
import { getPublicPagePath, type PublicPageSlug } from '../shared/publicRoutes';
import { sanitizeSafeUrl } from '../shared/siteCms';
import { apiRequest } from '../api/client';
import type {
  BlogPost,
  Branch,
  CoverageArea,
  NewsAnnouncement,
  Package,
  PortalType,
  SiteCmsConfig,
} from '../shared/types';
import { AdSenseUnit } from './AdSenseUnit';
import { CityAvailabilityChecker } from './CityAvailabilityChecker';
import { NewsTickerBar } from './NewsTickerBar';
import { PublicCustomModules } from './PublicCustomModules';
import { PublicFooter } from './PublicFooter';
import { PublicSubpages } from './PublicSubpages';
import { ThemeToggleButton, useTheme } from './ThemeContext';
import { PWAInstallButton } from './PWAInstallButton';

interface PublicWebsiteProps {
  activePage: PublicPageSlug;
  cms: SiteCmsConfig;
  branches: Branch[];
  packages: Package[];
  coverageAreas: CoverageArea[];
  onNavigatePage: (slug: PublicPageSlug) => void;
  onSelectBranchPage?: (branchCode: string) => void;
  onEnterWorkspace: (portal: PortalType, branchCode?: string) => void;
  onRegistered: () => Promise<void>;
  externalRegPreselect?: { branchId: number; packageId?: number; areaNote?: string } | null;
  initialJobSlug?: string | null;
  onSelectJobSlug?: (slug: string | null) => void;
  initialBlogSlug?: string | null;
  onSelectBlogSlug?: (slug: string | null) => void;
}

const DOING_ICONS = {
  network: Network,
  server: Server,
  cpu: Cpu,
  wrench: Wrench,
  code: Code2,
};

const PRODUCT_ICONS = {
  wifi: Wifi,
  globe: Globe,
  shield: ShieldCheck,
  code: Code2,
};

export const PublicWebsite: React.FC<PublicWebsiteProps> = ({
  activePage,
  cms,
  branches,
  packages,
  coverageAreas,
  onNavigatePage,
  onSelectBranchPage,
  onEnterWorkspace,
  onRegistered,
  externalRegPreselect,
  initialJobSlug,
  onSelectJobSlug,
  initialBlogSlug,
  onSelectBlogSlug,
}) => {
  const { isDark } = useTheme();
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [publicAlerts, setPublicAlerts] = useState<NewsAnnouncement[]>([]);

  useEffect(() => {
    let cancelled = false;
    void apiRequest<{ posts: BlogPost[] }>('/api/public/blog')
      .then((res) => {
        if (cancelled) return;
        const alertPosts = (res.posts ?? []).filter((p) => p.status === 'published' && p.isAlertBanner);
        const mapped: NewsAnnouncement[] = alertPosts.map((p) => ({
          id: p.id,
          title: p.title,
          message: p.excerpt,
          severity: p.alertSeverity || 'update',
          audience: 'all',
          branchId: p.branchId,
          isActive: true,
          createdByUserId: 0,
          createdByName: p.authorName,
          createdByRole: 'super-admin',
          createdAt: p.publishedAt || p.createdAt,
          blogPostId: p.id,
          blogPostSlug: p.slug,
        }));
        setPublicAlerts(mapped);
      })
      .catch(() => {
        // Silent fallback if no alerts
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const [regPreselect, setRegPreselect] = useState<{
    branchId: number;
    packageId: number;
    areaNote?: string;
  }>({
    branchId: externalRegPreselect?.branchId ?? branches[0]?.id ?? 1,
    packageId: externalRegPreselect?.packageId ?? packages[0]?.id ?? 1,
    areaNote: externalRegPreselect?.areaNote,
  });

  useEffect(() => {
    if (!externalRegPreselect) return;
    setRegPreselect({
      branchId: externalRegPreselect.branchId,
      packageId: externalRegPreselect.packageId ?? packages[0]?.id ?? 1,
      areaNote: externalRegPreselect.areaNote,
    });
  }, [externalRegPreselect, packages]);

  const activeBranchesCount = branches.filter((b) => b.isActive).length || branches.length;
  const totalPremisesCovered = coverageAreas.reduce(
    (acc, a) => acc + (a.householdsCovered || 0),
    0
  );

  const visibleNavItems = cms.header.topNavItems.filter((item) => item.enabled);
  const headerLogoSrc = sanitizeSafeUrl(
    cms.header.logoUrl,
    '/brand/nexgen-logo-horizontal.png'
  );
  const heroImgSrc = sanitizeSafeUrl(
    cms.hero.imageUrl,
    '/src/assets/images/hero_fiber_network_1797852924520.jpg'
  );

  const handleStartRegistration = (
    branchId: number | null,
    packageId?: number,
    areaNote?: string
  ) => {
    setRegPreselect({
      branchId: branchId ?? branches[0]?.id ?? 1,
      packageId: packageId ?? packages[0]?.id ?? 1,
      areaNote,
    });
    onNavigatePage('register');
  };

  const { whoWeAre, counters, whatWeAreDoing, ourProducts, availabilityChecker } =
    cms.homeSections;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 sm:gap-6 px-3 sm:px-6 py-3 sm:py-3.5">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigatePage('home');
            }}
            className="flex items-center gap-2 whitespace-nowrap shrink-0"
            aria-label={`${cms.header.companyName} Home`}
          >
            <img
              src={
                isDark && !headerLogoSrc
                  ? '/brand/nexgen-logo-horizontal-dark.png'
                  : headerLogoSrc || '/brand/nexgen-logo-horizontal.png'
              }
              alt={cms.header.companyName}
              className="h-8 sm:h-10 w-auto object-contain"
            />
          </a>

          <nav
            aria-label="Primary Navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            {visibleNavItems.map((item) => {
              const isCurrent = activePage === item.slug;
              return (
                <a
                  key={`${item.slug}-${item.label}`}
                  href={getPublicPagePath(item.slug)}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigatePage(item.slug);
                  }}
                  aria-current={isCurrent ? 'page' : undefined}
                  className={`transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b-2 ${
                    isCurrent
                      ? 'text-slate-950 font-semibold border-amber-500'
                      : 'border-transparent hover:text-slate-950'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <ThemeToggleButton variant={isDark ? 'dark' : 'light'} />
            <PWAInstallButton variant={isDark ? 'dark' : 'light'} />
            <button
              type="button"
              onClick={() => onEnterWorkspace('customer')}
              className="px-2.5 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {cms.header.customerPortalLabel}
            </button>
            <button
              type="button"
              aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
              onClick={() => setMobileNavOpen((prev) => !prev)}
              className="md:hidden p-1.5 sm:p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>
        {mobileNavOpen && (
          <nav
            aria-label="Mobile Navigation"
            className="md:hidden border-t border-slate-200 bg-white px-6 py-3 flex flex-col gap-2"
          >
            {visibleNavItems.map((item) => {
              const isCurrent = activePage === item.slug;
              return (
                <a
                  key={`${item.slug}-${item.label}`}
                  href={getPublicPagePath(item.slug)}
                  onClick={(e) => {
                    e.preventDefault();
                    setMobileNavOpen(false);
                    onNavigatePage(item.slug);
                  }}
                  className={`py-1.5 text-sm font-medium ${
                    isCurrent ? 'text-amber-700 font-semibold' : 'text-slate-700'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>
        )}
      </header>

      <NewsTickerBar
        announcements={publicAlerts}
        onSelectAnnouncement={(item) => {
          if (item.blogPostSlug && onSelectBlogSlug) {
            onSelectBlogSlug(item.blogPostSlug);
          } else {
            onNavigatePage('blog');
          }
        }}
      />

      <main className="flex-1">
        {activePage === 'home' ? (
          <>
            {/* Hero Section with Subtle Shield Palette Gradient & Operational Status Badge */}
            <section className="relative overflow-hidden bg-white">
              <div
                className="pointer-events-none absolute inset-0 opacity-60"
                style={{
                  backgroundImage:
                    'radial-gradient(circle at 86% 18%, rgba(212, 160, 23, 0.14) 0%, transparent 40%), radial-gradient(circle at 10% 80%, rgba(15, 23, 42, 0.05) 0%, transparent 38%)',
                }}
              />
              <div className="relative mx-auto max-w-7xl px-6 pt-10 pb-12 lg:pt-14 lg:pb-16">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
                  <div className="lg:col-span-6 flex flex-col justify-center">
                    {/* Eyebrow + Live Operational Status Badge */}
                    <div className="flex flex-wrap items-center gap-2.5 mb-4">
                      <span className="text-xs font-semibold tracking-wide text-slate-700">
                        {cms.header.tagline}
                      </span>
                      <span
                        aria-label={`Live operational status: ${activeBranchesCount} branches active`}
                        className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 text-amber-300 border border-amber-500/40 px-3 py-1 text-[11px] font-semibold tracking-wide shadow-xs whitespace-nowrap"
                      >
                        <Activity className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>All {activeBranchesCount} Branches Live</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-emerald-300 font-mono">
                          {cms.header.statusBadgeText}
                        </span>
                      </span>
                    </div>

                    <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-950 leading-[1.08] max-w-xl [text-wrap:balance]">
                      {cms.hero.title}
                    </h1>
                    <p className="mt-5 text-base text-slate-600 leading-relaxed max-w-lg">
                      {cms.hero.subtitle}
                    </p>

                    <div className="mt-7 flex flex-wrap items-center gap-3">
                      <a
                        href="#availability-checker"
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-slate-950 bg-amber-400 rounded-lg hover:bg-amber-300 transition-colors whitespace-nowrap"
                      >
                        {cms.hero.primaryCtaLabel}
                        <ArrowRight className="w-4 h-4" />
                      </a>
                      <a
                        href="/packages"
                        onClick={(e) => {
                          e.preventDefault();
                          onNavigatePage('packages');
                        }}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-slate-900 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200/80 transition-colors whitespace-nowrap"
                      >
                        {cms.hero.secondaryCtaLabel}
                      </a>
                    </div>
                  </div>

                  <div className="lg:col-span-6">
                    <div className="h-full min-h-[320px] rounded-2xl overflow-hidden border border-slate-200 bg-slate-900 relative shadow-sm">
                      {!heroImgFailed ? (
                        <img
                          src={heroImgSrc}
                          alt={`${cms.header.companyName} network operations center and fiber racks`}
                          referrerPolicy="no-referrer"
                          onError={() => setHeroImgFailed(true)}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-8 text-slate-300 bg-gradient-to-br from-slate-900 to-slate-800">
                          <Wifi className="w-10 h-10 text-amber-400 mb-3" />
                          <p className="font-display text-lg font-semibold">
                            {cms.header.companyName}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Smooth Golden/Slate Transition Wave */}
              <svg
                viewBox="0 0 1440 72"
                fill="none"
                preserveAspectRatio="none"
                className="w-full h-10 sm:h-14 block"
                aria-hidden="true"
              >
                <path
                  d="M0 32 C 360 76, 1080 0, 1440 44 L 1440 72 L 0 72 Z"
                  fill="#F8FAFC"
                />
                <path
                  d="M0 33 C 360 77, 1080 1, 1440 45"
                  stroke="#D4A017"
                  strokeOpacity="0.4"
                  strokeWidth="2"
                />
              </svg>
            </section>

            <PublicCustomModules
              modules={cms.customModules}
              page="home"
              placement="top"
              onNavigatePage={onNavigatePage}
            />

            {/* 1. Who We Are */}
            <section className="mx-auto max-w-7xl px-6 py-14">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
                <div className="lg:col-span-5">
                  <div className="bg-slate-950 text-white rounded-2xl p-8 relative overflow-hidden border border-slate-800 shadow-sm">
                    <svg
                      viewBox="0 0 300 180"
                      className="pointer-events-none absolute -right-10 -bottom-10 w-64 h-40 opacity-20"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M0 120 Q 75 40 150 110 T 300 80"
                        stroke="#D4A017"
                        strokeWidth="3"
                      />
                      <path
                        d="M0 145 Q 85 70 165 135 T 300 105"
                        stroke="#38BDF8"
                        strokeWidth="2"
                      />
                    </svg>
                    <img
                      src="/brand/nexgen-mark.png"
                      alt="NexGen Shield Emblem"
                      loading="lazy"
                      decoding="async"
                      className="w-12 h-12 object-contain mb-5"
                    />
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-400">
                      {whoWeAre.eyebrow}
                    </p>
                    <h2 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight">
                      {whoWeAre.cardTitle}
                    </h2>
                    <p className="mt-3 text-sm text-slate-300 leading-relaxed">
                      {whoWeAre.cardDescription}
                    </p>
                  </div>
                </div>
                <div className="lg:col-span-7 space-y-5">
                  <h3 className="font-display text-2xl font-bold text-slate-900">
                    {whoWeAre.heading}
                  </h3>
                  <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                    {whoWeAre.body}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                    {whoWeAre.pillars.map((pillar, idx) => (
                      <div key={idx} className="bg-white border border-slate-200 rounded-xl p-4">
                        <div className="font-display text-sm font-bold text-slate-900">
                          {pillar.title}
                        </div>
                        <p className="text-xs text-slate-600 mt-1">{pillar.description}</p>
                      </div>
                    ))}
                  </div>
                  <div>
                    <a
                      href="/about"
                      onClick={(e) => {
                        e.preventDefault();
                        onNavigatePage('about');
                      }}
                      className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-700 hover:text-amber-800"
                    >
                      {whoWeAre.ctaLabel} <ArrowRight className="w-4 h-4" />
                    </a>
                  </div>
                </div>
              </div>
            </section>

            {/* 2. Counters (Wave-Framed Navy Banner) */}
            <section className="relative bg-slate-950 text-white overflow-hidden">
              <svg
                viewBox="0 0 1440 52"
                fill="none"
                preserveAspectRatio="none"
                className="w-full h-8 sm:h-11 block"
                aria-hidden="true"
              >
                <path d="M0 0 L 1440 0 L 1440 28 C 1020 58, 420 6, 0 36 Z" fill="#F8FAFC" />
                <path
                  d="M0 36 C 420 6, 1020 58, 1440 28"
                  stroke="#D4A017"
                  strokeOpacity="0.6"
                  strokeWidth="2"
                />
              </svg>

              <div className="mx-auto max-w-7xl px-6 py-10 sm:py-12">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-8">
                  <div>
                    <div className="font-mono text-3xl sm:text-4xl font-bold text-amber-400 tabular-nums">
                      {activeBranchesCount}
                    </div>
                    <div className="text-xs sm:text-sm text-slate-300 mt-1.5 font-medium">
                      {counters.branchCountLabel}
                    </div>
                  </div>
                  <div>
                    <div className="font-mono text-3xl sm:text-4xl font-bold text-white tabular-nums">
                      {totalPremisesCovered.toLocaleString()}+
                    </div>
                    <div className="text-xs sm:text-sm text-slate-300 mt-1.5 font-medium">
                      {counters.premisesCountLabel}
                    </div>
                  </div>
                  {counters.customStats.map((stat, idx) => (
                    <div key={idx}>
                      <div
                        className={`font-mono text-3xl sm:text-4xl font-bold tabular-nums ${
                          stat.accent === 'light' ? 'text-white' : 'text-amber-400'
                        }`}
                      >
                        {stat.value}
                      </div>
                      <div className="text-xs sm:text-sm text-slate-300 mt-1.5 font-medium">
                        {stat.label}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <svg
                viewBox="0 0 1440 52"
                fill="none"
                preserveAspectRatio="none"
                className="w-full h-8 sm:h-11 block"
                aria-hidden="true"
              >
                <path d="M0 24 C 380 56, 1060 4, 1440 34 L 1440 52 L 0 52 Z" fill="#F8FAFC" />
                <path
                  d="M0 24 C 380 56, 1060 4, 1440 34"
                  stroke="#D4A017"
                  strokeOpacity="0.6"
                  strokeWidth="2"
                />
              </svg>
            </section>

            {/* 3. What We Are Doing */}
            <section className="mx-auto max-w-7xl px-6 py-14">
              <div className="max-w-2xl mb-10">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-700">
                  {whatWeAreDoing.eyebrow}
                </p>
                <h2 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
                  {whatWeAreDoing.heading}
                </h2>
                <p className="mt-2 text-sm text-slate-600">{whatWeAreDoing.subheading}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {whatWeAreDoing.pillars.map((pillar, idx) => {
                  const Icon = DOING_ICONS[pillar.iconKey] ?? Network;
                  return (
                    <div
                      key={idx}
                      className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3"
                    >
                      <div className="w-10 h-10 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center">
                        <Icon className="w-5 h-5" />
                      </div>
                      <h3 className="font-display text-base font-bold text-slate-900">
                        {pillar.title}
                      </h3>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        {pillar.description}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 4. Our Products */}
            <section className="bg-white border-t border-b border-slate-200 py-14">
              <div className="mx-auto max-w-7xl px-6">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-9">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-700">
                      {ourProducts.eyebrow}
                    </p>
                    <h2 className="mt-1.5 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
                      {ourProducts.heading}
                    </h2>
                  </div>
                  <a
                    href="/services"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigatePage('services');
                    }}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900 hover:text-amber-700 whitespace-nowrap shrink-0"
                  >
                    {ourProducts.ctaLabel} <ArrowRight className="w-4 h-4" />
                  </a>
                </div>

                <div
                  className={`grid grid-cols-1 md:grid-cols-2 ${
                    ourProducts.cards.length >= 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
                  } gap-6`}
                >
                  {ourProducts.cards.map((card, idx) => {
                    const Icon = PRODUCT_ICONS[card.iconKey] ?? Wifi;
                    const dark = card.darkTheme;
                    return (
                      <div
                        key={idx}
                        className={`${
                          dark
                            ? 'bg-slate-900 text-white border-slate-800'
                            : 'bg-slate-50 text-slate-900 border-slate-200'
                        } border rounded-2xl p-6 flex flex-col justify-between`}
                      >
                        <div>
                          <Icon
                            className={`w-6 h-6 mb-3 ${dark ? 'text-amber-400' : 'text-amber-600'}`}
                          />
                          <h3 className="font-display text-lg font-bold">{card.title}</h3>
                          <p
                            className={`mt-2 text-sm leading-relaxed ${
                              dark ? 'text-slate-300' : 'text-slate-600'
                            }`}
                          >
                            {card.description}
                          </p>
                        </div>
                        <a
                          href={getPublicPagePath(card.linkSlug)}
                          onClick={(e) => {
                            e.preventDefault();
                            onNavigatePage(card.linkSlug);
                          }}
                          className={`mt-6 inline-flex items-center gap-1.5 text-xs font-semibold ${
                            dark
                              ? 'text-amber-400 hover:text-amber-300'
                              : 'text-slate-900 hover:text-amber-700'
                          }`}
                        >
                          {card.linkLabel} <ArrowRight className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* 4b. Our Regional Branches */}
            {branches.length > 0 && (
              <section className="mx-auto max-w-7xl px-6 pt-14 pb-4">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-700">
                      Regional Network
                    </p>
                    <h2 className="mt-1.5 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
                      Our Branches &amp; Local Services
                    </h2>
                    <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
                      Each branch operates independently under Central HQ with dedicated packages, local fiber support, and regional billing offices.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {branches.map((b) => (
                    <div
                      key={b.id}
                      className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between gap-4 hover:border-amber-400 transition-colors"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-blue-700">
                            <Building2 className="w-3.5 h-3.5" /> {b.city}
                          </span>
                          <span className="text-[11px] font-mono text-slate-500">{b.prefix}</span>
                        </div>
                        <h3 className="font-display text-lg font-bold text-slate-950">{b.name}</h3>
                        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                          {b.servicesSummary?.trim() ||
                            `FTTH Broadband, Business Fiber, Local Installation & Technical Support in ${b.city}.`}
                        </p>
                        <div className="text-xs font-mono text-slate-500 pt-1">{b.phone}</div>
                      </div>
                      <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onSelectBranchPage
                              ? onSelectBranchPage(b.code)
                              : onNavigatePage('packages')
                          }
                          className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 hover:text-amber-700 cursor-pointer"
                        >
                          View Branch Page &amp; Packages <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 5. City-First -> Area Coverage Checker */}
            <section id="availability-checker" className="mx-auto max-w-7xl px-6 py-14">
              <CityAvailabilityChecker
                branches={branches}
                coverageAreas={coverageAreas}
                eyebrow={availabilityChecker.eyebrow}
                title={availabilityChecker.title}
                subtitle={availabilityChecker.subtitle}
                mapHeading={availabilityChecker.mapHeading}
                onRequestConnection={(branchId, areaLabel) =>
                  handleStartRegistration(branchId, undefined, areaLabel)
                }
              />
            </section>

            <PublicCustomModules
              modules={cms.customModules}
              page="home"
              placement="middle"
              onNavigatePage={onNavigatePage}
            />

            <AdSenseUnit monetization={cms.monetization} placement="home" />

            <PublicCustomModules
              modules={cms.customModules}
              page="home"
              placement="bottom"
              onNavigatePage={onNavigatePage}
            />
          </>
        ) : (
          <>
            <PublicCustomModules
              modules={cms.customModules}
              page={activePage}
              placement="top"
              onNavigatePage={onNavigatePage}
            />
            <PublicSubpages
              page={activePage}
              cms={cms}
              branches={branches}
              packages={packages}
              coverageAreas={coverageAreas}
              initialRegState={regPreselect}
              onNavigatePage={onNavigatePage}
              onSelectBranchPage={onSelectBranchPage}
              onStartRegistration={handleStartRegistration}
              onEnterCustomerPortal={() => onEnterWorkspace('customer')}
              onRegistered={onRegistered}
              initialJobSlug={initialJobSlug}
              onSelectJobSlug={onSelectJobSlug}
              initialBlogSlug={initialBlogSlug}
              onSelectBlogSlug={onSelectBlogSlug}
            />
            <AdSenseUnit
              monetization={cms.monetization}
              placement={activePage === 'packages' ? 'packages' : 'subpage'}
            />
            <PublicCustomModules
              modules={cms.customModules}
              page={activePage}
              placement="bottom"
              onNavigatePage={onNavigatePage}
            />
          </>
        )}
      </main>

      <PublicFooter
        cms={cms}
        branches={branches}
        onNavigatePage={onNavigatePage}
        onEnterCustomerPortal={() => onEnterWorkspace('customer')}
      />
    </div>
  );
};
