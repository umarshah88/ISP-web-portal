import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import type {
  SiteCmsConfig,
  SiteCmsFooterColumn,
  SiteCmsPageSlug,
} from '../shared/types';

import { CmsModulesTab } from './CmsModulesTab';
import { CmsMonetizationTab } from './CmsMonetizationTab';
import { CmsRevisionsTab, type CmsRevisionMeta } from './CmsRevisionsTab';

interface WebsiteCmsViewProps {
  initialCms: SiteCmsConfig;
  onCmsUpdated: (nextCms: SiteCmsConfig) => Promise<void> | void;
}

type CmsTab =
  | 'brand'
  | 'hero'
  | 'home'
  | 'packages_ncr'
  | 'subpages'
  | 'footer'
  | 'modules'
  | 'revisions'
  | 'monetization';

const PAGE_SLUGS: SiteCmsPageSlug[] = [
  'home',
  'about',
  'blog',
  'business',
  'offers',
  'coverage',
  'packages',
  'services',
  'careers',
  'contact',
  'manuals',
  'hardware',
  'payments',
  'faqs',
  'security',
  'register',
  'privacy',
  'terms',
  'hse',
];

const SUBPAGE_OPTIONS: Array<{ key: keyof SiteCmsConfig['subpages']; label: string }> = [
  { key: 'coverage', label: 'Coverage Areas (/coverage)' },
  { key: 'packages', label: 'Packages & DIA (/packages)' },
  { key: 'register', label: 'New Connection & NCR (/register)' },
  { key: 'about', label: 'About Us (/about)' },
  { key: 'business', label: 'Business & DIA (/business)' },
  { key: 'services', label: 'Services Catalogue (/services)' },
  { key: 'offers', label: 'Offers (/offers)' },
  { key: 'blog', label: 'Blog (/blog)' },
  { key: 'careers', label: 'Careers (/careers)' },
  { key: 'contact', label: 'Contact (/contact)' },
  { key: 'manuals', label: 'Manuals (/manuals)' },
  { key: 'hardware', label: 'Hardware Charges (/hardware)' },
  { key: 'payments', label: 'Payment Options (/payments)' },
  { key: 'faqs', label: 'FAQs (/faqs)' },
  { key: 'security', label: 'Security Advisory (/security)' },
  { key: 'privacy', label: 'Privacy Policy (/privacy)' },
  { key: 'terms', label: 'Terms & Conditions (/terms)' },
  { key: 'hse', label: 'HSE Policy (/hse)' },
];

const inputCls =
  'w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 text-slate-900';
const labelCls = 'block text-[11px] font-semibold text-slate-700 mb-1';
const cardCls = 'bg-white border border-slate-200 rounded-xl p-5 space-y-4';

function cloneCms(cms: SiteCmsConfig): SiteCmsConfig {
  return JSON.parse(JSON.stringify(cms)) as SiteCmsConfig;
}

const StringListEditor: React.FC<{
  title: string;
  items: string[];
  placeholder?: string;
  onChange: (next: string[]) => void;
}> = ({ title, items, placeholder, onChange }) => (
  <div className="space-y-2">
    <div className="flex items-center justify-between">
      <span className={labelCls}>{title}</span>
      <button
        type="button"
        onClick={() => onChange([...items, ''])}
        className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
      >
        <Plus className="w-3 h-3" /> Add Item
      </button>
    </div>
    <div className="space-y-2">
      {items.map((text, idx) => (
        <div key={idx} className="flex items-start gap-2">
          <textarea
            rows={2}
            value={text}
            placeholder={placeholder}
            onChange={(e) => {
              const next = [...items];
              next[idx] = e.target.value;
              onChange(next);
            }}
            className={inputCls}
          />
          <button
            type="button"
            aria-label={`Remove item ${idx + 1}`}
            onClick={() => onChange(items.filter((_, i) => i !== idx))}
            className="p-2 text-red-600 hover:bg-red-50 rounded-lg border border-red-200 cursor-pointer shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  </div>
);

export const WebsiteCmsView: React.FC<WebsiteCmsViewProps> = ({
  initialCms,
  onCmsUpdated,
}) => {
  const [draft, setDraft] = useState<SiteCmsConfig>(() => cloneCms(initialCms));
  const [activeTab, setActiveTab] = useState<CmsTab>('brand');
  const [selectedSubpage, setSelectedSubpage] =
    useState<keyof SiteCmsConfig['subpages']>('about');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [revisions, setRevisions] = useState<CmsRevisionMeta[]>([]);
  const [loadingRevisions, setLoadingRevisions] = useState(false);

  useEffect(() => {
    if (!dirty) {
      setDraft(cloneCms(initialCms));
    }
  }, [initialCms, dirty]);

  const loadRevisions = async () => {
    setLoadingRevisions(true);
    try {
      const res = await apiRequest<{ revisions: CmsRevisionMeta[] }>('/api/cms/revisions');
      setRevisions(res.revisions ?? []);
    } catch {
      // Non-blocking if revisions endpoint fails
    } finally {
      setLoadingRevisions(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'revisions') {
      void loadRevisions();
    }
  }, [activeTab]);

  const mutate = (updater: (next: SiteCmsConfig) => void) => {
    setDraft((prev) => {
      const next = cloneCms(prev);
      updater(next);
      return next;
    });
    setDirty(true);
    setNotice(null);
  };

  const publishCms = async (bumpType: 'patch' | 'minor' | 'major', releaseNote: string) => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ siteCms: SiteCmsConfig; revisions?: CmsRevisionMeta[] }>(
        '/api/cms',
        {
          method: 'PUT',
          body: JSON.stringify({ siteCms: draft, bumpType, releaseNote }),
        }
      );
      setDraft(cloneCms(res.siteCms));
      if (Array.isArray(res.revisions)) setRevisions(res.revisions);
      setDirty(false);
      await onCmsUpdated(res.siteCms);
      setNotice({
        type: 'ok',
        text: `Published CMS v${res.siteCms.meta?.version ?? '1.0.0'} live and saved a revision snapshot.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save CMS settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSave = () => publishCms('patch', '');

  const handleRestoreRevision = async (id: number, version: string) => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ siteCms: SiteCmsConfig; revisions: CmsRevisionMeta[] }>(
        `/api/cms/revisions/${id}/restore`,
        { method: 'POST' }
      );
      setDraft(cloneCms(res.siteCms));
      setRevisions(res.revisions ?? []);
      setDirty(false);
      await onCmsUpdated(res.siteCms);
      setNotice({
        type: 'ok',
        text: `Restored CMS content from v${version} as v${res.siteCms.meta?.version ?? version}.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to restore revision.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setConfirmResetOpen(false);
    setNotice(null);
    try {
      const res = await apiRequest<{ siteCms: SiteCmsConfig; revisions?: CmsRevisionMeta[] }>(
        '/api/cms/reset',
        { method: 'POST' }
      );
      setDraft(cloneCms(res.siteCms));
      if (Array.isArray(res.revisions)) setRevisions(res.revisions);
      setDirty(false);
      await onCmsUpdated(res.siteCms);
      setNotice({
        type: 'ok',
        text: `Website CMS reset to defaults (saved as v${res.siteCms.meta?.version ?? '2.0.0'} with safety backup).`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to reset CMS settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const TABS: Array<{ id: CmsTab; label: string }> = [
    { id: 'brand', label: 'Brand & Header' },
    { id: 'hero', label: 'Hero Section' },
    { id: 'home', label: 'Home Sections' },
    { id: 'packages_ncr', label: 'Packages, DIA & NCR' },
    { id: 'subpages', label: 'All Subpages (18)' },
    { id: 'footer', label: 'Footer & Social' },
    { id: 'modules', label: `Modules & Upgrades (${(draft.customModules ?? []).length})` },
    { id: 'revisions', label: `Versions (v${draft.meta?.version ?? '1.0.0'})` },
    { id: 'monetization', label: 'AdSense & Ads' },
  ];

  const updateSubpageBase = (
    key: keyof SiteCmsConfig['subpages'],
    field: 'eyebrow' | 'title' | 'description',
    value: string
  ) => {
    mutate((next) => {
      next.subpages[key][field] = value;
    });
  };

  const addFooterColumn = () => {
    mutate((next) => {
      const id = `col_${Date.now()}`;
      const newCol: SiteCmsFooterColumn = { id, title: 'New Section', links: [] };
      next.footer.columns.push(newCol);
    });
  };

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Super Admin Website CMS
            </h2>
            <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-slate-900 text-amber-300">
              v{draft.meta?.version ?? '1.0.0'}
            </span>
          </div>
          <p className="text-xs text-slate-600 mt-0.5">
            Edit every page, add &amp; upgrade custom modules, manage Google AdSense &amp; ads.txt,
            and track or restore CMS version revisions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {dirty && (
            <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-md">
              Unsaved changes
            </span>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => setConfirmResetOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset Defaults
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save & Publish'}
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center gap-2 px-4 py-3 text-xs font-medium rounded-lg border ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {notice.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {confirmResetOpen && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-amber-950 font-medium">
            Reset all public website content, subpages, and footer links back to default
            multi-branch settings?
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmResetOpen(false)}
              className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer"
            >
              Confirm Reset
            </button>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
              activeTab === t.id
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* BRAND & HEADER */}
      {activeTab === 'brand' && (
        <div className="space-y-4">
          <div className={cardCls}>
            <h3 className="font-display text-sm font-bold text-slate-900">Brand & Top Bar Copy</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Company Name</label>
                <input
                  className={inputCls}
                  value={draft.header.companyName}
                  onChange={(e) => mutate((n) => (n.header.companyName = e.target.value))}
                />
              </div>
              <div>
                <label className={labelCls}>Hero Eyebrow / Tagline</label>
                <input
                  className={inputCls}
                  value={draft.header.tagline}
                  onChange={(e) => mutate((n) => (n.header.tagline = e.target.value))}
                />
              </div>
              <div>
                <label className={labelCls}>Live Status Badge Suffix</label>
                <input
                  className={inputCls}
                  value={draft.header.statusBadgeText}
                  onChange={(e) => mutate((n) => (n.header.statusBadgeText = e.target.value))}
                />
              </div>
              <div>
                <label className={labelCls}>Customer Portal Button Text</label>
                <input
                  className={inputCls}
                  value={draft.header.customerPortalLabel}
                  onChange={(e) => mutate((n) => (n.header.customerPortalLabel = e.target.value))}
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelCls}>Header Logo URL</label>
                <input
                  className={inputCls}
                  value={draft.header.logoUrl}
                  onChange={(e) => mutate((n) => (n.header.logoUrl = e.target.value))}
                />
              </div>
            </div>
          </div>

          <div className={cardCls}>
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900">
                Top Navigation Links
              </h3>
              <button
                type="button"
                onClick={() =>
                  mutate((n) =>
                    n.header.topNavItems.push({ slug: 'about', label: 'New Link', enabled: true })
                  )
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Nav Item
              </button>
            </div>
            <div className="space-y-2">
              {draft.header.topNavItems.map((item, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-slate-50 border border-slate-200 rounded-lg p-2.5"
                >
                  <div className="sm:col-span-4">
                    <input
                      className={inputCls}
                      value={item.label}
                      placeholder="Label"
                      onChange={(e) =>
                        mutate((n) => (n.header.topNavItems[idx].label = e.target.value))
                      }
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <select
                      className={inputCls}
                      value={item.slug}
                      onChange={(e) =>
                        mutate(
                          (n) => (n.header.topNavItems[idx].slug = e.target.value as SiteCmsPageSlug)
                        )
                      }
                    >
                      {PAGE_SLUGS.map((slug) => (
                        <option key={slug} value={slug}>
                          /{slug === 'home' ? '' : slug}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="sm:col-span-2 inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={item.enabled}
                      onChange={(e) =>
                        mutate((n) => (n.header.topNavItems[idx].enabled = e.target.checked))
                      }
                    />
                    Visible
                  </label>
                  <div className="sm:col-span-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        mutate((n) => {
                          n.header.topNavItems = n.header.topNavItems.filter((_, i) => i !== idx);
                        })
                      }
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                      aria-label="Remove nav link"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* HERO */}
      {activeTab === 'hero' && (
        <div className={cardCls}>
          <h3 className="font-display text-sm font-bold text-slate-900">Homepage Hero Banner</h3>
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Main Headline</label>
              <input
                className={inputCls}
                value={draft.hero.title}
                onChange={(e) => mutate((n) => (n.hero.title = e.target.value))}
              />
            </div>
            <div>
              <label className={labelCls}>Subtitle Description</label>
              <textarea
                rows={3}
                className={inputCls}
                value={draft.hero.subtitle}
                onChange={(e) => mutate((n) => (n.hero.subtitle = e.target.value))}
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Primary CTA Label</label>
                <input
                  className={inputCls}
                  value={draft.hero.primaryCtaLabel}
                  onChange={(e) => mutate((n) => (n.hero.primaryCtaLabel = e.target.value))}
                />
              </div>
              <div>
                <label className={labelCls}>Secondary CTA Label</label>
                <input
                  className={inputCls}
                  value={draft.hero.secondaryCtaLabel}
                  onChange={(e) => mutate((n) => (n.hero.secondaryCtaLabel = e.target.value))}
                />
              </div>
            </div>
            <div>
              <label className={labelCls}>Hero Image URL</label>
              <input
                className={inputCls}
                value={draft.hero.imageUrl}
                onChange={(e) => mutate((n) => (n.hero.imageUrl = e.target.value))}
              />
            </div>
          </div>
        </div>
      )}

      {/* HOME SECTIONS */}
      {activeTab === 'home' && (
        <div className="space-y-4">
          {/* Who We Are */}
          <div className={cardCls}>
            <h3 className="font-display text-sm font-bold text-slate-900">1. Who We Are</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Eyebrow</label>
                <input
                  className={inputCls}
                  value={draft.homeSections.whoWeAre.eyebrow}
                  onChange={(e) =>
                    mutate((n) => (n.homeSections.whoWeAre.eyebrow = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>CTA Label</label>
                <input
                  className={inputCls}
                  value={draft.homeSections.whoWeAre.ctaLabel}
                  onChange={(e) =>
                    mutate((n) => (n.homeSections.whoWeAre.ctaLabel = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Dark Card Title</label>
                <input
                  className={inputCls}
                  value={draft.homeSections.whoWeAre.cardTitle}
                  onChange={(e) =>
                    mutate((n) => (n.homeSections.whoWeAre.cardTitle = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Main Heading</label>
                <input
                  className={inputCls}
                  value={draft.homeSections.whoWeAre.heading}
                  onChange={(e) =>
                    mutate((n) => (n.homeSections.whoWeAre.heading = e.target.value))
                  }
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelCls}>Dark Card Description</label>
                <textarea
                  rows={2}
                  className={inputCls}
                  value={draft.homeSections.whoWeAre.cardDescription}
                  onChange={(e) =>
                    mutate((n) => (n.homeSections.whoWeAre.cardDescription = e.target.value))
                  }
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelCls}>Main Body Paragraph</label>
                <textarea
                  rows={3}
                  className={inputCls}
                  value={draft.homeSections.whoWeAre.body}
                  onChange={(e) => mutate((n) => (n.homeSections.whoWeAre.body = e.target.value))}
                />
              </div>
            </div>
            <div className="pt-2 space-y-2">
              <div className="flex items-center justify-between">
                <span className={labelCls}>Who We Are Pillars</span>
                <button
                  type="button"
                  onClick={() =>
                    mutate((n) =>
                      n.homeSections.whoWeAre.pillars.push({ title: 'New Pillar', description: '' })
                    )
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Add Pillar
                </button>
              </div>
              {draft.homeSections.whoWeAre.pillars.map((p, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 md:grid-cols-12 gap-2 bg-slate-50 border border-slate-200 rounded-lg p-3"
                >
                  <input
                    className={`${inputCls} md:col-span-4`}
                    value={p.title}
                    placeholder="Title"
                    onChange={(e) =>
                      mutate((n) => (n.homeSections.whoWeAre.pillars[idx].title = e.target.value))
                    }
                  />
                  <input
                    className={`${inputCls} md:col-span-7`}
                    value={p.description}
                    placeholder="Description"
                    onChange={(e) =>
                      mutate(
                        (n) => (n.homeSections.whoWeAre.pillars[idx].description = e.target.value)
                      )
                    }
                  />
                  <button
                    type="button"
                    onClick={() =>
                      mutate((n) => {
                        n.homeSections.whoWeAre.pillars = n.homeSections.whoWeAre.pillars.filter(
                          (_, i) => i !== idx
                        );
                      })
                    }
                    className="md:col-span-1 flex items-center justify-center text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Counters */}
          <div className={cardCls}>
            <h3 className="font-display text-sm font-bold text-slate-900">2. Counters Banner</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Live Branches Counter Label</label>
                <input
                  className={inputCls}
                  value={draft.homeSections.counters.branchCountLabel}
                  onChange={(e) =>
                    mutate((n) => (n.homeSections.counters.branchCountLabel = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Fiber-Ready Premises Label</label>
                <input
                  className={inputCls}
                  value={draft.homeSections.counters.premisesCountLabel}
                  onChange={(e) =>
                    mutate((n) => (n.homeSections.counters.premisesCountLabel = e.target.value))
                  }
                />
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className={labelCls}>Custom Static Counters</span>
                <button
                  type="button"
                  onClick={() =>
                    mutate((n) =>
                      n.homeSections.counters.customStats.push({
                        value: '99.9%',
                        label: 'New Metric',
                        accent: 'gold',
                      })
                    )
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Add Stat
                </button>
              </div>
              {draft.homeSections.counters.customStats.map((stat, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2.5 items-center"
                >
                  <input
                    className={`${inputCls} sm:col-span-3`}
                    value={stat.value}
                    onChange={(e) =>
                      mutate((n) => (n.homeSections.counters.customStats[idx].value = e.target.value))
                    }
                  />
                  <input
                    className={`${inputCls} sm:col-span-5`}
                    value={stat.label}
                    onChange={(e) =>
                      mutate((n) => (n.homeSections.counters.customStats[idx].label = e.target.value))
                    }
                  />
                  <select
                    className={`${inputCls} sm:col-span-3`}
                    value={stat.accent}
                    onChange={(e) =>
                      mutate(
                        (n) =>
                          (n.homeSections.counters.customStats[idx].accent =
                            e.target.value === 'light' ? 'light' : 'gold')
                      )
                    }
                  >
                    <option value="gold">Gold</option>
                    <option value="light">White</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      mutate((n) => {
                        n.homeSections.counters.customStats =
                          n.homeSections.counters.customStats.filter((_, i) => i !== idx);
                      })
                    }
                    className="sm:col-span-1 flex items-center justify-center text-red-600 p-1.5 rounded-lg hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* What We Are Doing */}
          <div className={cardCls}>
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900">
                3. What We Are Doing
              </h3>
              <button
                type="button"
                onClick={() =>
                  mutate((n) =>
                    n.homeSections.whatWeAreDoing.pillars.push({
                      iconKey: 'code',
                      title: 'New Capability',
                      description: '',
                    })
                  )
                }
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Add Card
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Eyebrow</label>
                <input
                  className={inputCls}
                  value={draft.homeSections.whatWeAreDoing.eyebrow}
                  onChange={(e) =>
                    mutate((n) => (n.homeSections.whatWeAreDoing.eyebrow = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Heading</label>
                <input
                  className={inputCls}
                  value={draft.homeSections.whatWeAreDoing.heading}
                  onChange={(e) =>
                    mutate((n) => (n.homeSections.whatWeAreDoing.heading = e.target.value))
                  }
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelCls}>Subheading</label>
                <input
                  className={inputCls}
                  value={draft.homeSections.whatWeAreDoing.subheading}
                  onChange={(e) =>
                    mutate((n) => (n.homeSections.whatWeAreDoing.subheading = e.target.value))
                  }
                />
              </div>
            </div>
            <div className="space-y-2">
              {draft.homeSections.whatWeAreDoing.pillars.map((p, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 md:grid-cols-12 gap-2 bg-slate-50 border border-slate-200 rounded-lg p-3 items-start"
                >
                  <select
                    className={`${inputCls} md:col-span-2`}
                    value={p.iconKey}
                    onChange={(e) =>
                      mutate(
                        (n) =>
                          (n.homeSections.whatWeAreDoing.pillars[idx].iconKey = e.target
                            .value as 'network' | 'server' | 'cpu' | 'wrench' | 'code')
                      )
                    }
                  >
                    <option value="network">Network</option>
                    <option value="server">Server</option>
                    <option value="cpu">CPU</option>
                    <option value="wrench">Wrench</option>
                    <option value="code">Software/Code</option>
                  </select>
                  <input
                    className={`${inputCls} md:col-span-3`}
                    value={p.title}
                    onChange={(e) =>
                      mutate(
                        (n) => (n.homeSections.whatWeAreDoing.pillars[idx].title = e.target.value)
                      )
                    }
                  />
                  <textarea
                    rows={2}
                    className={`${inputCls} md:col-span-6`}
                    value={p.description}
                    onChange={(e) =>
                      mutate(
                        (n) =>
                          (n.homeSections.whatWeAreDoing.pillars[idx].description = e.target.value)
                      )
                    }
                  />
                  <button
                    type="button"
                    onClick={() =>
                      mutate((n) => {
                        n.homeSections.whatWeAreDoing.pillars =
                          n.homeSections.whatWeAreDoing.pillars.filter((_, i) => i !== idx);
                      })
                    }
                    className="md:col-span-1 p-2 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer flex justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Our Products */}
          <div className={cardCls}>
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900">4. Our Products</h3>
              <button
                type="button"
                onClick={() =>
                  mutate((n) =>
                    n.homeSections.ourProducts.cards.push({
                      iconKey: 'code',
                      title: 'New Product',
                      description: '',
                      linkSlug: 'services',
                      linkLabel: 'Learn More',
                      darkTheme: false,
                    })
                  )
                }
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Add Product Card
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>Eyebrow</label>
                <input
                  className={inputCls}
                  value={draft.homeSections.ourProducts.eyebrow}
                  onChange={(e) =>
                    mutate((n) => (n.homeSections.ourProducts.eyebrow = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Heading</label>
                <input
                  className={inputCls}
                  value={draft.homeSections.ourProducts.heading}
                  onChange={(e) =>
                    mutate((n) => (n.homeSections.ourProducts.heading = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Header Link Label</label>
                <input
                  className={inputCls}
                  value={draft.homeSections.ourProducts.ctaLabel}
                  onChange={(e) =>
                    mutate((n) => (n.homeSections.ourProducts.ctaLabel = e.target.value))
                  }
                />
              </div>
            </div>
            <div className="space-y-2">
              {draft.homeSections.ourProducts.cards.map((card, idx) => (
                <div
                  key={idx}
                  className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2"
                >
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                    <select
                      className={`${inputCls} md:col-span-2`}
                      value={card.iconKey}
                      onChange={(e) =>
                        mutate(
                          (n) =>
                            (n.homeSections.ourProducts.cards[idx].iconKey = e.target
                              .value as 'wifi' | 'globe' | 'shield' | 'code')
                        )
                      }
                    >
                      <option value="wifi">Wi-Fi</option>
                      <option value="globe">Globe/DIA</option>
                      <option value="code">Software/Code</option>
                      <option value="shield">Shield</option>
                    </select>
                    <input
                      className={`${inputCls} md:col-span-4`}
                      value={card.title}
                      placeholder="Card Title"
                      onChange={(e) =>
                        mutate((n) => (n.homeSections.ourProducts.cards[idx].title = e.target.value))
                      }
                    />
                    <select
                      className={`${inputCls} md:col-span-2`}
                      value={card.linkSlug}
                      onChange={(e) =>
                        mutate(
                          (n) =>
                            (n.homeSections.ourProducts.cards[idx].linkSlug = e.target
                              .value as SiteCmsPageSlug)
                        )
                      }
                    >
                      {PAGE_SLUGS.map((s) => (
                        <option key={s} value={s}>
                          /{s === 'home' ? '' : s}
                        </option>
                      ))}
                    </select>
                    <input
                      className={`${inputCls} md:col-span-2`}
                      value={card.linkLabel}
                      placeholder="Link Label"
                      onChange={(e) =>
                        mutate(
                          (n) => (n.homeSections.ourProducts.cards[idx].linkLabel = e.target.value)
                        )
                      }
                    />
                    <label className="md:col-span-1 inline-flex items-center gap-1 text-[11px] text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={card.darkTheme}
                        onChange={(e) =>
                          mutate(
                            (n) =>
                              (n.homeSections.ourProducts.cards[idx].darkTheme = e.target.checked)
                          )
                        }
                      />
                      Dark
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        mutate((n) => {
                          n.homeSections.ourProducts.cards =
                            n.homeSections.ourProducts.cards.filter((_, i) => i !== idx);
                        })
                      }
                      className="md:col-span-1 p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer flex justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    className={inputCls}
                    value={card.description}
                    placeholder="Description"
                    onChange={(e) =>
                      mutate(
                        (n) => (n.homeSections.ourProducts.cards[idx].description = e.target.value)
                      )
                    }
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Availability Checker */}
          <div className={cardCls}>
            <h3 className="font-display text-sm font-bold text-slate-900">
              5. City Availability Checker & Map Heading
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Eyebrow</label>
                <input
                  className={inputCls}
                  value={draft.homeSections.availabilityChecker.eyebrow}
                  onChange={(e) =>
                    mutate((n) => (n.homeSections.availabilityChecker.eyebrow = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Title</label>
                <input
                  className={inputCls}
                  value={draft.homeSections.availabilityChecker.title}
                  onChange={(e) =>
                    mutate((n) => (n.homeSections.availabilityChecker.title = e.target.value))
                  }
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelCls}>Subtitle</label>
                <input
                  className={inputCls}
                  value={draft.homeSections.availabilityChecker.subtitle}
                  onChange={(e) =>
                    mutate((n) => (n.homeSections.availabilityChecker.subtitle = e.target.value))
                  }
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelCls}>Map Heading</label>
                <input
                  className={inputCls}
                  value={draft.homeSections.availabilityChecker.mapHeading}
                  onChange={(e) =>
                    mutate((n) => (n.homeSections.availabilityChecker.mapHeading = e.target.value))
                  }
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PACKAGES, DIA & NCR */}
      {activeTab === 'packages_ncr' && (
        <div className="space-y-4">
          <div className={cardCls}>
            <h3 className="font-display text-sm font-bold text-slate-900">
              Packages Page Headings & Dedicated Bandwidth (DIA)
            </h3>
            <p className="text-[11px] text-slate-500">
              Individual Diamond & True speeds and monthly prices are managed live inside the
              Packages tab. Edit the page headings and DIA inquiry banner here.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Domestic Group Heading</label>
                <input
                  className={inputCls}
                  value={draft.subpages.packages.domesticHeading}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.packages.domesticHeading = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Domestic Subtitle</label>
                <input
                  className={inputCls}
                  value={draft.subpages.packages.domesticSubtitle}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.packages.domesticSubtitle = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Business Group Heading</label>
                <input
                  className={inputCls}
                  value={draft.subpages.packages.businessHeading}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.packages.businessHeading = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Business Subtitle</label>
                <input
                  className={inputCls}
                  value={draft.subpages.packages.businessSubtitle}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.packages.businessSubtitle = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Domestic * OTC Note</label>
                <input
                  className={inputCls}
                  value={draft.subpages.packages.domesticOtcNote}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.packages.domesticOtcNote = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Business * OTC Note</label>
                <input
                  className={inputCls}
                  value={draft.subpages.packages.businessOtcNote}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.packages.businessOtcNote = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Package Card Button Label</label>
                <input
                  className={inputCls}
                  value={draft.subpages.packages.cardCtaLabel}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.packages.cardCtaLabel = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Price Unit Label</label>
                <input
                  className={inputCls}
                  value={draft.subpages.packages.priceUnitLabel}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.packages.priceUnitLabel = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>DIA Contact Email</label>
                <input
                  className={inputCls}
                  value={draft.subpages.packages.diaContactEmail}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.packages.diaContactEmail = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>DIA Banner Title</label>
                <input
                  className={inputCls}
                  value={draft.subpages.packages.diaTitle}
                  onChange={(e) => mutate((n) => (n.subpages.packages.diaTitle = e.target.value))}
                />
              </div>
              <div>
                <label className={labelCls}>DIA Button Label</label>
                <input
                  className={inputCls}
                  value={draft.subpages.packages.diaButtonLabel}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.packages.diaButtonLabel = e.target.value))
                  }
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelCls}>DIA Banner Description</label>
                <textarea
                  rows={2}
                  className={inputCls}
                  value={draft.subpages.packages.diaDescription}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.packages.diaDescription = e.target.value))
                  }
                />
              </div>
            </div>
          </div>

          <div className={cardCls}>
            <h3 className="font-display text-sm font-bold text-slate-900">
              Registration / Embedded NCR Form (/register)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.subpages.register.enableExternalEmbed}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.register.enableExternalEmbed = e.target.checked))
                  }
                />
                Enable Embedded External NCR Form (iframe)
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.subpages.register.showLocalRegistrationForm}
                  onChange={(e) =>
                    mutate(
                      (n) => (n.subpages.register.showLocalRegistrationForm = e.target.checked)
                    )
                  }
                />
                Show Local Backup Registration Form
              </label>
              <div>
                <label className={labelCls}>External Embed URL</label>
                <input
                  className={inputCls}
                  value={draft.subpages.register.externalEmbedUrl}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.register.externalEmbedUrl = e.target.value))
                  }
                  placeholder="https://ncr.nexgentele.com"
                />
              </div>
              <div>
                <label className={labelCls}>Embed Height (px)</label>
                <input
                  type="number"
                  min={420}
                  max={1400}
                  className={inputCls}
                  value={draft.subpages.register.embedHeightPx}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.register.embedHeightPx = Number(e.target.value) || 760))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Embed Section Title</label>
                <input
                  className={inputCls}
                  value={draft.subpages.register.embedTitle}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.register.embedTitle = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Backup Local Form Heading</label>
                <input
                  className={inputCls}
                  value={draft.subpages.register.localFormHeading}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.register.localFormHeading = e.target.value))
                  }
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelCls}>Embed Helper Description</label>
                <textarea
                  rows={2}
                  className={inputCls}
                  value={draft.subpages.register.embedDescription}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.register.embedDescription = e.target.value))
                  }
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBPAGES */}
      {activeTab === 'subpages' && (
        <div className={cardCls}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-display text-sm font-bold text-slate-900">Edit Subpage Content</h3>
            <select
              className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-slate-50"
              value={selectedSubpage}
              onChange={(e) =>
                setSelectedSubpage(e.target.value as keyof SiteCmsConfig['subpages'])
              }
            >
              {SUBPAGE_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Common header fields */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 border-t border-slate-100 pt-4">
            <div>
              <label className={labelCls}>Page Eyebrow</label>
              <input
                className={inputCls}
                value={draft.subpages[selectedSubpage].eyebrow}
                onChange={(e) => updateSubpageBase(selectedSubpage, 'eyebrow', e.target.value)}
              />
            </div>
            <div>
              <label className={labelCls}>Page Title</label>
              <input
                className={inputCls}
                value={draft.subpages[selectedSubpage].title}
                onChange={(e) => updateSubpageBase(selectedSubpage, 'title', e.target.value)}
              />
            </div>
            <div className="md:col-span-2">
              <label className={labelCls}>Page Description</label>
              <textarea
                rows={2}
                className={inputCls}
                value={draft.subpages[selectedSubpage].description}
                onChange={(e) => updateSubpageBase(selectedSubpage, 'description', e.target.value)}
              />
            </div>
          </div>

          {/* Page-specific sections */}
          {selectedSubpage === 'about' && (
            <div className="space-y-4 border-t border-slate-100 pt-4">
              <div>
                <label className={labelCls}>Story Heading</label>
                <input
                  className={inputCls}
                  value={draft.subpages.about.storyHeading}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.about.storyHeading = e.target.value))
                  }
                />
              </div>
              <StringListEditor
                title="Story Paragraphs"
                items={draft.subpages.about.storyParagraphs}
                onChange={(next) => mutate((n) => (n.subpages.about.storyParagraphs = next))}
              />
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className={labelCls}>Highlights</span>
                  <button
                    type="button"
                    onClick={() =>
                      mutate((n) =>
                        n.subpages.about.highlights.push({ title: 'Highlight', text: '' })
                      )
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add Highlight
                  </button>
                </div>
                {draft.subpages.about.highlights.map((h, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 md:grid-cols-12 gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2.5"
                  >
                    <input
                      className={`${inputCls} md:col-span-4`}
                      value={h.title}
                      onChange={(e) =>
                        mutate((n) => (n.subpages.about.highlights[idx].title = e.target.value))
                      }
                    />
                    <input
                      className={`${inputCls} md:col-span-7`}
                      value={h.text}
                      onChange={(e) =>
                        mutate((n) => (n.subpages.about.highlights[idx].text = e.target.value))
                      }
                    />
                    <button
                      type="button"
                      onClick={() =>
                        mutate((n) => {
                          n.subpages.about.highlights = n.subpages.about.highlights.filter(
                            (_, i) => i !== idx
                          );
                        })
                      }
                      className="md:col-span-1 text-red-600 flex justify-center items-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(selectedSubpage === 'business' || selectedSubpage === 'services') && (
            <div className="space-y-4 border-t border-slate-100 pt-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className={labelCls}>CTA Title</label>
                  <input
                    className={inputCls}
                    value={draft.subpages[selectedSubpage].ctaTitle}
                    onChange={(e) =>
                      mutate((n) => (n.subpages[selectedSubpage].ctaTitle = e.target.value))
                    }
                  />
                </div>
                <div>
                  <label className={labelCls}>CTA Subtitle</label>
                  <input
                    className={inputCls}
                    value={draft.subpages[selectedSubpage].ctaSubtitle}
                    onChange={(e) =>
                      mutate((n) => (n.subpages[selectedSubpage].ctaSubtitle = e.target.value))
                    }
                  />
                </div>
                <div>
                  <label className={labelCls}>CTA Button Label</label>
                  <input
                    className={inputCls}
                    value={draft.subpages[selectedSubpage].ctaButtonLabel}
                    onChange={(e) =>
                      mutate((n) => (n.subpages[selectedSubpage].ctaButtonLabel = e.target.value))
                    }
                  />
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className={labelCls}>Service / Solution Cards</span>
                  <button
                    type="button"
                    onClick={() =>
                      mutate((n) =>
                        n.subpages[selectedSubpage].items.push({
                          title: 'New Service',
                          spec: '',
                          desc: '',
                        })
                      )
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add Item
                  </button>
                </div>
                {draft.subpages[selectedSubpage].items.map((item, idx) => (
                  <div
                    key={idx}
                    className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                      <input
                        className={`${inputCls} md:col-span-5`}
                        value={item.title}
                        placeholder="Title"
                        onChange={(e) =>
                          mutate(
                            (n) => (n.subpages[selectedSubpage].items[idx].title = e.target.value)
                          )
                        }
                      />
                      <input
                        className={`${inputCls} md:col-span-6`}
                        value={item.spec}
                        placeholder="Spec / Badge"
                        onChange={(e) =>
                          mutate(
                            (n) => (n.subpages[selectedSubpage].items[idx].spec = e.target.value)
                          )
                        }
                      />
                      <button
                        type="button"
                        onClick={() =>
                          mutate((n) => {
                            n.subpages[selectedSubpage].items = n.subpages[
                              selectedSubpage
                            ].items.filter((_, i) => i !== idx);
                          })
                        }
                        className="md:col-span-1 text-red-600 flex justify-center items-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      className={inputCls}
                      value={item.desc}
                      placeholder="Description"
                      onChange={(e) =>
                        mutate(
                          (n) => (n.subpages[selectedSubpage].items[idx].desc = e.target.value)
                        )
                      }
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {selectedSubpage === 'offers' && (
            <div className="space-y-3 border-t border-slate-100 pt-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    mutate((n) =>
                      n.subpages.offers.items.push({ title: 'New Offer', badge: 'Promo', details: '' })
                    )
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Add Offer
                </button>
              </div>
              {draft.subpages.offers.items.map((o, idx) => (
                <div
                  key={idx}
                  className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2"
                >
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                    <input
                      className={`${inputCls} md:col-span-7`}
                      value={o.title}
                      onChange={(e) =>
                        mutate((n) => (n.subpages.offers.items[idx].title = e.target.value))
                      }
                    />
                    <input
                      className={`${inputCls} md:col-span-4`}
                      value={o.badge}
                      onChange={(e) =>
                        mutate((n) => (n.subpages.offers.items[idx].badge = e.target.value))
                      }
                    />
                    <button
                      type="button"
                      onClick={() =>
                        mutate((n) => {
                          n.subpages.offers.items = n.subpages.offers.items.filter(
                            (_, i) => i !== idx
                          );
                        })
                      }
                      className="md:col-span-1 text-red-600 flex justify-center items-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    className={inputCls}
                    value={o.details}
                    onChange={(e) =>
                      mutate((n) => (n.subpages.offers.items[idx].details = e.target.value))
                    }
                  />
                </div>
              ))}
            </div>
          )}

          {selectedSubpage === 'blog' && (
            <div className="space-y-3 border-t border-slate-100 pt-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    mutate((n) =>
                      n.subpages.blog.posts.push({
                        date: 'December 2026',
                        tag: 'Update',
                        title: 'New Article',
                        summary: '',
                      })
                    )
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Add Post
                </button>
              </div>
              {draft.subpages.blog.posts.map((p, idx) => (
                <div
                  key={idx}
                  className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2"
                >
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                    <input
                      className={`${inputCls} md:col-span-3`}
                      value={p.date}
                      onChange={(e) =>
                        mutate((n) => (n.subpages.blog.posts[idx].date = e.target.value))
                      }
                    />
                    <input
                      className={`${inputCls} md:col-span-3`}
                      value={p.tag}
                      onChange={(e) =>
                        mutate((n) => (n.subpages.blog.posts[idx].tag = e.target.value))
                      }
                    />
                    <input
                      className={`${inputCls} md:col-span-5`}
                      value={p.title}
                      onChange={(e) =>
                        mutate((n) => (n.subpages.blog.posts[idx].title = e.target.value))
                      }
                    />
                    <button
                      type="button"
                      onClick={() =>
                        mutate((n) => {
                          n.subpages.blog.posts = n.subpages.blog.posts.filter((_, i) => i !== idx);
                        })
                      }
                      className="md:col-span-1 text-red-600 flex justify-center items-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    className={inputCls}
                    value={p.summary}
                    onChange={(e) =>
                      mutate((n) => (n.subpages.blog.posts[idx].summary = e.target.value))
                    }
                  />
                </div>
              ))}
            </div>
          )}

          {selectedSubpage === 'careers' && (
            <div className="space-y-3 border-t border-slate-100 pt-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    mutate((n) =>
                      n.subpages.careers.roles.push({
                        title: 'New Role',
                        location: 'Regional Branch',
                        type: 'Full-Time',
                        details: '',
                      })
                    )
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Add Role
                </button>
              </div>
              {draft.subpages.careers.roles.map((r, idx) => (
                <div
                  key={idx}
                  className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2"
                >
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                    <input
                      className={`${inputCls} md:col-span-4`}
                      value={r.title}
                      onChange={(e) =>
                        mutate((n) => (n.subpages.careers.roles[idx].title = e.target.value))
                      }
                    />
                    <input
                      className={`${inputCls} md:col-span-4`}
                      value={r.location}
                      onChange={(e) =>
                        mutate((n) => (n.subpages.careers.roles[idx].location = e.target.value))
                      }
                    />
                    <input
                      className={`${inputCls} md:col-span-3`}
                      value={r.type}
                      onChange={(e) =>
                        mutate((n) => (n.subpages.careers.roles[idx].type = e.target.value))
                      }
                    />
                    <button
                      type="button"
                      onClick={() =>
                        mutate((n) => {
                          n.subpages.careers.roles = n.subpages.careers.roles.filter(
                            (_, i) => i !== idx
                          );
                        })
                      }
                      className="md:col-span-1 text-red-600 flex justify-center items-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    className={inputCls}
                    value={r.details}
                    onChange={(e) =>
                      mutate((n) => (n.subpages.careers.roles[idx].details = e.target.value))
                    }
                  />
                </div>
              ))}
            </div>
          )}

          {selectedSubpage === 'contact' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 border-t border-slate-100 pt-4">
              <div>
                <label className={labelCls}>NOC Desk Heading</label>
                <input
                  className={inputCls}
                  value={draft.subpages.contact.nocTitle}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.contact.nocTitle = e.target.value))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Field Operations Image URL</label>
                <input
                  className={inputCls}
                  value={draft.subpages.contact.fieldImageUrl}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.contact.fieldImageUrl = e.target.value))
                  }
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelCls}>NOC Desk Description</label>
                <textarea
                  rows={2}
                  className={inputCls}
                  value={draft.subpages.contact.nocDescription}
                  onChange={(e) =>
                    mutate((n) => (n.subpages.contact.nocDescription = e.target.value))
                  }
                />
              </div>
            </div>
          )}

          {selectedSubpage === 'manuals' && (
            <div className="space-y-3 border-t border-slate-100 pt-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    mutate((n) => n.subpages.manuals.guides.push({ title: 'New Guide', steps: [''] }))
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Add Manual
                </button>
              </div>
              {draft.subpages.manuals.guides.map((g, idx) => (
                <div
                  key={idx}
                  className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2"
                >
                  <div className="flex gap-2">
                    <input
                      className={inputCls}
                      value={g.title}
                      onChange={(e) =>
                        mutate((n) => (n.subpages.manuals.guides[idx].title = e.target.value))
                      }
                    />
                    <button
                      type="button"
                      onClick={() =>
                        mutate((n) => {
                          n.subpages.manuals.guides = n.subpages.manuals.guides.filter(
                            (_, i) => i !== idx
                          );
                        })
                      }
                      className="p-2 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <StringListEditor
                    title="Steps"
                    items={g.steps}
                    onChange={(next) => mutate((n) => (n.subpages.manuals.guides[idx].steps = next))}
                  />
                </div>
              ))}
            </div>
          )}

          {selectedSubpage === 'hardware' && (
            <div className="space-y-2 border-t border-slate-100 pt-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    mutate((n) =>
                      n.subpages.hardware.rows.push({ item: 'New Item', price: 'PKR 0', notes: '' })
                    )
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Add Row
                </button>
              </div>
              {draft.subpages.hardware.rows.map((r, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 md:grid-cols-12 gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2.5"
                >
                  <input
                    className={`${inputCls} md:col-span-4`}
                    value={r.item}
                    onChange={(e) =>
                      mutate((n) => (n.subpages.hardware.rows[idx].item = e.target.value))
                    }
                  />
                  <input
                    className={`${inputCls} md:col-span-3`}
                    value={r.price}
                    onChange={(e) =>
                      mutate((n) => (n.subpages.hardware.rows[idx].price = e.target.value))
                    }
                  />
                  <input
                    className={`${inputCls} md:col-span-4`}
                    value={r.notes}
                    onChange={(e) =>
                      mutate((n) => (n.subpages.hardware.rows[idx].notes = e.target.value))
                    }
                  />
                  <button
                    type="button"
                    onClick={() =>
                      mutate((n) => {
                        n.subpages.hardware.rows = n.subpages.hardware.rows.filter(
                          (_, i) => i !== idx
                        );
                      })
                    }
                    className="md:col-span-1 text-red-600 flex justify-center items-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {selectedSubpage === 'payments' && (
            <div className="space-y-2 border-t border-slate-100 pt-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    mutate((n) =>
                      n.subpages.payments.methods.push({ title: 'Payment Channel', desc: '' })
                    )
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Add Channel
                </button>
              </div>
              {draft.subpages.payments.methods.map((m, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 md:grid-cols-12 gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2.5"
                >
                  <input
                    className={`${inputCls} md:col-span-4`}
                    value={m.title}
                    onChange={(e) =>
                      mutate((n) => (n.subpages.payments.methods[idx].title = e.target.value))
                    }
                  />
                  <textarea
                    rows={2}
                    className={`${inputCls} md:col-span-7`}
                    value={m.desc}
                    onChange={(e) =>
                      mutate((n) => (n.subpages.payments.methods[idx].desc = e.target.value))
                    }
                  />
                  <button
                    type="button"
                    onClick={() =>
                      mutate((n) => {
                        n.subpages.payments.methods = n.subpages.payments.methods.filter(
                          (_, i) => i !== idx
                        );
                      })
                    }
                    className="md:col-span-1 text-red-600 flex justify-center items-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {selectedSubpage === 'faqs' && (
            <div className="space-y-2 border-t border-slate-100 pt-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    mutate((n) => n.subpages.faqs.items.push({ q: 'New Question?', a: '' }))
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Add FAQ
                </button>
              </div>
              {draft.subpages.faqs.items.map((f, idx) => (
                <div
                  key={idx}
                  className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2"
                >
                  <div className="flex gap-2">
                    <input
                      className={inputCls}
                      value={f.q}
                      onChange={(e) =>
                        mutate((n) => (n.subpages.faqs.items[idx].q = e.target.value))
                      }
                    />
                    <button
                      type="button"
                      onClick={() =>
                        mutate((n) => {
                          n.subpages.faqs.items = n.subpages.faqs.items.filter((_, i) => i !== idx);
                        })
                      }
                      className="p-2 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    className={inputCls}
                    value={f.a}
                    onChange={(e) =>
                      mutate((n) => (n.subpages.faqs.items[idx].a = e.target.value))
                    }
                  />
                </div>
              ))}
            </div>
          )}

          {(selectedSubpage === 'security' ||
            selectedSubpage === 'privacy' ||
            selectedSubpage === 'terms') && (
            <div className="space-y-3 border-t border-slate-100 pt-4">
              <div>
                <label className={labelCls}>Section Heading</label>
                <input
                  className={inputCls}
                  value={draft.subpages[selectedSubpage].heading}
                  onChange={(e) =>
                    mutate((n) => (n.subpages[selectedSubpage].heading = e.target.value))
                  }
                />
              </div>
              <StringListEditor
                title="Paragraphs"
                items={draft.subpages[selectedSubpage].paragraphs}
                onChange={(next) =>
                  mutate((n) => (n.subpages[selectedSubpage].paragraphs = next))
                }
              />
            </div>
          )}

          {selectedSubpage === 'hse' && (
            <div className="space-y-3 border-t border-slate-100 pt-4">
              <div>
                <label className={labelCls}>Section Heading</label>
                <input
                  className={inputCls}
                  value={draft.subpages.hse.heading}
                  onChange={(e) => mutate((n) => (n.subpages.hse.heading = e.target.value))}
                />
              </div>
              <StringListEditor
                title="Safety Standards Bullets"
                items={draft.subpages.hse.bullets}
                onChange={(next) => mutate((n) => (n.subpages.hse.bullets = next))}
              />
              <div>
                <label className={labelCls}>Bottom Audit Note</label>
                <input
                  className={inputCls}
                  value={draft.subpages.hse.auditNote}
                  onChange={(e) => mutate((n) => (n.subpages.hse.auditNote = e.target.value))}
                />
              </div>
            </div>
          )}

          {(selectedSubpage === 'packages' || selectedSubpage === 'register') && (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Additional DIA banner & NCR iframe embed settings for this page are inside the
              &ldquo;Packages, DIA &amp; NCR&rdquo; tab above.
            </p>
          )}
        </div>
      )}

      {/* FOOTER & SOCIAL */}
      {activeTab === 'footer' && (
        <div className="space-y-4">
          <div className={cardCls}>
            <h3 className="font-display text-sm font-bold text-slate-900">
              Footer Brand & Bottom Line
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="md:col-span-2">
                <label className={labelCls}>Company Bio</label>
                <textarea
                  rows={3}
                  className={inputCls}
                  value={draft.footer.bio}
                  onChange={(e) => mutate((n) => (n.footer.bio = e.target.value))}
                />
              </div>
              <div>
                <label className={labelCls}>Footer Logo URL</label>
                <input
                  className={inputCls}
                  value={draft.footer.logoUrl}
                  onChange={(e) => mutate((n) => (n.footer.logoUrl = e.target.value))}
                />
              </div>
              <div>
                <label className={labelCls}>Connect Heading</label>
                <input
                  className={inputCls}
                  value={draft.footer.connectTitle}
                  onChange={(e) => mutate((n) => (n.footer.connectTitle = e.target.value))}
                />
              </div>
              <div>
                <label className={labelCls}>Copyright Text</label>
                <input
                  className={inputCls}
                  value={draft.footer.copyrightText}
                  onChange={(e) => mutate((n) => (n.footer.copyrightText = e.target.value))}
                />
              </div>
              <div>
                <label className={labelCls}>
                  Bottom-Right Text (leave blank for automatic branch/city count)
                </label>
                <input
                  className={inputCls}
                  value={draft.footer.bottomRightText}
                  placeholder="Auto: FTTH Optical Access · X Regional Branches Across Y Cities"
                  onChange={(e) => mutate((n) => (n.footer.bottomRightText = e.target.value))}
                />
              </div>
            </div>
          </div>

          <div className={cardCls}>
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900">Footer Columns</h3>
              <button
                type="button"
                onClick={addFooterColumn}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Column
              </button>
            </div>
            <div className="space-y-4">
              {draft.footer.columns.map((col, colIdx) => (
                <div
                  key={col.id}
                  className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-center gap-2">
                    <input
                      className={inputCls}
                      value={col.title}
                      onChange={(e) =>
                        mutate((n) => (n.footer.columns[colIdx].title = e.target.value))
                      }
                    />
                    <button
                      type="button"
                      onClick={() =>
                        mutate((n) =>
                          n.footer.columns[colIdx].links.push({
                            id: `lnk_${Date.now()}`,
                            label: 'New Link',
                            targetType: 'page',
                            targetValue: 'about',
                            enabled: true,
                          })
                        )
                      }
                      className="px-2.5 py-2 text-[11px] font-semibold text-blue-700 bg-white border border-blue-200 rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      + Link
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        mutate((n) => {
                          n.footer.columns = n.footer.columns.filter((_, i) => i !== colIdx);
                        })
                      }
                      className="p-2 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="space-y-2">
                    {col.links.map((lnk, lnkIdx) => (
                      <div
                        key={lnk.id}
                        className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center bg-white border border-slate-200 rounded-lg p-2"
                      >
                        <input
                          className={`${inputCls} md:col-span-3`}
                          value={lnk.label}
                          placeholder="Label"
                          onChange={(e) =>
                            mutate(
                              (n) =>
                                (n.footer.columns[colIdx].links[lnkIdx].label = e.target.value)
                            )
                          }
                        />
                        <select
                          className={`${inputCls} md:col-span-2`}
                          value={lnk.targetType}
                          onChange={(e) => {
                            const nextType = e.target.value as 'page' | 'portal' | 'external';
                            mutate((n) => {
                              const target = n.footer.columns[colIdx].links[lnkIdx];
                              target.targetType = nextType;
                              target.targetValue =
                                nextType === 'portal'
                                  ? '/portal'
                                  : nextType === 'external'
                                    ? 'https://'
                                    : 'home';
                            });
                          }}
                        >
                          <option value="page">Page</option>
                          <option value="portal">Customer Portal</option>
                          <option value="external">External URL</option>
                        </select>
                        <div className="md:col-span-4">
                          {lnk.targetType === 'page' ? (
                            <select
                              className={inputCls}
                              value={lnk.targetValue}
                              onChange={(e) =>
                                mutate(
                                  (n) =>
                                    (n.footer.columns[colIdx].links[lnkIdx].targetValue =
                                      e.target.value)
                                )
                              }
                            >
                              {PAGE_SLUGS.map((s) => (
                                <option key={s} value={s}>
                                  /{s === 'home' ? '' : s}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              className={inputCls}
                              disabled={lnk.targetType === 'portal'}
                              value={lnk.targetType === 'portal' ? '/portal' : lnk.targetValue}
                              placeholder="https://..."
                              onChange={(e) =>
                                mutate(
                                  (n) =>
                                    (n.footer.columns[colIdx].links[lnkIdx].targetValue =
                                      e.target.value)
                                )
                              }
                            />
                          )}
                        </div>
                        <label className="md:col-span-2 inline-flex items-center gap-1 text-[11px] text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={lnk.enabled}
                            onChange={(e) =>
                              mutate(
                                (n) =>
                                  (n.footer.columns[colIdx].links[lnkIdx].enabled =
                                    e.target.checked)
                              )
                            }
                          />
                          Enabled
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            mutate((n) => {
                              n.footer.columns[colIdx].links = n.footer.columns[
                                colIdx
                              ].links.filter((_, i) => i !== lnkIdx);
                            })
                          }
                          className="md:col-span-1 text-red-600 flex justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className={cardCls}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Social Links (Footer &amp; Contact Page)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Toggle channels on/off and paste links here—only enabled channels (e.g. Facebook,
                  Instagram, YouTube) appear in both the Footer and on <code>/contact</code>.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  mutate((n) =>
                    n.footer.socialLinks.push({
                      id: `soc_${Date.now()}`,
                      label: 'Social Channel',
                      badgeText: 'SC',
                      url: '',
                      enabled: true,
                    })
                  )
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Social
              </button>
            </div>
            <div className="space-y-2">
              {draft.footer.socialLinks.map((soc, idx) => (
                <div
                  key={soc.id}
                  className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center bg-slate-50 border border-slate-200 rounded-lg p-2.5"
                >
                  <input
                    className={`${inputCls} md:col-span-2`}
                    maxLength={4}
                    value={soc.badgeText}
                    placeholder="Icon"
                    onChange={(e) =>
                      mutate((n) => (n.footer.socialLinks[idx].badgeText = e.target.value))
                    }
                  />
                  <input
                    className={`${inputCls} md:col-span-3`}
                    value={soc.label}
                    placeholder="Accessible label"
                    onChange={(e) =>
                      mutate((n) => (n.footer.socialLinks[idx].label = e.target.value))
                    }
                  />
                  <input
                    className={`${inputCls} md:col-span-4`}
                    value={soc.url}
                    placeholder="https://... (blank links to Contact)"
                    onChange={(e) =>
                      mutate((n) => (n.footer.socialLinks[idx].url = e.target.value))
                    }
                  />
                  <label className="md:col-span-2 inline-flex items-center gap-1 text-[11px] text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={soc.enabled}
                      onChange={(e) =>
                        mutate((n) => (n.footer.socialLinks[idx].enabled = e.target.checked))
                      }
                    />
                    Visible
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      mutate((n) => {
                        n.footer.socialLinks = n.footer.socialLinks.filter((_, i) => i !== idx);
                      })
                    }
                    className="md:col-span-1 text-red-600 flex justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'modules' && (
        <CmsModulesTab draft={draft} pageSlugs={PAGE_SLUGS} onMutate={mutate} />
      )}

      {activeTab === 'revisions' && (
        <CmsRevisionsTab
          draft={draft}
          revisions={revisions}
          loading={loadingRevisions}
          saving={saving}
          onPublishUpgrade={publishCms}
          onRestoreRevision={handleRestoreRevision}
        />
      )}

      {activeTab === 'monetization' && (
        <CmsMonetizationTab draft={draft} onMutate={mutate} />
      )}
    </div>
  );
};
