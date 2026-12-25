import React, { useEffect, useRef } from 'react';
import { DEFAULT_ADSENSE_CLIENT_ID } from '../shared/siteCms';
import type { SiteCmsMonetization } from '../shared/types';

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

interface AdSenseUnitProps {
  monetization?: SiteCmsMonetization;
  placement: 'home' | 'packages' | 'subpage';
}

export const AdSenseUnit: React.FC<AdSenseUnitProps> = ({ monetization, placement }) => {
  const pushedRef = useRef(false);
  const enabled = monetization?.enabled !== false;
  const showManual = monetization?.showManualSlots !== false;
  const clientId = monetization?.clientId || DEFAULT_ADSENSE_CLIENT_ID;
  const slotId =
    placement === 'home'
      ? monetization?.homeSlotId ?? ''
      : placement === 'packages'
        ? monetization?.packagesSlotId ?? ''
        : monetization?.subpageSlotId ?? '';

  const validClient = /^ca-pub-\d{10,20}$/.test(clientId);
  const validSlot = /^\d{6,20}$/.test(slotId);
  const shouldRender = enabled && showManual && validClient && validSlot;

  useEffect(() => {
    if (!shouldRender || pushedRef.current) return;
    try {
      window.adsbygoogle = window.adsbygoogle || [];
      window.adsbygoogle.push({});
      pushedRef.current = true;
    } catch {
      // AdSense script may be blocked by ad blockers or offline environments; fail silently.
    }
  }, [shouldRender, slotId, clientId]);

  if (!shouldRender) {
    return null;
  }

  return (
    <div className="mx-auto max-w-7xl px-6 py-4">
      <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-400 text-center mb-1.5">
        Advertisement
      </div>
      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white/80 min-h-[90px] flex items-center justify-center">
        <ins
          className="adsbygoogle block w-full"
          data-ad-client={clientId}
          data-ad-slot={slotId}
          data-ad-format="auto"
          data-full-width-responsive="true"
        />
      </div>
    </div>
  );
};
