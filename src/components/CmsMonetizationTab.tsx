import React, { useState } from 'react';
import { Check, Copy, ExternalLink, ShieldCheck } from 'lucide-react';
import { DEFAULT_ADSENSE_CLIENT_ID, DEFAULT_ADS_TXT } from '../shared/siteCms';
import type { SiteCmsConfig, SiteCmsMonetization } from '../shared/types';

interface CmsMonetizationTabProps {
  draft: SiteCmsConfig;
  onMutate: (updater: (next: SiteCmsConfig) => void) => void;
}

const inputCls =
  'w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 text-slate-900 font-mono';
const labelCls = 'block text-[11px] font-semibold text-slate-700 mb-1';

export const CmsMonetizationTab: React.FC<CmsMonetizationTabProps> = ({ draft, onMutate }) => {
  const [copied, setCopied] = useState(false);
  const mon: SiteCmsMonetization = draft.monetization ?? {
    enabled: true,
    clientId: DEFAULT_ADSENSE_CLIENT_ID,
    autoAdsEnabled: true,
    showManualSlots: true,
    homeSlotId: '',
    packagesSlotId: '',
    subpageSlotId: '',
    adsTxtContent: DEFAULT_ADS_TXT,
  };

  const updateMon = <K extends keyof SiteCmsMonetization>(key: K, val: SiteCmsMonetization[K]) => {
    onMutate((next) => {
      if (!next.monetization) {
        next.monetization = { ...mon };
      }
      next.monetization[key] = val;
    });
  };

  const headSnippet = `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${mon.clientId}" crossorigin="anonymous"></script>`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(headSnippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Google AdSense Monetization
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Your AdSense publisher tag is embedded in the site <code>&lt;head&gt;</code> for
              verification and Auto Ads on the public website only (never inside Admin, Manager,
              Staff, or Customer portals).
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md whitespace-nowrap self-start">
            <ShieldCheck className="w-3.5 h-3.5" /> Script Active in Head
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer text-xs font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={mon.enabled}
              onChange={(e) => updateMon('enabled', e.target.checked)}
            />
            Enable AdSense Monetization
          </label>
          <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer text-xs font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={mon.autoAdsEnabled}
              onChange={(e) => updateMon('autoAdsEnabled', e.target.checked)}
            />
            Auto Ads Enabled (Recommended)
          </label>
          <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer text-xs font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={mon.showManualSlots}
              onChange={(e) => updateMon('showManualSlots', e.target.checked)}
            />
            Show Manual Ad Slot Units
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>AdSense Publisher Client ID</label>
            <input
              className={inputCls}
              value={mon.clientId}
              placeholder="ca-pub-4669817102911822"
              onChange={(e) => updateMon('clientId', e.target.value)}
            />
          </div>
          <div>
            <label className={labelCls}>Embedded Verification Snippet</label>
            <div className="flex items-center gap-2">
              <input className={`${inputCls} text-[11px] bg-slate-50`} value={headSnippet} readOnly />
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Optional Manual Slot IDs */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div>
          <h4 className="font-display text-sm font-bold text-slate-900">
            Optional Manual Display Ad Slots
          </h4>
          <p className="text-xs text-slate-600 mt-0.5">
            Leave blank if using Google AdSense Auto Ads. If you create Display Ad units inside your
            AdSense dashboard, paste their numeric slot IDs below to render responsive units cleanly
            on public pages.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className={labelCls}>Homepage Slot ID</label>
            <input
              className={inputCls}
              value={mon.homeSlotId}
              placeholder="e.g. 1234567890"
              onChange={(e) => updateMon('homeSlotId', e.target.value)}
            />
          </div>
          <div>
            <label className={labelCls}>Packages Page Slot ID</label>
            <input
              className={inputCls}
              value={mon.packagesSlotId}
              placeholder="e.g. 2345678901"
              onChange={(e) => updateMon('packagesSlotId', e.target.value)}
            />
          </div>
          <div>
            <label className={labelCls}>Subpages Slot ID</label>
            <input
              className={inputCls}
              value={mon.subpageSlotId}
              placeholder="e.g. 3456789012"
              onChange={(e) => updateMon('subpageSlotId', e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Live ads.txt Manager */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-display text-sm font-bold text-slate-900">
              Authorized Digital Sellers (<code>/ads.txt</code>)
            </h4>
            <p className="text-xs text-slate-600 mt-0.5">
              Served live at <code>/ads.txt</code> so Google AdSense can verify your publisher
              account ownership automatically.
            </p>
          </div>
          <a
            href="/ads.txt"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800"
          >
            Open /ads.txt <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
        <textarea
          rows={4}
          className={inputCls}
          value={mon.adsTxtContent}
          onChange={(e) => updateMon('adsTxtContent', e.target.value)}
        />
      </div>
    </div>
  );
};
