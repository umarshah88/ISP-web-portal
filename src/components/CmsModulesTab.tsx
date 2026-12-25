import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpCircle,
  Plus,
  Trash2,
} from 'lucide-react';
import { bumpSemver } from '../shared/siteCms';
import type {
  SiteCmsConfig,
  SiteCmsCustomModule,
  SiteCmsModuleLayout,
  SiteCmsModulePlacement,
  SiteCmsModuleTheme,
  SiteCmsPageSlug,
} from '../shared/types';

interface CmsModulesTabProps {
  draft: SiteCmsConfig;
  pageSlugs: SiteCmsPageSlug[];
  onMutate: (updater: (next: SiteCmsConfig) => void) => void;
}

const inputCls =
  'w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 text-slate-900';
const labelCls = 'block text-[11px] font-semibold text-slate-700 mb-1';

const STARTER_TEMPLATES: Array<{
  label: string;
  layout: SiteCmsModuleLayout;
  theme: SiteCmsModuleTheme;
  eyebrow: string;
  title: string;
  description: string;
  body: string;
  ctaLabel: string;
  ctaUrl: string;
  items: SiteCmsCustomModule['items'];
}> = [
  {
    label: 'Promo / Notice Banner',
    layout: 'banner',
    theme: 'amber',
    eyebrow: 'Limited Offer',
    title: 'Upgrade Your Home or Office Fiber Today',
    description: 'Enjoy priority splicing, stable speeds, and zero hidden monthly charges across our regional network.',
    body: '',
    ctaLabel: 'Request Connection',
    ctaUrl: '/register',
    items: [],
  },
  {
    label: 'Feature Cards Grid',
    layout: 'cards',
    theme: 'light',
    eyebrow: 'Why Choose NexGen',
    title: 'Built for Stability & Growth',
    description: 'Modular cards you can customize, reorder, and upgrade on any page.',
    body: '',
    ctaLabel: 'Explore Packages',
    ctaUrl: '/packages',
    items: [
      { title: 'Low-Latency Routing', subtitle: 'Network', description: 'Optimized regional peering for gaming, streaming, and VoIP.' },
      { title: 'Local Field Support', subtitle: 'Service', description: 'Dedicated splicing crews stationed directly at every branch.' },
      { title: 'Flexible Upgrades', subtitle: 'Plans', description: 'Move between Diamond and True series tiers with instant sync.' },
    ],
  },
  {
    label: 'Dark Enterprise CTA',
    layout: 'cta',
    theme: 'dark',
    eyebrow: 'Enterprise & DIA',
    title: 'Need Custom Bandwidth or Business Software?',
    description: 'Speak with our engineering desk for 1:1 DIA circuits, ERPs, or responsive web portals.',
    body: '',
    ctaLabel: 'Email Engineering',
    ctaUrl: 'mailto:info@nexgentele.com',
    items: [],
  },
  {
    label: 'Rich Text Section',
    layout: 'rich_text',
    theme: 'light',
    eyebrow: 'Announcement',
    title: 'Network Upgrade & Expansion Update',
    description: 'Share detailed notices, press releases, or service updates.',
    body: 'We are continuously expanding our optical fiber footprint with redundant 10G backhaul links and upgraded regional OLTs.\n\nVisit the Coverage page to verify service availability in your city and area.',
    ctaLabel: 'Check Coverage',
    ctaUrl: '/coverage',
    items: [],
  },
  {
    label: 'Highlights Row',
    layout: 'highlights',
    theme: 'light',
    eyebrow: 'SLA Guarantees',
    title: 'Operational Standards',
    description: 'Four concise checkmark highlights arranged cleanly across the row.',
    body: '',
    ctaLabel: '',
    ctaUrl: '',
    items: [
      { title: 'Stable Speed', subtitle: 'QoS', description: 'Consistent throughput day and night.' },
      { title: 'Low Ping', subtitle: 'Routing', description: 'Tuned for video calls and gaming.' },
      { title: '24/7 Monitoring', subtitle: 'NOC', description: 'Automated health tracking on OLTs.' },
      { title: 'Transparent Billing', subtitle: 'Accounts', description: 'Clear invoices and digital receipts.' },
    ],
  },
];

export const CmsModulesTab: React.FC<CmsModulesTabProps> = ({
  draft,
  pageSlugs,
  onMutate,
}) => {
  const [selectedTemplate, setSelectedTemplate] = useState(0);
  const [upgradeNotesById, setUpgradeNotesById] = useState<Record<string, string>>({});
  const modules = draft.customModules ?? [];

  const handleAddModule = () => {
    const tpl = STARTER_TEMPLATES[selectedTemplate] ?? STARTER_TEMPLATES[0];
    onMutate((next) => {
      if (!Array.isArray(next.customModules)) next.customModules = [];
      const order = next.customModules.length;
      next.customModules.push({
        id: `mod_${Date.now()}`,
        name: `${tpl.label} ${order + 1}`,
        targetPage: 'home',
        placement: 'bottom',
        layout: tpl.layout,
        theme: tpl.theme,
        eyebrow: tpl.eyebrow,
        title: tpl.title,
        description: tpl.description,
        body: tpl.body,
        ctaLabel: tpl.ctaLabel,
        ctaUrl: tpl.ctaUrl,
        items: tpl.items.map((it) => ({ ...it })),
        order,
        enabled: true,
        moduleVersion: '1.0.0',
        upgradeNotes: 'Initial module release',
        updatedAt: new Date().toISOString(),
      });
    });
  };

  const moveModule = (idx: number, dir: -1 | 1) => {
    onMutate((next) => {
      const list = next.customModules ?? [];
      const target = idx + dir;
      if (target < 0 || target >= list.length) return;
      const tmp = list[idx];
      list[idx] = list[target];
      list[target] = tmp;
      list.forEach((m, i) => {
        m.order = i;
      });
    });
  };

  const upgradeModule = (idx: number, level: 'patch' | 'minor' | 'major') => {
    const mod = modules[idx];
    if (!mod) return;
    const note = (upgradeNotesById[mod.id] || '').trim() || `Upgraded module (${level} release)`;
    onMutate((next) => {
      const target = next.customModules?.[idx];
      if (!target) return;
      target.moduleVersion = bumpSemver(target.moduleVersion, level);
      target.upgradeNotes = note;
      target.updatedAt = new Date().toISOString();
    });
    setUpgradeNotesById((prev) => ({ ...prev, [mod.id]: '' }));
  };

  return (
    <div className="space-y-4">
      {/* Add New Module Panel */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1 max-w-xl">
          <h3 className="font-display text-base font-bold text-slate-900">
            Custom CMS Modules & Upgrades
          </h3>
          <p className="text-xs text-slate-600">
            Add new reusable sections to the homepage or any subpage, reorder them, toggle
            visibility, and bump module versions with upgrade notes. Click{' '}
            <strong>Save &amp; Publish</strong> at the top to commit them to a new site revision.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className={labelCls}>Starter Template</label>
            <select
              className={inputCls}
              value={selectedTemplate}
              onChange={(e) => setSelectedTemplate(Number(e.target.value))}
            >
              {STARTER_TEMPLATES.map((t, i) => (
                <option key={t.label} value={i}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={handleAddModule}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" /> Add Module
          </button>
        </div>
      </div>

      {modules.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-xl p-10 text-center space-y-2">
          <div className="font-display text-sm font-bold text-slate-800">
            No custom modules added yet
          </div>
          <p className="text-xs text-slate-500">
            Pick a starter template above and click <strong>Add Module</strong> to place a new
            banner, cards grid, highlights row, CTA band, or announcement section anywhere on your
            website.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {modules.map((mod, idx) => (
            <div
              key={mod.id}
              className={`bg-white border rounded-xl p-5 space-y-4 ${
                mod.enabled ? 'border-slate-200' : 'border-slate-200 opacity-75'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-slate-900 text-amber-300">
                    v{mod.moduleVersion}
                  </span>
                  <span className="font-display text-sm font-bold text-slate-900">{mod.name}</span>
                  <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                    {mod.targetPage === 'all_subpages' ? 'All Subpages' : `/${mod.targetPage === 'home' ? '' : mod.targetPage}`} · {mod.placement}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 mr-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={mod.enabled}
                      onChange={(e) =>
                        onMutate((n) => {
                          if (n.customModules?.[idx]) n.customModules[idx].enabled = e.target.checked;
                        })
                      }
                    />
                    Active
                  </label>
                  <button
                    type="button"
                    aria-label="Move module up"
                    disabled={idx === 0}
                    onClick={() => moveModule(idx, -1)}
                    className="p-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Move module down"
                    disabled={idx === modules.length - 1}
                    onClick={() => moveModule(idx, 1)}
                    className="p-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Delete module"
                    onClick={() =>
                      onMutate((n) => {
                        n.customModules = (n.customModules ?? []).filter((_, i) => i !== idx);
                      })
                    }
                    className="p-1.5 border border-red-200 text-red-600 rounded-lg hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="lg:col-span-2">
                  <label className={labelCls}>Internal Module Name</label>
                  <input
                    className={inputCls}
                    value={mod.name}
                    onChange={(e) =>
                      onMutate((n) => {
                        if (n.customModules?.[idx]) n.customModules[idx].name = e.target.value;
                      })
                    }
                  />
                </div>
                <div>
                  <label className={labelCls}>Target Page</label>
                  <select
                    className={inputCls}
                    value={mod.targetPage}
                    onChange={(e) =>
                      onMutate((n) => {
                        if (n.customModules?.[idx]) {
                          n.customModules[idx].targetPage = e.target.value as
                            | SiteCmsPageSlug
                            | 'all_subpages';
                        }
                      })
                    }
                  >
                    <option value="all_subpages">All Subpages</option>
                    {pageSlugs.map((slug) => (
                      <option key={slug} value={slug}>
                        {slug === 'home' ? 'Home (/)' : `/${slug}`}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Placement</label>
                  <select
                    className={inputCls}
                    value={mod.placement}
                    onChange={(e) =>
                      onMutate((n) => {
                        if (n.customModules?.[idx]) {
                          n.customModules[idx].placement = e.target.value as SiteCmsModulePlacement;
                        }
                      })
                    }
                  >
                    <option value="top">Top</option>
                    <option value="middle">Middle</option>
                    <option value="bottom">Bottom</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Layout &amp; Theme</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      className={inputCls}
                      value={mod.layout}
                      onChange={(e) =>
                        onMutate((n) => {
                          if (n.customModules?.[idx]) {
                            n.customModules[idx].layout = e.target.value as SiteCmsModuleLayout;
                          }
                        })
                      }
                    >
                      <option value="banner">Banner</option>
                      <option value="cta">CTA</option>
                      <option value="cards">Cards</option>
                      <option value="highlights">Highlights</option>
                      <option value="rich_text">Rich Text</option>
                    </select>
                    <select
                      className={inputCls}
                      value={mod.theme}
                      onChange={(e) =>
                        onMutate((n) => {
                          if (n.customModules?.[idx]) {
                            n.customModules[idx].theme = e.target.value as SiteCmsModuleTheme;
                          }
                        })
                      }
                    >
                      <option value="light">Light</option>
                      <option value="dark">Dark</option>
                      <option value="amber">Amber</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className={labelCls}>Eyebrow Label</label>
                  <input
                    className={inputCls}
                    value={mod.eyebrow}
                    onChange={(e) =>
                      onMutate((n) => {
                        if (n.customModules?.[idx]) n.customModules[idx].eyebrow = e.target.value;
                      })
                    }
                  />
                </div>
                <div className="md:col-span-2">
                  <label className={labelCls}>Heading Title</label>
                  <input
                    className={inputCls}
                    value={mod.title}
                    onChange={(e) =>
                      onMutate((n) => {
                        if (n.customModules?.[idx]) n.customModules[idx].title = e.target.value;
                      })
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label className={labelCls}>Short Description</label>
                  <input
                    className={inputCls}
                    value={mod.description}
                    onChange={(e) =>
                      onMutate((n) => {
                        if (n.customModules?.[idx]) {
                          n.customModules[idx].description = e.target.value;
                        }
                      })
                    }
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls}>Button Text</label>
                    <input
                      className={inputCls}
                      value={mod.ctaLabel}
                      placeholder="Optional"
                      onChange={(e) =>
                        onMutate((n) => {
                          if (n.customModules?.[idx]) n.customModules[idx].ctaLabel = e.target.value;
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Button Link</label>
                    <input
                      className={inputCls}
                      value={mod.ctaUrl}
                      placeholder="/packages"
                      onChange={(e) =>
                        onMutate((n) => {
                          if (n.customModules?.[idx]) n.customModules[idx].ctaUrl = e.target.value;
                        })
                      }
                    />
                  </div>
                </div>
              </div>

              {mod.layout === 'rich_text' && (
                <div>
                  <label className={labelCls}>Body Paragraphs (separate with blank line)</label>
                  <textarea
                    rows={4}
                    className={inputCls}
                    value={mod.body}
                    onChange={(e) =>
                      onMutate((n) => {
                        if (n.customModules?.[idx]) n.customModules[idx].body = e.target.value;
                      })
                    }
                  />
                </div>
              )}

              {(mod.layout === 'cards' || mod.layout === 'highlights') && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <span className={labelCls}>Module Cards / Highlights ({mod.items.length})</span>
                    <button
                      type="button"
                      onClick={() =>
                        onMutate((n) => {
                          n.customModules?.[idx]?.items.push({
                            title: 'New Item',
                            subtitle: 'Label',
                            description: 'Describe this highlight or feature.',
                          });
                        })
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Add Item
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {mod.items.map((item, itemIdx) => (
                      <div
                        key={itemIdx}
                        className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            className={inputCls}
                            placeholder="Title"
                            value={item.title}
                            onChange={(e) =>
                              onMutate((n) => {
                                if (n.customModules?.[idx]?.items[itemIdx]) {
                                  n.customModules[idx].items[itemIdx].title = e.target.value;
                                }
                              })
                            }
                          />
                          <input
                            className={`${inputCls} max-w-[110px]`}
                            placeholder="Tag"
                            value={item.subtitle}
                            onChange={(e) =>
                              onMutate((n) => {
                                if (n.customModules?.[idx]?.items[itemIdx]) {
                                  n.customModules[idx].items[itemIdx].subtitle = e.target.value;
                                }
                              })
                            }
                          />
                          <button
                            type="button"
                            onClick={() =>
                              onMutate((n) => {
                                const target = n.customModules?.[idx];
                                if (target) {
                                  target.items = target.items.filter((_, i) => i !== itemIdx);
                                }
                              })
                            }
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <input
                          className={inputCls}
                          placeholder="Short description"
                          value={item.description}
                          onChange={(e) =>
                            onMutate((n) => {
                              if (n.customModules?.[idx]?.items[itemIdx]) {
                                n.customModules[idx].items[itemIdx].description = e.target.value;
                              }
                            })
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Module Version Upgrade Bar */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="text-[11px] text-slate-600">
                  <span className="font-semibold text-slate-900">Latest note:</span>{' '}
                  {mod.upgradeNotes || 'No upgrade notes yet.'}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    className="px-2.5 py-1.5 text-[11px] bg-white border border-slate-300 rounded-md min-w-[200px]"
                    placeholder="Upgrade note (optional)"
                    value={upgradeNotesById[mod.id] ?? ''}
                    onChange={(e) =>
                      setUpgradeNotesById((prev) => ({ ...prev, [mod.id]: e.target.value }))
                    }
                  />
                  {(['patch', 'minor', 'major'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => upgradeModule(idx, lvl)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-white border border-slate-300 rounded-md hover:bg-slate-900 hover:text-white hover:border-slate-900 transition-colors cursor-pointer capitalize"
                    >
                      <ArrowUpCircle className="w-3 h-3" /> {lvl} (v{bumpSemver(mod.moduleVersion, lvl)})
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
