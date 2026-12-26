import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Briefcase,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Cpu,
  CreditCard,
  ExternalLink,
  FileCheck2,
  Globe,
  HardDrive,
  HeartHandshake,
  Lock,
  Mail,
  MapPin,
  Network,
  Phone,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wifi,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { filterPackagesForBranch, formatCurrencyPKR } from '../shared/ispRules';
import type { PublicPageSlug } from '../shared/publicRoutes';
import { getDefaultPackageMeta, sanitizeSafeUrl } from '../shared/siteCms';
import type { Branch, CoverageArea, Package, SiteCmsConfig } from '../shared/types';
import { CityAvailabilityChecker } from './CityAvailabilityChecker';
import { FiberCoverageMap } from './FiberCoverageMap';
import { NcrApplicationForm } from './NcrApplicationForm';

interface PublicSubpagesProps {
  page: Exclude<PublicPageSlug, 'home'>;
  cms: SiteCmsConfig;
  branches: Branch[];
  packages: Package[];
  coverageAreas: CoverageArea[];
  initialRegState: {
    branchId: number;
    packageId: number;
    areaNote?: string;
  };
  onNavigatePage: (slug: PublicPageSlug) => void;
  onSelectBranchPage?: (branchCode: string) => void;
  onStartRegistration: (branchId: number | null, packageId?: number, areaNote?: string) => void;
  onEnterCustomerPortal: () => void;
  onRegistered: () => Promise<void>;
}

const SubpageHeader: React.FC<{
  eyebrow: string;
  title: string;
  description: string;
  onBackHome: () => void;
}> = ({ eyebrow, title, description, onBackHome }) => (
  <section className="relative overflow-hidden bg-slate-950 text-white">
    <div
      className="pointer-events-none absolute inset-0 opacity-20"
      style={{
        backgroundImage:
          'radial-gradient(circle at 80% 20%, #D4A017 0%, transparent 42%), radial-gradient(circle at 15% 85%, #1D4ED8 0%, transparent 40%)',
      }}
    />
    <div className="relative mx-auto max-w-7xl px-6 pt-10 pb-14">
      <button
        type="button"
        onClick={onBackHome}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300 hover:text-amber-200 mb-5 cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to Company Overview
      </button>
      <div className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-400">
        {eyebrow}
      </div>
      <h1 className="mt-2 font-display text-3xl sm:text-4xl font-bold tracking-tight max-w-3xl">
        {title}
      </h1>
      <p className="mt-3 text-sm sm:text-base text-slate-300 max-w-2xl leading-relaxed">
        {description}
      </p>
    </div>
    <svg
      viewBox="0 0 1440 54"
      fill="none"
      preserveAspectRatio="none"
      className="w-full h-9 sm:h-12 block"
      aria-hidden="true"
    >
      <path d="M0 16 C 420 58, 1020 2, 1440 34 L 1440 54 L 0 54 Z" fill="#F8FAFC" />
      <path
        d="M0 17 C 420 59, 1020 3, 1440 35"
        stroke="#D4A017"
        strokeOpacity="0.55"
        strokeWidth="2"
      />
    </svg>
  </section>
);

const SERVICE_ICONS = [Server, Globe, Code2, Cpu, Wifi, HardDrive, Network, ShieldCheck];

export const PublicSubpages: React.FC<PublicSubpagesProps> = ({
  page,
  cms,
  branches,
  packages,
  coverageAreas,
  initialRegState,
  onNavigatePage,
  onSelectBranchPage,
  onStartRegistration,
  onEnterCustomerPortal,
  onRegistered,
}) => {
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [fieldImgFailed, setFieldImgFailed] = useState(false);
  const [selectedPkgBranchId, setSelectedPkgBranchId] = useState<string>('all');

  const [regForm, setRegForm] = useState({
    name: '',
    phone: '',
    email: '',
    cnic: '',
    address: initialRegState.areaNote ?? '',
    password: '',
    branchId: initialRegState.branchId || branches[0]?.id || 1,
    packageId: initialRegState.packageId || packages[0]?.id || 1,
  });
  const [submitting, setSubmitting] = useState(false);
  const [regSuccess, setRegSuccess] = useState<string | null>(null);
  const [regError, setRegError] = useState<string | null>(null);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);
    setRegSuccess(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ customer: { customerCode: string } }>(
        '/api/auth/register',
        {
          method: 'POST',
          body: JSON.stringify(regForm),
        }
      );
      setRegSuccess(
        `Application submitted for branch approval. Provisional Customer ID: ${res.customer.customerCode}.`
      );
      setRegForm((prev) => ({
        ...prev,
        name: '',
        phone: '',
        email: '',
        cnic: '',
        address: '',
        password: '',
      }));
      await onRegistered();
    } catch (err) {
      setRegError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (page === 'coverage') {
    const c = cms.subpages.coverage;
    const avail = cms.homeSections.availabilityChecker;
    return (
      <div>
        <SubpageHeader
          eyebrow={c.eyebrow}
          title={c.title}
          description={c.description}
          onBackHome={() => onNavigatePage('home')}
        />
        <section className="mx-auto max-w-7xl px-6 py-12 space-y-10">
          <CityAvailabilityChecker
            branches={branches}
            coverageAreas={coverageAreas}
            eyebrow={avail.eyebrow}
            title={avail.title}
            subtitle={avail.subtitle}
            mapHeading={avail.mapHeading}
            onRequestConnection={(branchId, areaLabel) =>
              onStartRegistration(branchId, undefined, areaLabel)
            }
          />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {branches.map((branch) => {
              const branchAreas = coverageAreas.filter((a) => a.branchId === branch.id);
              const totalHomes = branchAreas.reduce((sum, a) => sum + a.householdsCovered, 0);
              return (
                <div
                  key={branch.id}
                  className="bg-white border border-slate-200 rounded-xl p-6 space-y-3"
                >
                  <div className="text-xs font-mono text-amber-700 font-semibold">
                    {branch.prefix} · {branch.city}
                  </div>
                  <h2 className="font-display text-lg font-bold text-slate-900">{branch.name}</h2>
                  <p className="text-sm text-slate-600">{branch.address}</p>
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-mono text-slate-600 tabular-nums">
                    <span>{branchAreas.length} Optical Zones</span>
                    <span>{totalHomes.toLocaleString()} Premises</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    );
  }

  if (page === 'packages') {
    const pCms = cms.subpages.packages;
    const isDomestic = (pkg: Package) =>
      pkg.category === 'domestic' ||
      (!pkg.category && pkg.name.toLowerCase().includes('diamond'));
    const isBusiness = (pkg: Package) =>
      pkg.category === 'business' ||
      (!pkg.category && !pkg.name.toLowerCase().includes('diamond'));

    const chosenBranchId =
      selectedPkgBranchId === 'all' ? null : Number(selectedPkgBranchId) || null;
    const chosenBranch = chosenBranchId
      ? branches.find((b) => b.id === chosenBranchId)
      : undefined;
    const { packages: scopedPkgs, usingGlobalFallback } = filterPackagesForBranch(
      packages,
      chosenBranchId,
      { includeGlobalFallback: Boolean(chosenBranchId) }
    );

    const domesticPackages = scopedPkgs
      .filter((p) => isDomestic(p))
      .sort((a, b) => a.speedMbps - b.speedMbps || a.price - b.price);
    const businessPackages = scopedPkgs
      .filter((p) => isBusiness(p))
      .sort((a, b) => a.speedMbps - b.speedMbps || a.price - b.price);

    const renderCardTier = (
      heading: string,
      subtitle: string,
      otcNote: string,
      list: Package[],
      accent: 'domestic' | 'business'
    ) => {
      const isBiz = accent === 'business';
      return (
        <div className="space-y-5">
          <div
            className={`rounded-2xl px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border ${
              isBiz
                ? 'bg-slate-950 text-white border-slate-800'
                : 'bg-white text-slate-900 border-slate-200 border-l-4 border-l-amber-500'
            }`}
          >
            <div>
              <div
                className={`text-[11px] font-semibold uppercase tracking-[0.16em] ${
                  isBiz ? 'text-amber-400' : 'text-amber-700'
                }`}
              >
                {isBiz ? 'Commercial & Office Tier' : 'Home & Residential Tier'}
              </div>
              <h2
                className={`font-display text-2xl font-bold mt-0.5 ${
                  isBiz ? 'text-white' : 'text-slate-950'
                }`}
              >
                {heading}
              </h2>
              <p className={`text-xs sm:text-sm mt-1 ${isBiz ? 'text-slate-300' : 'text-slate-600'}`}>
                {subtitle}
              </p>
            </div>
            <span
              className={`text-xs font-mono uppercase tracking-wider px-3 py-1.5 rounded-lg whitespace-nowrap shrink-0 self-start sm:self-center ${
                isBiz
                  ? 'bg-white/10 text-amber-300 border border-white/15'
                  : 'bg-amber-50 text-amber-900 border border-amber-200'
              }`}
            >
              {list.length} {list.length === 1 ? 'Plan' : 'Plans'}
            </span>
          </div>

          {list.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl px-6 py-10 text-sm text-slate-500 text-center">
              No active packages configured in this tier.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {list.map((pkg) => {
                const defaults = getDefaultPackageMeta(accent, pkg.speedMbps);
                const description = (pkg.description ?? '').trim() || defaults.description;
                const features =
                  Array.isArray(pkg.features) && pkg.features.length > 0
                    ? pkg.features
                    : defaults.features;

                return (
                  <article
                    key={pkg.id}
                    className={`rounded-2xl border overflow-hidden flex flex-col justify-between transition-all hover:shadow-md ${
                      isBiz
                        ? 'bg-white border-slate-300 hover:border-slate-900'
                        : 'bg-white border-slate-200 hover:border-amber-400'
                    }`}
                  >
                    <div>
                      <div
                        className={`px-5 py-4 flex items-start justify-between gap-3 border-b ${
                          isBiz
                            ? 'bg-slate-900 text-white border-slate-800'
                            : 'bg-slate-50 text-slate-900 border-slate-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <div
                            className={`text-[10px] font-semibold uppercase tracking-[0.14em] ${
                              isBiz ? 'text-amber-400' : 'text-amber-700'
                            }`}
                          >
                            {isBiz ? 'Business Fiber' : 'Domestic Fiber'}
                          </div>
                          <h3 className="font-display text-lg font-bold mt-0.5 truncate">
                            {pkg.name}
                          </h3>
                        </div>
                        <div
                          className={`px-2.5 py-1 rounded-lg font-mono text-xs font-bold whitespace-nowrap shrink-0 ${
                            isBiz
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-slate-900 text-amber-300'
                          }`}
                        >
                          {pkg.speedMbps} Mbps
                        </div>
                      </div>

                      <div className="p-5 space-y-4">
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-mono text-3xl font-bold text-slate-950 tabular-nums">
                            {formatCurrencyPKR(pkg.price)}
                          </span>
                          <span className="text-xs font-medium text-slate-500">
                            / {pCms.priceUnitLabel.replace(/^PKR\s*\/\s*/i, '')} *
                          </span>
                        </div>

                        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed min-h-[40px]">
                          {description}
                        </p>

                        <ul className="space-y-2 pt-3 border-t border-slate-100">
                          <li className="flex items-center gap-2 text-xs text-slate-700 font-medium">
                            <CheckCircle2
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isBiz ? 'text-slate-900' : 'text-amber-600'
                              }`}
                            />
                            <span>
                              {pkg.dataCapGb ? `${pkg.dataCapGb} GB Data` : 'Unlimited Data'} ·{' '}
                              {pkg.validityDays} Days Validity
                            </span>
                          </li>
                          {features
                            .filter(
                              (feat) =>
                                pkg.dataCapGb ||
                                feat.trim().toLowerCase() !== 'unlimited data'
                            )
                            .map((feat, fIdx) => (
                            <li
                              key={fIdx}
                              className="flex items-center gap-2 text-xs text-slate-700 font-medium"
                            >
                              <CheckCircle2
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isBiz ? 'text-slate-900' : 'text-amber-600'
                                }`}
                              />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="px-5 pb-5">
                      <button
                        type="button"
                        onClick={() => onStartRegistration(pkg.branchId ?? chosenBranchId, pkg.id)}
                        className={`w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                          isBiz
                            ? 'bg-slate-950 text-white hover:bg-slate-800'
                            : 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                        }`}
                      >
                        {pCms.cardCtaLabel || 'Request Connection'}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {otcNote.trim() && (
            <p className="text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-xl px-4 py-2.5">
              {otcNote}
            </p>
          )}
        </div>
      );
    };

    const safeDiaEmail = (pCms.diaContactEmail || 'info@nexgentele.com').trim();

    return (
      <div>
        <SubpageHeader
          eyebrow={pCms.eyebrow}
          title={pCms.title}
          description={pCms.description}
          onBackHome={() => onNavigatePage('home')}
        />
        <section className="mx-auto max-w-7xl px-6 py-12 space-y-12">
          {/* Branch Package Filter */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Select Branch to View Branch-Specific Packages
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                {chosenBranch
                  ? usingGlobalFallback
                    ? `${chosenBranch.name} currently shows standard HQ plans.`
                    : `Showing packages configured for ${chosenBranch.name} (${chosenBranch.city}).`
                  : 'Showing all active NexGen packages across branches.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Filter Packages by Branch"
                value={selectedPkgBranchId}
                onChange={(e) => setSelectedPkgBranchId(e.target.value)}
                className="px-3.5 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white text-slate-900"
              >
                <option value="all">All Branches / HQ Plans</option>
                {branches.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.name} — {b.city}
                  </option>
                ))}
              </select>
              {chosenBranch && onSelectBranchPage && (
                <button
                  type="button"
                  onClick={() => onSelectBranchPage(chosenBranch.code)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  Open {chosenBranch.code} Page <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {renderCardTier(
            pCms.domesticHeading,
            pCms.domesticSubtitle,
            pCms.domesticOtcNote || '* OTC will be charged accordingly.',
            domesticPackages,
            'domestic'
          )}

          {renderCardTier(
            pCms.businessHeading,
            pCms.businessSubtitle,
            pCms.businessOtcNote || '* OTC will be charged accordingly.',
            businessPackages,
            'business'
          )}

          {/* Dedicated Bandwidth (DIA) Inquiry Banner */}
          <div className="bg-slate-950 text-white border border-amber-500/30 rounded-2xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6 shadow-sm">
            <div className="space-y-2 max-w-2xl">
              <div className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-400">
                Enterprise Dedicated Access
              </div>
              <h2 className="font-display text-2xl font-bold">{pCms.diaTitle}</h2>
              <p className="text-sm text-slate-300 leading-relaxed">{pCms.diaDescription}</p>
            </div>
            <div className="flex flex-col sm:flex-row md:flex-col items-start md:items-end gap-2 shrink-0">
              <a
                href={`mailto:${safeDiaEmail}?subject=Dedicated%20Bandwidth%20(DIA)%20Inquiry`}
                className="inline-flex items-center gap-2 px-5 py-3 text-xs sm:text-sm font-semibold text-slate-950 bg-amber-400 rounded-lg hover:bg-amber-300 transition-colors whitespace-nowrap"
              >
                <Mail className="w-4 h-4" />
                {pCms.diaButtonLabel}
              </a>
              <span className="text-xs font-mono text-amber-300">{safeDiaEmail}</span>
            </div>
          </div>
        </section>
      </div>
    );
  }

  if (page === 'register') {
    const r = cms.subpages.register;
    const safeEmbedUrl = sanitizeSafeUrl(r.externalEmbedUrl, 'https://ncr.nexgentele.com');

    return (
      <div>
        <SubpageHeader
          eyebrow={r.eyebrow}
          title={r.title}
          description={r.description}
          onBackHome={() => onNavigatePage('home')}
        />
        <section className="mx-auto max-w-5xl px-6 py-10 sm:py-12 space-y-8">
          <NcrApplicationForm
            branches={branches}
            packages={packages}
            initialBranchId={initialRegState.branchId}
            initialPackageId={initialRegState.packageId}
            initialAreaNote={initialRegState.areaNote}
            onNavigateTerms={() => onNavigatePage('terms')}
          />

          {r.enableExternalEmbed && safeEmbedUrl && (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
              <div className="px-6 py-4 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="font-display text-base sm:text-lg font-bold">{r.embedTitle}</h2>
                  <p className="text-xs text-slate-300 mt-0.5">{r.embedDescription}</p>
                </div>
                <a
                  href={safeEmbedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-amber-400 rounded-lg hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
                >
                  Open Form in New Tab
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
              <iframe
                src={safeEmbedUrl}
                title={r.embedTitle}
                style={{ height: `${r.embedHeightPx || 760}px` }}
                className="w-full border-0 bg-white"
                sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            </div>
          )}

          {r.showLocalRegistrationForm && (
            <details className="bg-white border border-slate-200 rounded-2xl shadow-sm group overflow-hidden">
              <summary className="px-6 py-4 cursor-pointer select-none flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors list-none">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900">
                    {r.localFormHeading}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Optional: Create a quick Customer Portal login account directly in your branch queue.
                  </p>
                </div>
                <ChevronDown className="w-4 h-4 text-slate-500 transition-transform group-open:rotate-180 shrink-0" />
              </summary>
              <form
                onSubmit={handleRegister}
                className="px-6 pb-6 pt-4 border-t border-slate-100 space-y-5"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="reg-name" className="block text-xs font-medium text-slate-700 mb-1">
                      Full Name / Organization
                    </label>
                    <input
                      id="reg-name"
                      required
                      type="text"
                      value={regForm.name}
                      onChange={(e) => setRegForm({ ...regForm, name: e.target.value })}
                      placeholder="e.g. Bilal Tariq"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-phone" className="block text-xs font-medium text-slate-700 mb-1">
                      Mobile / WhatsApp Number
                    </label>
                    <input
                      id="reg-phone"
                      required
                      type="tel"
                      value={regForm.phone}
                      onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })}
                      placeholder="+92 301 0000000"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-email" className="block text-xs font-medium text-slate-700 mb-1">
                      Email Address
                    </label>
                    <input
                      id="reg-email"
                      required
                      type="email"
                      value={regForm.email}
                      onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                      placeholder="name@example.com"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-cnic" className="block text-xs font-medium text-slate-700 mb-1">
                      CNIC Number
                    </label>
                    <input
                      id="reg-cnic"
                      type="text"
                      value={regForm.cnic}
                      onChange={(e) => setRegForm({ ...regForm, cnic: e.target.value })}
                      placeholder="38403-0000000-0"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-branch" className="block text-xs font-medium text-slate-700 mb-1">
                      Nearest Branch
                    </label>
                    <select
                      id="reg-branch"
                      value={regForm.branchId}
                      onChange={(e) => setRegForm({ ...regForm, branchId: Number(e.target.value) })}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    >
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.prefix})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="reg-package" className="block text-xs font-medium text-slate-700 mb-1">
                      Preferred Package
                    </label>
                    <select
                      id="reg-package"
                      value={regForm.packageId}
                      onChange={(e) => setRegForm({ ...regForm, packageId: Number(e.target.value) })}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    >
                      {packages.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} — {formatCurrencyPKR(p.price)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="reg-address" className="block text-xs font-medium text-slate-700 mb-1">
                      Installation Street Address
                    </label>
                    <input
                      id="reg-address"
                      required
                      type="text"
                      value={regForm.address}
                      onChange={(e) => setRegForm({ ...regForm, address: e.target.value })}
                      placeholder="House, Street, Area / Block"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-password" className="block text-xs font-medium text-slate-700 mb-1">
                      Portal Password (min 8 chars)
                    </label>
                    <input
                      id="reg-password"
                      required
                      minLength={8}
                      type="password"
                      value={regForm.password}
                      onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                      placeholder="Create Customer Portal password"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                </div>

                {regError && (
                  <div className="p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
                    {regError}
                  </div>
                )}
                {regSuccess && (
                  <div className="p-3 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
                    {regSuccess}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={onEnterCustomerPortal}
                    className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Already registered? Log in to Customer Portal
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-6 py-2.5 text-sm font-semibold text-slate-950 bg-amber-400 rounded-lg hover:bg-amber-300 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {submitting ? 'Submitting...' : 'Submit Portal Account Request'}
                  </button>
                </div>
              </form>
            </details>
          )}
        </section>
      </div>
    );
  }

  if (page === 'contact') {
    const c = cms.subpages.contact;
    const fieldImgSrc = sanitizeSafeUrl(
      c.fieldImageUrl,
      '/src/assets/images/fiber_field_ops_1797852925389.jpg'
    );
    return (
      <div>
        <SubpageHeader
          eyebrow={c.eyebrow}
          title={c.title}
          description={c.description}
          onBackHome={() => onNavigatePage('home')}
        />
        <section className="mx-auto max-w-7xl px-6 py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-2xl overflow-hidden border border-slate-200 aspect-[4/3] bg-slate-200">
              {!fieldImgFailed ? (
                <img
                  src={fieldImgSrc}
                  alt="NexGen field engineer inspecting an optical fiber enclosure"
                  referrerPolicy="no-referrer"
                  onError={() => setFieldImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-slate-500">
                  <ShieldCheck className="w-8 h-8" />
                </div>
              )}
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
              <h2 className="font-display text-base font-bold text-slate-900">{c.nocTitle}</h2>
              <p className="text-sm text-slate-600">{c.nocDescription}</p>
              <button
                type="button"
                onClick={onEnterCustomerPortal}
                className="mt-2 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Open Customer Portal
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {(() => {
              const visibleSocials = cms.footer.socialLinks.filter((s) => s.enabled);
              if (visibleSocials.length === 0) return null;
              return (
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div>
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      Connect With Us
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Official channels managed from the Website CMS.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    {visibleSocials.map((soc) => {
                      const safeUrl = sanitizeSafeUrl(soc.url, '');
                      const isExternal =
                        safeUrl.startsWith('https://') || safeUrl.startsWith('http://');
                      return (
                        <a
                          key={soc.id}
                          href={safeUrl || '#'}
                          target={isExternal ? '_blank' : undefined}
                          rel={isExternal ? 'noopener noreferrer' : undefined}
                          onClick={!safeUrl ? (e) => e.preventDefault() : undefined}
                          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-900 hover:text-white hover:border-slate-900 text-xs font-semibold text-slate-800 transition-colors"
                        >
                          <span className="w-6 h-6 rounded-full bg-slate-900 text-amber-300 flex items-center justify-center text-[10px] font-bold">
                            {soc.badgeText}
                          </span>
                          <span>{soc.label.replace(/^NexGen on\s+/i, '')}</span>
                        </a>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>

          <div className="lg:col-span-7 space-y-4">
            {branches.map((branch) => {
              const waHref = sanitizeSafeUrl(branch.socialLinks.whatsappClickToChat, '/register');
              return (
                <div
                  key={branch.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div>
                    <div className="text-xs font-mono text-amber-700 font-semibold">
                      Code: {branch.code} · Prefix: {branch.prefix}
                    </div>
                    <h3 className="font-display text-base font-bold text-slate-900 mt-1 flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-slate-900" />
                      {branch.name}
                    </h3>
                    <div className="mt-2 space-y-1 text-sm text-slate-600">
                      <p className="flex items-center gap-2">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        {branch.address}
                      </p>
                      <p className="flex items-center gap-2 font-mono text-xs">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        {branch.phone} · WhatsApp: {branch.whatsapp.displayPhone || branch.phone}
                      </p>
                      <p className="flex items-center gap-2 text-xs">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        {branch.email}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-start sm:items-end gap-2 shrink-0">
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap"
                    >
                      WhatsApp Branch
                    </a>
                    <span className="text-xs text-slate-500 flex items-center gap-1">
                      <Globe className="w-3 h-3" />
                      JazzCash · EasyPaisa
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
        <section className="mx-auto max-w-7xl px-6 pb-12">
          <FiberCoverageMap
            branches={branches}
            coverageAreas={coverageAreas}
            mapHeading={cms.homeSections.availabilityChecker.mapHeading}
            onRequestConnection={(branchId, areaLabel) =>
              onStartRegistration(branchId, undefined, areaLabel)
            }
            heightClassName="h-[340px]"
          />
        </section>
      </div>
    );
  }

  if (page === 'about') {
    const a = cms.subpages.about;
    const highlightIcons = [Network, HeartHandshake, Code2];
    return (
      <div>
        <SubpageHeader
          eyebrow={a.eyebrow}
          title={a.title}
          description={a.description}
          onBackHome={() => onNavigatePage('home')}
        />
        <section className="mx-auto max-w-7xl px-6 py-12 grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
            <h2 className="font-display text-2xl font-bold text-slate-900">{a.storyHeading}</h2>
            {a.storyParagraphs.map((paragraph, i) => (
              <p key={i} className="text-sm text-slate-600 leading-relaxed">
                {paragraph}
              </p>
            ))}
          </div>
          <div className="lg:col-span-5 grid grid-cols-1 gap-4">
            {a.highlights.map((item, idx) => {
              const Icon = highlightIcons[idx % highlightIcons.length];
              return (
                <div key={idx} className="bg-white border border-slate-200 rounded-xl p-6">
                  <Icon className="w-6 h-6 text-amber-600 mb-3" />
                  <h3 className="font-display text-base font-bold text-slate-900">{item.title}</h3>
                  <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{item.text}</p>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    );
  }

  if (page === 'business' || page === 'services') {
    const data = page === 'business' ? cms.subpages.business : cms.subpages.services;
    return (
      <div>
        <SubpageHeader
          eyebrow={data.eyebrow}
          title={data.title}
          description={data.description}
          onBackHome={() => onNavigatePage('home')}
        />
        <section className="mx-auto max-w-7xl px-6 py-12 space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {data.items.map((item, idx) => {
              const Icon = SERVICE_ICONS[idx % SERVICE_ICONS.length];
              return (
                <div
                  key={idx}
                  className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Icon className="w-6 h-6 text-amber-600 shrink-0" />
                    <span className="text-xs font-mono font-semibold text-slate-500 text-right">
                      {item.spec}
                    </span>
                  </div>
                  <h2 className="font-display text-lg font-bold text-slate-900">{item.title}</h2>
                  <p className="text-sm text-slate-600 leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>
          <div className="bg-slate-900 text-white rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-xl font-bold">{data.ctaTitle}</h3>
              <p className="text-sm text-slate-300 mt-1">{data.ctaSubtitle}</p>
            </div>
            <button
              type="button"
              onClick={() => onStartRegistration(branches[0]?.id ?? 1)}
              className="px-5 py-2.5 text-xs font-semibold text-slate-950 bg-amber-400 rounded-lg hover:bg-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {data.ctaButtonLabel}
            </button>
          </div>
        </section>
      </div>
    );
  }

  if (page === 'offers') {
    const o = cms.subpages.offers;
    return (
      <div>
        <SubpageHeader
          eyebrow={o.eyebrow}
          title={o.title}
          description={o.description}
          onBackHome={() => onNavigatePage('home')}
        />
        <section className="mx-auto max-w-7xl px-6 py-12 grid grid-cols-1 md:grid-cols-3 gap-6">
          {o.items.map((offer, idx) => (
            <div
              key={idx}
              className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between space-y-4"
            >
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 mb-2">
                  <Sparkles className="w-3.5 h-3.5" />
                  {offer.badge}
                </div>
                <h2 className="font-display text-lg font-bold text-slate-900">{offer.title}</h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">{offer.details}</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigatePage('register')}
                className="w-full py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Claim Offer via Sign Up
              </button>
            </div>
          ))}
        </section>
      </div>
    );
  }

  if (page === 'blog') {
    const b = cms.subpages.blog;
    return (
      <div>
        <SubpageHeader
          eyebrow={b.eyebrow}
          title={b.title}
          description={b.description}
          onBackHome={() => onNavigatePage('home')}
        />
        <section className="mx-auto max-w-5xl px-6 py-12 space-y-5">
          {b.posts.map((post, idx) => (
            <article key={idx} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-2">
              <div className="text-xs font-mono text-amber-700 font-semibold">
                {post.tag} · {post.date}
              </div>
              <h2 className="font-display text-xl font-bold text-slate-900">{post.title}</h2>
              <p className="text-sm text-slate-600 leading-relaxed">{post.summary}</p>
            </article>
          ))}
        </section>
      </div>
    );
  }

  if (page === 'careers') {
    const c = cms.subpages.careers;
    return (
      <div>
        <SubpageHeader
          eyebrow={c.eyebrow}
          title={c.title}
          description={c.description}
          onBackHome={() => onNavigatePage('home')}
        />
        <section className="mx-auto max-w-5xl px-6 py-12 space-y-4">
          {c.roles.map((role, idx) => (
            <div
              key={idx}
              className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div>
                <div className="text-xs font-mono text-amber-700 font-semibold">
                  {role.location} · {role.type}
                </div>
                <h2 className="font-display text-lg font-bold text-slate-900 mt-1 flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-slate-700" />
                  {role.title}
                </h2>
                <p className="mt-1.5 text-sm text-slate-600">{role.details}</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigatePage('contact')}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Apply at Nearest Branch
              </button>
            </div>
          ))}
        </section>
      </div>
    );
  }

  if (page === 'manuals') {
    const m = cms.subpages.manuals;
    return (
      <div>
        <SubpageHeader
          eyebrow={m.eyebrow}
          title={m.title}
          description={m.description}
          onBackHome={() => onNavigatePage('home')}
        />
        <section className="mx-auto max-w-5xl px-6 py-12 space-y-5">
          {m.guides.map((g, idx) => (
            <div key={idx} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-amber-600" />
                {g.title}
              </h2>
              <ul className="space-y-2 text-sm text-slate-600 list-disc pl-5">
                {g.steps.map((s, sIdx) => (
                  <li key={sIdx}>{s}</li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      </div>
    );
  }

  if (page === 'hardware') {
    const h = cms.subpages.hardware;
    return (
      <div>
        <SubpageHeader
          eyebrow={h.eyebrow}
          title={h.title}
          description={h.description}
          onBackHome={() => onNavigatePage('home')}
        />
        <section className="mx-auto max-w-5xl px-6 py-12">
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-900 text-white text-xs uppercase tracking-wider">
                <tr>
                  <th className="px-6 py-3.5">Equipment / Service Item</th>
                  <th className="px-6 py-3.5">Standard Charge</th>
                  <th className="px-6 py-3.5">Coverage Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {h.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    <td className="px-6 py-4 font-semibold text-slate-900">{row.item}</td>
                    <td className="px-6 py-4 font-mono text-amber-700 font-semibold tabular-nums">
                      {row.price}
                    </td>
                    <td className="px-6 py-4 text-slate-600">{row.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    );
  }

  if (page === 'payments') {
    const p = cms.subpages.payments;
    return (
      <div>
        <SubpageHeader
          eyebrow={p.eyebrow}
          title={p.title}
          description={p.description}
          onBackHome={() => onNavigatePage('home')}
        />
        <section className="mx-auto max-w-6xl px-6 py-12 grid grid-cols-1 md:grid-cols-3 gap-6">
          {p.methods.map((m, idx) => (
            <div key={idx} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <CreditCard className="w-6 h-6 text-amber-600" />
              <h2 className="font-display text-lg font-bold text-slate-900">{m.title}</h2>
              <p className="text-sm text-slate-600 leading-relaxed">{m.desc}</p>
            </div>
          ))}
        </section>
      </div>
    );
  }

  if (page === 'faqs') {
    const f = cms.subpages.faqs;
    return (
      <div>
        <SubpageHeader
          eyebrow={f.eyebrow}
          title={f.title}
          description={f.description}
          onBackHome={() => onNavigatePage('home')}
        />
        <section className="mx-auto max-w-4xl px-6 py-12 space-y-3">
          {f.items.map((faq, idx) => {
            const isOpen = openFaqIdx === idx;
            return (
              <div key={idx} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                  className="w-full px-6 py-4 text-left flex items-center justify-between gap-4 cursor-pointer"
                >
                  <span className="font-display text-sm sm:text-base font-semibold text-slate-900">
                    {faq.q}
                  </span>
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                  )}
                </button>
                {isOpen && (
                  <div className="px-6 pb-4 text-sm text-slate-600 leading-relaxed border-t border-slate-100 pt-3">
                    {faq.a}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      </div>
    );
  }

  if (page === 'security') {
    const s = cms.subpages.security;
    return (
      <div>
        <SubpageHeader
          eyebrow={s.eyebrow}
          title={s.title}
          description={s.description}
          onBackHome={() => onNavigatePage('home')}
        />
        <section className="mx-auto max-w-4xl px-6 py-12">
          <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
            <div className="flex items-center gap-2 text-amber-700 font-semibold text-sm">
              <ShieldAlert className="w-5 h-5" />
              {s.heading}
            </div>
            {s.paragraphs.map((p, idx) => (
              <p key={idx} className="text-sm text-slate-600 leading-relaxed">
                {p}
              </p>
            ))}
          </div>
        </section>
      </div>
    );
  }

  if (page === 'privacy') {
    const p = cms.subpages.privacy;
    return (
      <div>
        <SubpageHeader
          eyebrow={p.eyebrow}
          title={p.title}
          description={p.description}
          onBackHome={() => onNavigatePage('home')}
        />
        <section className="mx-auto max-w-4xl px-6 py-12">
          <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-4 text-sm text-slate-600 leading-relaxed">
            <div className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
              <Lock className="w-5 h-5 text-amber-600" />
              {p.heading}
            </div>
            {p.paragraphs.map((text, idx) => (
              <p key={idx}>{text}</p>
            ))}
            <p>
              Interactive coverage and branch office maps integrate Google Maps Platform features,
              subject to the{' '}
              <a
                href="https://maps.google.com/help/terms_maps/?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-medium text-slate-900 hover:text-amber-700"
              >
                Google Maps/Google Earth Additional Terms of Service
              </a>{' '}
              and the{' '}
              <a
                href="https://policies.google.com/privacy?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-medium text-slate-900 hover:text-amber-700"
              >
                Google Privacy Policy
              </a>
              .
            </p>
          </div>
        </section>
      </div>
    );
  }

  if (page === 'terms') {
    const t = cms.subpages.terms;
    return (
      <div>
        <SubpageHeader
          eyebrow={t.eyebrow}
          title={t.title}
          description={t.description}
          onBackHome={() => onNavigatePage('home')}
        />
        <section className="mx-auto max-w-4xl px-6 py-12">
          <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-4 text-sm text-slate-600 leading-relaxed">
            <div className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
              <FileCheck2 className="w-5 h-5 text-amber-600" />
              {t.heading}
            </div>
            {t.paragraphs.map((text, idx) => (
              <p key={idx}>{text}</p>
            ))}
          </div>
        </section>
      </div>
    );
  }

  // hse
  const hse = cms.subpages.hse;
  return (
    <div>
      <SubpageHeader
        eyebrow={hse.eyebrow}
        title={hse.title}
        description={hse.description}
        onBackHome={() => onNavigatePage('home')}
      />
      <section className="mx-auto max-w-4xl px-6 py-12">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-4 text-sm text-slate-600 leading-relaxed">
          <div className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
            <FileCheck2 className="w-5 h-5 text-amber-600" />
            {hse.heading}
          </div>
          <ul className="space-y-2 list-disc pl-5">
            {hse.bullets.map((b, idx) => (
              <li key={idx}>{b}</li>
            ))}
          </ul>
          <div className="pt-3 flex items-center gap-2 text-emerald-700 font-semibold text-xs">
            <CheckCircle2 className="w-4 h-4" />
            {hse.auditNote}
          </div>
        </div>
      </section>
    </div>
  );
};
