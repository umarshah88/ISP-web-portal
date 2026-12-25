import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_ADSENSE_CLIENT_ID,
  bumpSemver,
  createDefaultSiteCms,
  formatActiveNetworkSummary,
  sanitizeAdSenseClientId,
  sanitizeAdSlotId,
  sanitizeCustomModules,
  sanitizeSafeUrl,
  sanitizeSiteCms,
  summarizeCmsDiff,
} from './siteCms.ts';

test('createDefaultSiteCms removes hardcoded town examples and configures DIA, software dev, and NCR embed', () => {
  const cms = createDefaultSiteCms();
  const serialized = JSON.stringify(cms).toLowerCase();
  assert.equal(serialized.includes('bhagtanwala'), false);
  assert.equal(serialized.includes('silanwali'), false);
  assert.equal(serialized.includes('sargodha'), false);
  assert.equal(cms.subpages.packages.diaContactEmail, 'info@nexgentele.com');
  assert.equal(cms.subpages.register.externalEmbedUrl, 'https://ncr.nexgentele.com');
  assert.equal(cms.subpages.register.enableExternalEmbed, false);
  assert.equal(cms.monetization?.clientId, DEFAULT_ADSENSE_CLIENT_ID);
  assert.equal(cms.meta?.version, '1.0.0');
  assert.ok(serialized.includes('custom software'));
  assert.ok(serialized.includes('website development') || serialized.includes('websites'));
  assert.equal(cms.footer.columns.length, 5);
  assert.equal(cms.footer.socialLinks.length, 6);
});

test('sanitizeSiteCms preserves custom edits, guards unsafe URLs, and falls back safely', () => {
  const custom = sanitizeSiteCms({
    header: {
      companyName: 'NexGen Global Fiber',
      tagline: '12 Regional Branches Live Nationwide',
      logoUrl: 'javascript:alert(1)',
    },
    subpages: {
      register: {
        externalEmbedUrl: 'javascript:alert(2)',
        embedHeightPx: 900,
      },
    },
    footer: {
      bio: 'Custom CMS footer description.',
      columns: [
        {
          id: 'explore',
          title: 'Discover',
          links: [
            {
              id: 'about',
              label: 'Company Profile',
              targetType: 'page',
              targetValue: 'about',
              enabled: true,
            },
            {
              id: 'bad',
              label: 'Bad Link',
              targetType: 'external',
              targetValue: 'javascript:evil()',
              enabled: true,
            },
          ],
        },
      ],
    },
  });

  assert.equal(custom.header.companyName, 'NexGen Global Fiber');
  assert.equal(custom.header.logoUrl, '/brand/nexgen-logo-horizontal.png');
  assert.equal(custom.subpages.register.externalEmbedUrl, 'https://ncr.nexgentele.com');
  assert.equal(custom.subpages.register.embedHeightPx, 900);
  assert.equal(custom.footer.bio, 'Custom CMS footer description.');
  assert.equal(custom.footer.columns[0].title, 'Discover');
  assert.equal(custom.footer.columns[0].links[0].label, 'Company Profile');
  assert.equal(custom.footer.columns[0].links[1].targetValue, '#');
  assert.equal(sanitizeSafeUrl('https://ncr.nexgentele.com', ''), 'https://ncr.nexgentele.com');
  assert.equal(sanitizeSafeUrl('mailto:info@nexgentele.com', ''), 'mailto:info@nexgentele.com');
  assert.equal(sanitizeSafeUrl('data:text/html,<script>', '#'), '#');
});

test('formatActiveNetworkSummary formats 10+ multi-city branches dynamically', () => {
  const twelveBranches = Array.from({ length: 12 }, (_, idx) => ({
    city: `City ${idx + 1}`,
    isActive: true,
  }));
  const summary = formatActiveNetworkSummary(twelveBranches);
  assert.equal(summary, 'FTTH Optical Access · 12 Regional Branches Across 12 Cities');
});

test('bumpSemver increments patch, minor, and major versions cleanly', () => {
  assert.equal(bumpSemver('1.2.3', 'patch'), '1.2.4');
  assert.equal(bumpSemver('1.2.3', 'minor'), '1.3.0');
  assert.equal(bumpSemver('1.2.3', 'major'), '2.0.0');
  assert.equal(bumpSemver('v2.0.9', 'minor'), '2.1.0');
  assert.equal(bumpSemver('invalid', 'patch'), '1.0.1');
});

test('AdSense clientId and slotId sanitizers validate formats strictly', () => {
  assert.equal(sanitizeAdSenseClientId('ca-pub-4669817102911822'), 'ca-pub-4669817102911822');
  assert.equal(sanitizeAdSenseClientId('pub-4669817102911822'), 'ca-pub-4669817102911822');
  assert.equal(sanitizeAdSenseClientId('4669817102911822'), 'ca-pub-4669817102911822');
  assert.equal(sanitizeAdSenseClientId('bad-id'), DEFAULT_ADSENSE_CLIENT_ID);
  assert.equal(sanitizeAdSlotId('1234567890'), '1234567890');
  assert.equal(sanitizeAdSlotId('abc'), '');
});

test('sanitizeCustomModules guards URLs/layouts and summarizeCmsDiff detects changed areas', () => {
  const mods = sanitizeCustomModules([
    {
      id: 'mod_promo!',
      name: 'Summer Offer',
      targetPage: 'packages',
      placement: 'top',
      layout: 'banner',
      theme: 'amber',
      title: 'Zero OTC Promo',
      ctaLabel: 'Apply',
      ctaUrl: 'javascript:alert(1)',
      order: 2,
      moduleVersion: '1.2.0',
    },
    {
      id: 'mod_first',
      name: 'Intro',
      targetPage: 'home',
      placement: 'bottom',
      layout: 'cards',
      theme: 'dark',
      order: 1,
      items: [{ title: 'Fast', subtitle: 'Fiber', description: 'Low latency' }],
    },
  ]);

  assert.equal(mods.length, 2);
  assert.equal(mods[0].id, 'mod_first');
  assert.equal(mods[1].id, 'mod_promo');
  assert.equal(mods[1].ctaUrl, '');
  assert.equal(mods[1].moduleVersion, '1.2.0');

  const base = createDefaultSiteCms();
  const next = createDefaultSiteCms();
  next.customModules = mods;
  next.monetization!.homeSlotId = '9876543210';
  const diff = summarizeCmsDiff(base, next);
  assert.deepEqual(diff, ['Custom Modules', 'AdSense & Monetization']);
});
