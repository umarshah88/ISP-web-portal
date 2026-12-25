import React from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { parsePublicPageFromPath, type PublicPageSlug } from '../shared/publicRoutes';
import { sanitizeSafeUrl } from '../shared/siteCms';
import type { SiteCmsCustomModule, SiteCmsModulePlacement, SiteCmsPageSlug } from '../shared/types';

interface PublicCustomModulesProps {
  modules?: SiteCmsCustomModule[];
  page: SiteCmsPageSlug;
  placement: SiteCmsModulePlacement;
  onNavigatePage: (slug: PublicPageSlug) => void;
}

const themeClasses = (theme: SiteCmsCustomModule['theme']) => {
  if (theme === 'dark') {
    return {
      wrapper: 'bg-slate-950 text-white border-slate-800',
      eyebrow: 'text-amber-400',
      heading: 'text-white',
      desc: 'text-slate-300',
      body: 'text-slate-300',
      card: 'bg-slate-900/90 border-slate-800 text-white',
      cardSub: 'text-amber-300',
      cardDesc: 'text-slate-300',
      cta: 'bg-amber-400 text-slate-950 hover:bg-amber-300',
      icon: 'text-amber-400',
    };
  }
  if (theme === 'amber') {
    return {
      wrapper: 'bg-amber-50 text-slate-950 border-amber-200',
      eyebrow: 'text-amber-800',
      heading: 'text-slate-950',
      desc: 'text-slate-700',
      body: 'text-slate-700',
      card: 'bg-white border-amber-200 text-slate-900',
      cardSub: 'text-amber-700',
      cardDesc: 'text-slate-600',
      cta: 'bg-slate-950 text-white hover:bg-slate-800',
      icon: 'text-amber-600',
    };
  }
  return {
    wrapper: 'bg-white text-slate-900 border-slate-200',
    eyebrow: 'text-amber-700',
    heading: 'text-slate-950',
    desc: 'text-slate-600',
    body: 'text-slate-600',
    card: 'bg-slate-50 border-slate-200 text-slate-900',
    cardSub: 'text-amber-700',
    cardDesc: 'text-slate-600',
    cta: 'bg-slate-950 text-white hover:bg-slate-800',
    icon: 'text-amber-600',
  };
};

export const PublicCustomModules: React.FC<PublicCustomModulesProps> = ({
  modules,
  page,
  placement,
  onNavigatePage,
}) => {
  const matched = (modules ?? [])
    .filter(
      (m) =>
        m.enabled &&
        m.placement === placement &&
        (m.targetPage === page || (m.targetPage === 'all_subpages' && page !== 'home'))
    )
    .sort((a, b) => a.order - b.order);

  if (matched.length === 0) return null;

  const renderCta = (mod: SiteCmsCustomModule, cls: string) => {
    const label = mod.ctaLabel.trim();
    const safeUrl = sanitizeSafeUrl(mod.ctaUrl, '');
    if (!label || !safeUrl) return null;
    const isInternal = safeUrl.startsWith('/') && !safeUrl.startsWith('//');
    if (isInternal) {
      return (
        <a
          href={safeUrl}
          onClick={(e) => {
            e.preventDefault();
            onNavigatePage(parsePublicPageFromPath(safeUrl));
          }}
          className={`inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${cls}`}
        >
          {label} <ArrowRight className="w-3.5 h-3.5" />
        </a>
      );
    }
    return (
      <a
        href={safeUrl}
        target={safeUrl.startsWith('http') ? '_blank' : undefined}
        rel={safeUrl.startsWith('http') ? 'noopener noreferrer' : undefined}
        className={`inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${cls}`}
      >
        {label} <ArrowRight className="w-3.5 h-3.5" />
      </a>
    );
  };

  return (
    <div className="mx-auto max-w-7xl px-6 py-6 space-y-6">
      {matched.map((mod) => {
        const t = themeClasses(mod.theme);
        if (mod.layout === 'banner' || mod.layout === 'cta') {
          return (
            <section
              key={mod.id}
              data-cms-module={mod.id}
              className={`rounded-2xl border p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6 ${t.wrapper}`}
            >
              <div className="max-w-3xl space-y-1.5">
                {mod.eyebrow && (
                  <div className={`text-[11px] font-semibold uppercase tracking-[0.16em] ${t.eyebrow}`}>
                    {mod.eyebrow}
                  </div>
                )}
                {mod.title && (
                  <h2 className={`font-display text-2xl font-bold tracking-tight ${t.heading}`}>
                    {mod.title}
                  </h2>
                )}
                {mod.description && (
                  <p className={`text-sm leading-relaxed ${t.desc}`}>{mod.description}</p>
                )}
              </div>
              <div className="shrink-0">{renderCta(mod, t.cta)}</div>
            </section>
          );
        }

        if (mod.layout === 'rich_text') {
          const paragraphs = mod.body
            .split(/\n{2,}/)
            .map((p) => p.trim())
            .filter(Boolean);
          return (
            <section
              key={mod.id}
              data-cms-module={mod.id}
              className={`rounded-2xl border p-6 sm:p-8 space-y-4 ${t.wrapper}`}
            >
              <div className="space-y-1">
                {mod.eyebrow && (
                  <div className={`text-[11px] font-semibold uppercase tracking-[0.16em] ${t.eyebrow}`}>
                    {mod.eyebrow}
                  </div>
                )}
                {mod.title && (
                  <h2 className={`font-display text-2xl font-bold tracking-tight ${t.heading}`}>
                    {mod.title}
                  </h2>
                )}
                {mod.description && <p className={`text-sm ${t.desc}`}>{mod.description}</p>}
              </div>
              <div className={`space-y-3 text-sm leading-relaxed ${t.body}`}>
                {paragraphs.map((p, idx) => (
                  <p key={idx}>{p}</p>
                ))}
              </div>
              {renderCta(mod, t.cta)}
            </section>
          );
        }

        // cards or highlights
        return (
          <section
            key={mod.id}
            data-cms-module={mod.id}
            className={`rounded-2xl border p-6 sm:p-8 space-y-5 ${t.wrapper}`}
          >
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1 max-w-2xl">
                {mod.eyebrow && (
                  <div className={`text-[11px] font-semibold uppercase tracking-[0.16em] ${t.eyebrow}`}>
                    {mod.eyebrow}
                  </div>
                )}
                {mod.title && (
                  <h2 className={`font-display text-2xl font-bold tracking-tight ${t.heading}`}>
                    {mod.title}
                  </h2>
                )}
                {mod.description && <p className={`text-sm ${t.desc}`}>{mod.description}</p>}
              </div>
              {renderCta(mod, t.cta)}
            </div>

            {mod.items.length > 0 && (
              <div
                className={
                  mod.layout === 'highlights'
                    ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4'
                    : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4'
                }
              >
                {mod.items.map((item, idx) => (
                  <div key={idx} className={`rounded-xl border p-5 space-y-2 ${t.card}`}>
                    <div className="flex items-start gap-2">
                      {mod.layout === 'highlights' && (
                        <CheckCircle2 className={`w-4 h-4 mt-0.5 shrink-0 ${t.icon}`} />
                      )}
                      <div className="min-w-0">
                        {item.subtitle && (
                          <div className={`text-[10px] font-mono uppercase tracking-[0.12em] font-semibold ${t.cardSub}`}>
                            {item.subtitle}
                          </div>
                        )}
                        <h3 className="font-display text-base font-bold leading-snug">
                          {item.title}
                        </h3>
                      </div>
                    </div>
                    {item.description && (
                      <p className={`text-xs sm:text-sm leading-relaxed ${t.cardDesc}`}>
                        {item.description}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
};
