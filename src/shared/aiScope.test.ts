import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getAllowedCopilotEntities,
  getAllowedCopilotToolNames,
  getCopilotRoleTier,
  getCopilotScopeLabel,
  isCopilotEntityAllowed,
  isCopilotToolAllowed,
} from './aiScope.ts';

test('AI Copilot tier mapping enforces portal separation', () => {
  assert.equal(getCopilotRoleTier('super-admin'), 'hq');
  assert.equal(getCopilotRoleTier('branch-manager'), 'branch');
  assert.equal(getCopilotRoleTier('sales-staff'), 'staff');
  assert.equal(getCopilotRoleTier('technical-staff'), 'staff');
  assert.equal(getCopilotRoleTier('maintenance-staff'), 'staff');
  assert.equal(getCopilotRoleTier('customer'), 'none');
});

test('Super Admin has full tool and entity access', () => {
  assert.equal(isCopilotToolAllowed('super-admin', 'create_branch'), true);
  assert.equal(isCopilotToolAllowed('super-admin', 'update_package'), true);
  assert.equal(isCopilotToolAllowed('super-admin', 'update_branch_services'), true);
  assert.equal(isCopilotEntityAllowed('super-admin', 'invoices'), true);
  assert.equal(isCopilotEntityAllowed('super-admin', 'expenses'), true);
  assert.equal(isCopilotEntityAllowed('super-admin', 'ncr_requests'), true);
});

test('Branch Manager cannot create branches but can manage own packages and services', () => {
  assert.equal(isCopilotToolAllowed('branch-manager', 'create_branch'), false);
  assert.equal(isCopilotToolAllowed('branch-manager', 'create_package'), true);
  assert.equal(isCopilotToolAllowed('branch-manager', 'update_package'), true);
  assert.equal(isCopilotToolAllowed('branch-manager', 'update_branch_services'), true);
  assert.equal(isCopilotToolAllowed('branch-manager', 'generate_branch_invoices'), true);
  assert.equal(isCopilotEntityAllowed('branch-manager', 'ncr_requests'), true);
});

test('Staff roles are strictly read-only and blocked from financial entities', () => {
  for (const role of ['sales-staff', 'technical-staff', 'maintenance-staff'] as const) {
    assert.deepEqual(getAllowedCopilotToolNames(role), ['get_isp_overview', 'list_entities']);
    assert.equal(isCopilotToolAllowed(role, 'create_package'), false);
    assert.equal(isCopilotToolAllowed(role, 'update_package'), false);
    assert.equal(isCopilotToolAllowed(role, 'generate_branch_invoices'), false);
    assert.equal(isCopilotToolAllowed(role, 'set_customer_status'), false);
    assert.equal(isCopilotEntityAllowed(role, 'invoices'), false);
    assert.equal(isCopilotEntityAllowed(role, 'expenses'), false);
    assert.equal(isCopilotEntityAllowed(role, 'complaints'), true);
    assert.equal(isCopilotEntityAllowed(role, 'ncr_requests'), true);
    assert.equal(getAllowedCopilotEntities(role).includes('invoices'), false);
  }
});

test('Customers have no AI Copilot access and labels reflect scope', () => {
  assert.deepEqual(getAllowedCopilotToolNames('customer'), []);
  assert.deepEqual(getAllowedCopilotEntities('customer'), []);
  assert.match(getCopilotScopeLabel('super-admin'), /All Branches/);
  assert.match(getCopilotScopeLabel('branch-manager', 'Bhagtanwala Branch'), /Bhagtanwala Branch Only/);
  assert.match(getCopilotScopeLabel('technical-staff', 'Sillanwali Branch'), /Read-Only, No Financials/);
});
