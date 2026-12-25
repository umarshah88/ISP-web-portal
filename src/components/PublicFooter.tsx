import React from 'react';
import { getPublicPagePath, type PublicPageSlug } from '../shared/publicRoutes';
import { formatActiveNetworkSummary, sanitizeSafeUrl } from '../shared/siteCms';
import type { Branch, SiteCmsConfig } from '../shared/types';

interface PublicFooterProps {
  cms: SiteCmsConfig;
  branches: Branch[];
  onNavigatePage: (slug: PublicPageSlug) => void;
  onEnterCustomerPortal: () => void;
}

export const PublicFooter: React.FC<PublicFooterProps> = ({
  cms,
  branches,
  onNavigatePage,
  onEnterCustomerPortal,
}) => {
  const { footer, header } = cms;
  const logoSrc = sanitizeSafeUrl(footer.logoUrl, '/brand/nexgen-logo-horizontal.png');
  const bottomRight =
    footer.bottomRightText.trim() || formatActiveNetworkSummary(branches);

  const visibleColumns = footer.columns.map((col) => ({
    ...col,
    links: col.links.filter((l) => l.enabled),
  }));

  const visibleSocials = footer.socialLinks.filter((s) => s.enabled);

  return (
    <footer className="relative bg-slate-100 text-slate-900 overflow-hidden border-t border-slate-200/80">
      {/* Smooth Architectural Wave Curve tinted with NexGen Navy & Gold */}
      <div className="relative bg-white">
        <svg
          viewBox="0 0 1440 86"
          fill="none"
          preserveAspectRatio="none"
          className="w-full h-14 sm:h-20 block"
          aria-hidden="true"
        >
          <path
            d="M0 12 C 360 66, 760 80, 1140 42 C 1275 28, 1370 16, 1440 24 L 1440 86 L 0 86 Z"
            fill="#F1F5F9"
          />
          <path
            d="M0 14 C 360 68, 760 82, 1140 44 C 1275 30, 1370 18, 1440 26"
            stroke="#D4A017"
            strokeOpacity="0.45"
            strokeWidth="2"
          />
        </svg>
      </div>

      <div className="mx-auto max-w-7xl px-6 pt-6 pb-12">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10">
          {/* Brand Bio Column */}
          <div className="lg:col-span-4 space-y-4">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigatePage('home');
              }}
              className="inline-block"
              aria-label={`${header.companyName} Home`}
            >
              <img
                src={logoSrc || '/brand/nexgen-logo-horizontal.png'}
                alt={header.companyName}
                className="h-11 w-auto object-contain"
              />
            </a>
            <p className="text-sm text-slate-600 leading-relaxed max-w-sm">
              {footer.bio}
            </p>
          </div>

          {/* CMS-driven Navigation Columns */}
          <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-8">
            {visibleColumns.map((col, colIdx) => {
              const isLast = colIdx === visibleColumns.length - 1;
              return (
                <div key={col.id} className="space-y-8">
                  <div>
                    <h3 className="font-display text-sm font-bold text-slate-950 mb-4 whitespace-nowrap">
                      {col.title}
                    </h3>
                    <ul className="space-y-2.5">
                      {col.links.map((link) => {
                        if (link.targetType === 'portal') {
                          return (
                            <li key={link.id}>
                              <a
                                href="/portal"
                                onClick={(e) => {
                                  e.preventDefault();
                                  onEnterCustomerPortal();
                                }}
                                className="text-sm text-slate-600 hover:text-slate-950 transition-colors"
                              >
                                {link.label}
                              </a>
                            </li>
                          );
                        }
                        if (link.targetType === 'external') {
                          const safeHref = sanitizeSafeUrl(link.targetValue, '#');
                          return (
                            <li key={link.id}>
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-sm text-slate-600 hover:text-slate-950 transition-colors"
                              >
                                {link.label}
                              </a>
                            </li>
                          );
                        }
                        const slug = (link.targetValue as PublicPageSlug) || 'home';
                        return (
                          <li key={link.id}>
                            <a
                              href={getPublicPagePath(slug)}
                              onClick={(e) => {
                                e.preventDefault();
                                onNavigatePage(slug);
                              }}
                              className="text-sm text-slate-600 hover:text-slate-950 transition-colors"
                            >
                              {link.label}
                            </a>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  {isLast && visibleSocials.length > 0 && (
                    <div>
                      <h3 className="font-display text-sm font-bold text-slate-950 mb-3">
                        {footer.connectTitle}
                      </h3>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {visibleSocials.map((soc) => {
                          const safeUrl = sanitizeSafeUrl(soc.url, '');
                          const isExternal =
                            safeUrl.startsWith('https://') || safeUrl.startsWith('http://');
                          return (
                            <a
                              key={soc.id}
                              href={safeUrl || '/contact'}
                              aria-label={soc.label}
                              target={isExternal ? '_blank' : undefined}
                              rel={isExternal ? 'noopener noreferrer' : undefined}
                              onClick={
                                safeUrl
                                  ? undefined
                                  : (e) => {
                                      e.preventDefault();
                                      onNavigatePage('contact');
                                    }
                              }
                              className="w-8 h-8 rounded-full bg-slate-900 text-white hover:bg-amber-600 transition-colors flex items-center justify-center text-xs font-bold shrink-0"
                            >
                              {soc.badgeText}
                            </a>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <p>{footer.copyrightText}</p>
          <p className="font-mono">{bottomRight}</p>
        </div>
      </div>
    </footer>
  );
};
