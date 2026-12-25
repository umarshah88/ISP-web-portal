import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterCityAreas,
  getPublicPagePath,
  groupCoverageByCity,
  parsePublicPageFromPath,
} from './publicRoutes.ts';
import type { Branch, CoverageArea } from './types.ts';

const SAMPLE_BRANCHES: Branch[] = [
  {
    id: 1,
    name: 'Sargodha HQ',
    code: 'MAIN',
    prefix: 'NGT',
    city: 'Sargodha',
    address: 'University Road',
    phone: '+92 48 3001100',
    email: 'hq@nexgentelecom.pk',
    isActive: true,
    allowedModules: ['customers'],
    smtp: {
      host: '',
      port: 587,
      username: '',
      encryption: 'tls',
      fromName: 'NexGen Sargodha',
      fromAddress: 'hq@nexgentelecom.pk',
      configured: false,
    },
    whatsapp: {
      phoneNumberId: '',
      displayPhone: '',
      wabaId: '',
      coexistenceEnabled: false,
      connected: false,
    },
    paymentGateway: {
      jazzcashMerchantId: '',
      jazzcashEnabled: false,
      easypaisaStoreId: '',
      easypaisaEnabled: false,
      bankName: '',
      bankAccountTitle: '',
      bankIban: '',
      bankApiEnabled: false,
    },
    socialLinks: { whatsappClickToChat: '', facebook: '' },
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 2,
    name: 'Bhagtanwala Branch',
    code: 'BGT',
    prefix: 'NGT-BGT',
    city: 'Bhagtanwala',
    address: 'Main Bazaar',
    phone: '+92 48 3201100',
    email: 'bgt@nexgentelecom.pk',
    isActive: true,
    allowedModules: ['customers'],
    smtp: {
      host: '',
      port: 587,
      username: '',
      encryption: 'tls',
      fromName: 'NexGen Bhagtanwala',
      fromAddress: 'bgt@nexgentelecom.pk',
      configured: false,
    },
    whatsapp: {
      phoneNumberId: '',
      displayPhone: '',
      wabaId: '',
      coexistenceEnabled: false,
      connected: false,
    },
    paymentGateway: {
      jazzcashMerchantId: '',
      jazzcashEnabled: false,
      easypaisaStoreId: '',
      easypaisaEnabled: false,
      bankName: '',
      bankAccountTitle: '',
      bankIban: '',
      bankApiEnabled: false,
    },
    socialLinks: { whatsappClickToChat: '', facebook: '' },
    createdAt: '2026-01-01T00:00:00Z',
  },
];

const SAMPLE_AREAS: CoverageArea[] = [
  {
    id: 1,
    branchId: 1,
    areaName: 'Satellite Town Block A-D',
    city: 'Sargodha',
    status: 'active',
    estimatedCompletion: null,
    householdsCovered: 1450,
  },
  {
    id: 2,
    branchId: 2,
    areaName: 'Model Town Bhagtanwala',
    city: 'Bhagtanwala',
    status: 'active',
    estimatedCompletion: null,
    householdsCovered: 620,
  },
  {
    id: 3,
    branchId: 2,
    areaName: 'Chak 78 NB Rural Fiber',
    city: 'Bhagtanwala',
    status: 'planned',
    estimatedCompletion: '2027-03-01',
    householdsCovered: 0,
  },
];

test('parsePublicPageFromPath maps footer and nav paths reliably', () => {
  assert.equal(parsePublicPageFromPath('/'), 'home');
  assert.equal(parsePublicPageFromPath('/packages/'), 'packages');
  assert.equal(parsePublicPageFromPath('/Coverage'), 'coverage');
  assert.equal(parsePublicPageFromPath('/hardware'), 'hardware');
  assert.equal(parsePublicPageFromPath('/privacy'), 'privacy');
  assert.equal(parsePublicPageFromPath('/unknown-slug'), 'home');
  assert.equal(getPublicPagePath('register'), '/register');
});

test('groupCoverageByCity aggregates active, planned, and household counts per city', () => {
  const grouped = groupCoverageByCity(SAMPLE_AREAS, SAMPLE_BRANCHES);
  assert.equal(grouped.length, 2);
  const bhagtanwala = grouped.find((c) => c.city === 'Bhagtanwala');
  assert.ok(bhagtanwala);
  assert.equal(bhagtanwala.areas.length, 2);
  assert.equal(bhagtanwala.activeAreaCount, 1);
  assert.equal(bhagtanwala.expandingAreaCount, 1);
  assert.equal(bhagtanwala.totalHouseholds, 620);
  assert.equal(bhagtanwala.branchId, 2);
});

test('filterCityAreas filters areas within the selected city case-insensitively', () => {
  const bgtAreas = SAMPLE_AREAS.filter((a) => a.city === 'Bhagtanwala');
  assert.equal(filterCityAreas(bgtAreas, '').length, 2);
  assert.equal(filterCityAreas(bgtAreas, 'chak 78').length, 1);
  assert.equal(filterCityAreas(bgtAreas, 'model town')[0].id, 2);
});
