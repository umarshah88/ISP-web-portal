import type { UserRole } from './types';

export type CopilotTier = 'hq' | 'branch' | 'staff' | 'none';

export const ALL_COPILOT_ENTITIES = [
  'branches',
  'customers',
  'invoices',
  'packages',
  'expenses',
  'inventory',
  'complaints',
  'leads',
  'projects',
  'ncr_requests',
] as const;

export const STAFF_COPILOT_ENTITIES = [
  'customers',
  'packages',
  'inventory',
  'complaints',
  'leads',
  'projects',
  'ncr_requests',
] as const;

export const HQ_COPILOT_TOOLS = [
  'get_isp_overview',
  'list_entities',
  'create_package',
  'update_package',
  'update_branch_services',
  'create_branch',
  'generate_branch_invoices',
  'set_customer_status',
] as const;

export const BRANCH_COPILOT_TOOLS = [
  'get_isp_overview',
  'list_entities',
  'create_package',
  'update_package',
  'update_branch_services',
  'generate_branch_invoices',
  'set_customer_status',
] as const;

export const STAFF_COPILOT_TOOLS = ['get_isp_overview', 'list_entities'] as const;

export function getCopilotRoleTier(role: UserRole): CopilotTier {
  if (role === 'super-admin') return 'hq';
  if (role === 'branch-manager') return 'branch';
  if (role === 'sales-staff' || role === 'technical-staff' || role === 'maintenance-staff') {
    return 'staff';
  }
  return 'none';
}

export function getAllowedCopilotEntities(role: UserRole): readonly string[] {
  const tier = getCopilotRoleTier(role);
  if (tier === 'hq' || tier === 'branch') return ALL_COPILOT_ENTITIES;
  if (tier === 'staff') return STAFF_COPILOT_ENTITIES;
  return [];
}

export function getAllowedCopilotToolNames(role: UserRole): readonly string[] {
  const tier = getCopilotRoleTier(role);
  if (tier === 'hq') return HQ_COPILOT_TOOLS;
  if (tier === 'branch') return BRANCH_COPILOT_TOOLS;
  if (tier === 'staff') return STAFF_COPILOT_TOOLS;
  return [];
}

export function isCopilotToolAllowed(role: UserRole, toolName: string): boolean {
  return getAllowedCopilotToolNames(role).includes(toolName);
}

export function isCopilotEntityAllowed(role: UserRole, entityName: string): boolean {
  return getAllowedCopilotEntities(role).includes(entityName);
}

export function getCopilotScopeLabel(role: UserRole, branchName?: string | null): string {
  const tier = getCopilotRoleTier(role);
  if (tier === 'hq') return 'HQ Global Scope — All Branches & Financials';
  if (tier === 'branch') {
    return `Branch Scope — ${branchName || 'Assigned Branch'} Only`;
  }
  if (tier === 'staff') {
    return `Staff Operational Scope — ${branchName || 'Assigned Branch'} (Read-Only, No Financials)`;
  }
  return 'Restricted';
}
