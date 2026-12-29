import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Globe,
  Mail,
  MapPin,
  Phone,
  Wifi,
} from 'lucide-react';
import { filterPackagesForBranch, formatCurrencyPKR } from '../shared/ispRules';
import type { PublicPageSlug } from '../shared/publicRoutes';
import type { Branch, CoverageArea, Package, PortalType, SiteCmsConfig } from '../shared/types';
import { PublicFooter } from './PublicFooter';
import { ThemeToggleButton } from './ThemeContext';

interface BranchPublicPageProps {
  branch: Branch | undefined;
  branchCode: string;
  cms: SiteCmsConfig;
  branches: Branch[];
  packages: Package[];
  coverageAreas: CoverageArea[];
  onNavigatePage: (page: PublicPageSlug) => void;
  onEnterWorkspace: (portal: PortalType, branchCode?: string) => void;
  onSelectBranchPage: (branchCode: string) => void;
  onRequestConnection?: (branchId: number, packageId?: number, areaNote?: string) => void;
}

export const BranchPublicPage: React.FC<BranchPublicPageProps> = ({
  branch,
  branchCode,
  cms,
  branches,
  packages,
  coverageAreas,
  onNavigatePage,
  onEnterWorkspace,
  onSelectBranchPage,
  onRequestConnection,
}) => {
  if (!branch) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="bg-slate-950 text-white border-b border-slate-800 px-6 py-4">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
            <img
              src="/brand/nexgen-logo-horizontal-dark.png"
              alt="NexGen Telecommunication"
              className="h-9 w-auto object-contain"
            />
            <button
              type="button"
              onClick={() => onNavigatePage('home')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Home
            </button>
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-md text-center space-y-3">
            <h1 className="font-display text-xl font-bold text-slate-900">Branch Not Found</h1>
            <p className="text-sm text-slate-600">
              No active branch matches code <span className="font-mono font-semibold">{branchCode}</span>.
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              {branches.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => onSelectBranchPage(b.code)}
                  className="px-3 py-1.5 text-xs font-semibold text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-50 cursor-pointer"
                >
                  {b.name}
                </button>
              ))}
            </div>
          </div>
        </main>
        <PublicFooter
          cms={cms}
          branches={branches}
          onNavigatePage={onNavigatePage}
          onEnterCustomerPortal={() => onEnterWorkspace('customer')}
        />
      </div>
    );
  }

  const { packages: branchPackages, usingGlobalFallback } = filterPackagesForBranch(
    packages,
    branch.id,
    { includeGlobalFallback: true }
  );
  const domesticPkgs = branchPackages.filter(
    (p) => p.category === 'domestic' || (!p.category && p.name.toLowerCase().includes('diamond'))
  );
  const businessPkgs = branchPackages.filter(
    (p) => p.category === 'business' || (!p.category && !p.name.toLowerCase().includes('diamond'))
  );
  const branchAreas = coverageAreas.filter((a) => a.branchId === branch.id);
  const servicesList = (branch.servicesSummary || '')
    .split(/[,\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-slate-950/95 backdrop-blur border-b border-slate-800 text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => onNavigatePage('home')}
            className="flex items-center gap-2.5 cursor-pointer shrink-0"
          >
            <img
              src="/brand/nexgen-logo-horizontal-dark.png"
              alt="NexGen Telecommunication"
              className="h-9 w-auto object-contain"
            />
          </button>
          <div className="flex items-center gap-2.5">
            <ThemeToggleButton variant="dark" />
            <button
              type="button"
              onClick={() => onNavigatePage('packages')}
              className="hidden sm:inline-flex px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white cursor-pointer"
            >
              All Packages
            </button>
            <button
              type="button"
              onClick={() =>
                onRequestConnection
                  ? onRequestConnection(branch.id)
                  : onNavigatePage('register')
              }
              className="px-3.5 py-2 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg cursor-pointer whitespace-nowrap"
            >
              New Connection
            </button>
            <button
              type="button"
              onClick={() => onNavigatePage('home')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Home
            </button>
          </div>
        </div>
      </header>

      {/* Branch Hero */}
      <section className="bg-slate-900 text-white py-14 px-4 sm:px-6 border-b border-slate-800">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-8 space-y-4">
            <div className="inline-flex items-center gap-2 text-xs font-mono text-amber-300">
              <Building2 className="w-4 h-4" />
              Branch Code: {branch.code} · Prefix: {branch.prefix}
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">
              {branch.name}
            </h1>
            <p className="text-slate-300 text-sm sm:text-base max-w-2xl leading-relaxed">
              {branch.servicesSummary?.trim() ||
                `Dedicated FTTH Broadband, Corporate Connectivity, and Technical Support office serving ${branch.city} and surrounding areas.`}
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() =>
                  onRequestConnection
                    ? onRequestConnection(branch.id)
                    : onNavigatePage('register')
                }
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg cursor-pointer"
              >
                Request Connection at This Branch <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onEnterWorkspace('customer', branch.code)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white border border-slate-600 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Customer Portal
              </button>
            </div>
          </div>

          <div className="lg:col-span-4 bg-slate-800/80 border border-slate-700 rounded-xl p-5 space-y-3 text-sm">
            <h2 className="font-display text-sm font-bold text-white uppercase tracking-wide">
              Branch Contact Details
            </h2>
            <div className="flex items-start gap-2.5 text-slate-200">
              <MapPin className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-white">{branch.city}</div>
                <div className="text-xs text-slate-300">{branch.address}</div>
              </div>
            </div>
            <div className="flex items-center gap-2.5 text-slate-200">
              <Phone className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="font-mono text-xs">{branch.phone}</span>
            </div>
            <div className="flex items-center gap-2.5 text-slate-200">
              <Mail className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="text-xs">{branch.email}</span>
            </div>
            <div className="flex items-center gap-2.5 text-slate-200">
              <Globe className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="text-xs">www.nexgentele.com</span>
            </div>
          </div>
        </div>
      </section>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-12 space-y-12">
        {/* Services Offered */}
        {servicesList.length > 0 && (
          <section className="space-y-4">
            <h2 className="font-display text-2xl font-bold text-slate-900">
              Services Offered by {branch.name}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {servicesList.map((service, idx) => (
                <div
                  key={`${service}-${idx}`}
                  className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3"
                >
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span className="text-sm font-medium text-slate-800">{service}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Branch-Specific Packages */}
        <section className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-bold text-slate-900">
                {usingGlobalFallback
                  ? `Standard Plans Available at ${branch.name}`
                  : `${branch.name} Internet Packages`}
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                {usingGlobalFallback
                  ? 'This branch currently offers standard HQ fiber plans. Custom branch packages appear here once added.'
                  : `Dedicated pricing and speed tiers configured specifically for ${branch.city}.`}
              </p>
            </div>
            <span className="text-xs font-medium text-slate-500">
              * OTC will be charged accordingly.
            </span>
          </div>

          {branchPackages.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
              No active packages are published for this branch yet. Please contact {branch.phone} for rates.
            </div>
          ) : (
            <div className="space-y-8">
              {domesticPkgs.length > 0 && (
                <div className="space-y-3">
                  <h3 className="font-display text-lg font-bold text-slate-900">Domestic Plans</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {domesticPkgs.map((pkg) => (
                      <div
                        key={pkg.id}
                        className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-blue-400 transition-colors"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display text-base font-bold text-slate-900">
                              {pkg.name}
                            </span>
                            <span className="font-mono text-xs font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded">
                              {pkg.speedMbps} Mbps
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 mt-2">
                            {pkg.description || 'Stable fiber speed, low ping, and unlimited monthly browsing.'}
                          </p>
                        </div>
                        <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                          <div>
                            <div className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                              {formatCurrencyPKR(pkg.price)}
                            </div>
                            <div className="text-[11px] text-slate-500">per {pkg.validityDays} days *</div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onRequestConnection
                                ? onRequestConnection(pkg.branchId ?? branch.id, pkg.id)
                                : onNavigatePage('register')
                            }
                            className="px-3.5 py-2 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg cursor-pointer"
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {businessPkgs.length > 0 && (
                <div className="space-y-3">
                  <h3 className="font-display text-lg font-bold text-slate-900">Business &amp; Dedicated Plans</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {businessPkgs.map((pkg) => (
                      <div
                        key={pkg.id}
                        className="bg-slate-900 text-white border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display text-base font-bold">{pkg.name}</span>
                            <span className="font-mono text-xs font-semibold text-amber-300 bg-slate-800 px-2 py-0.5 rounded">
                              {pkg.speedMbps} Mbps
                            </span>
                          </div>
                          <p className="text-xs text-slate-300 mt-2">
                            {pkg.description || 'Guaranteed bandwidth, priority NOC support, and business-grade uptime.'}
                          </p>
                        </div>
                        <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
                          <div>
                            <div className="font-mono text-lg font-bold text-amber-300 tabular-nums">
                              {formatCurrencyPKR(pkg.price)}
                            </div>
                            <div className="text-[11px] text-slate-400">per {pkg.validityDays} days *</div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onRequestConnection
                                ? onRequestConnection(pkg.branchId ?? branch.id, pkg.id)
                                : onNavigatePage('register')
                            }
                            className="px-3.5 py-2 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg cursor-pointer"
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Branch Coverage Areas */}
        <section className="space-y-4">
          <h2 className="font-display text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Wifi className="w-5 h-5 text-blue-700" />
            Coverage Areas Served by {branch.name}
          </h2>
          {branchAreas.length === 0 ? (
            <p className="text-sm text-slate-600">
              Coverage map updates for {branch.city} are maintained inside the branch portal. Contact {branch.phone} to check street availability.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {branchAreas.map((area) => (
                <div
                  key={area.id}
                  className="bg-white border border-slate-200 rounded-xl p-4 flex items-start justify-between gap-2"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{area.areaName}</div>
                    <div className="text-xs text-slate-500 mt-0.5">{area.city}</div>
                  </div>
                  <span
                    className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded border ${
                      area.status === 'active'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {area.status.replace('_', ' ')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Other Branches Switcher */}
        {branches.length > 1 && (
          <section className="pt-6 border-t border-slate-200 space-y-3">
            <h2 className="font-display text-base font-bold text-slate-900">Explore Other Branches</h2>
            <div className="flex flex-wrap gap-2">
              {branches
                .filter((b) => b.id !== branch.id)
                .map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onSelectBranchPage(b.code)}
                    className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:border-blue-600 hover:text-blue-700 cursor-pointer"
                  >
                    {b.name} · {b.city}
                  </button>
                ))}
            </div>
          </section>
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
