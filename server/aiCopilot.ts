import { GoogleGenAI } from '@google/genai';
import {
  getAllowedCopilotEntities,
  getCopilotRoleTier,
  isCopilotEntityAllowed,
  isCopilotToolAllowed,
} from '../src/shared/aiScope.ts';
import {
  ALL_BRANCH_MODULE_KEYS,
  calculateInvoiceTotals,
  computeBranchPrefix,
  computeBranchProfitLoss,
  computeRadiusExtensionDate,
  generateInvoiceNumber,
  hasPermission,
  scopeByBranch,
} from '../src/shared/ispRules.ts';
import type { UserRole } from '../src/shared/types.ts';
import { appendAudit, nextId, readDb, writeDb } from './db.ts';

interface CopilotRequest {
  prompt: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  actorRole: UserRole;
  actorBranchId: number | null;
  actorName: string;
}

interface ActionExecuted {
  tool: string;
  summary: string;
  mutatedDb: boolean;
}

function buildToolsForRole(actorRole: UserRole) {
  const allowedEntities = [...getAllowedCopilotEntities(actorRole)];
  const tier = getCopilotRoleTier(actorRole);

  const allToolDefs = [
    {
      type: 'function' as const,
      name: 'get_isp_overview',
      description:
        tier === 'staff'
          ? 'Get operational counts for your assigned branch only (customers, open complaints, active NCR requests). No financial figures.'
          : 'Get live branch-scoped KPIs, revenue, expenses, net margin, active/suspended customer counts, pending approvals, and open complaints.',
      parameters: {
        type: 'object',
        properties:
          tier === 'hq'
            ? {
                branchCode: {
                  type: 'string',
                  description:
                    'Optional branch code filter like MAIN, BGT, SLW. Omit for all branches.',
                },
              }
            : {},
      },
    },
    {
      type: 'function' as const,
      name: 'list_entities',
      description: `List live records strictly within your portal scope (${allowedEntities.join(', ')}).`,
      parameters: {
        type: 'object',
        properties: {
          entity: {
            type: 'string',
            enum: allowedEntities,
            description: 'The allowed table/module to query.',
          },
          statusFilter: {
            type: 'string',
            description:
              'Optional status filter (e.g. overdue, issued, active, suspended, open, pending).',
          },
        },
        required: ['entity'],
      },
    },
    {
      type: 'function' as const,
      name: 'create_package',
      description:
        tier === 'hq'
          ? 'Create a new internet service package globally or scoped to a specific branch.'
          : 'Create a new internet service package strictly for your own branch.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Package name, e.g. 75Mbps Fiber Ultra' },
          speedMbps: { type: 'number', description: 'Download/upload speed in Mbps' },
          price: { type: 'number', description: 'Monthly base price in PKR' },
          dataCapGb: {
            type: 'number',
            description: 'Optional data cap in GB; omit or 0 for unlimited',
          },
          taxPercent: { type: 'number', description: 'Tax percentage (default 15)' },
          setupFee: { type: 'number', description: 'One-time installation fee in PKR' },
          ...(tier === 'hq'
            ? {
                branchCode: {
                  type: 'string',
                  description: 'Optional branch code (e.g. BGT, SLW). Omit for global package.',
                },
              }
            : {}),
        },
        required: ['name', 'speedMbps', 'price'],
      },
    },
    {
      type: 'function' as const,
      name: 'update_package',
      description:
        tier === 'hq'
          ? 'Update an existing global or branch package by ID.'
          : 'Update an existing package owned strictly by your own branch (cannot edit Global HQ or other branches).',
      parameters: {
        type: 'object',
        properties: {
          packageId: { type: 'number', description: 'ID of the package to update' },
          name: { type: 'string' },
          speedMbps: { type: 'number' },
          price: { type: 'number' },
          description: { type: 'string' },
          isActive: { type: 'boolean' },
        },
        required: ['packageId'],
      },
    },
    {
      type: 'function' as const,
      name: 'update_branch_services',
      description:
        tier === 'hq'
          ? 'Update servicesSummary and contact details for a branch.'
          : 'Update servicesSummary and public contact details strictly for your own branch.',
      parameters: {
        type: 'object',
        properties: {
          ...(tier === 'hq'
            ? { branchCode: { type: 'string', description: 'Branch code such as BGT or SLW' } }
            : {}),
          servicesSummary: {
            type: 'string',
            description: 'Comma-separated list of services offered by the branch.',
          },
          phone: { type: 'string' },
          email: { type: 'string' },
          address: { type: 'string' },
        },
        required: ['servicesSummary'],
      },
    },
    {
      type: 'function' as const,
      name: 'create_branch',
      description: 'Create a new NexGen Telecom branch with auto-generated NGT-{CODE} prefix. Super Admin only.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Branch display name, e.g. Bhalwal Branch' },
          code: { type: 'string', description: 'Short branch code, e.g. BHL' },
          city: { type: 'string', description: 'City name' },
          address: { type: 'string', description: 'Street address' },
          phone: { type: 'string', description: 'Contact phone' },
          email: { type: 'string', description: 'Branch email address' },
        },
        required: ['name', 'code', 'city', 'address', 'phone', 'email'],
      },
    },
    {
      type: 'function' as const,
      name: 'generate_branch_invoices',
      description:
        'Generate monthly invoices for all active customers in your allowed branch who do not yet have an invoice for that billing month.',
      parameters: {
        type: 'object',
        properties: {
          branchCode: { type: 'string', description: 'Branch code such as MAIN, BGT, SLW' },
          billingMonth: { type: 'string', description: 'YYYY-MM format, e.g. 2026-12' },
        },
        required: ['branchCode', 'billingMonth'],
      },
    },
    {
      type: 'function' as const,
      name: 'set_customer_status',
      description:
        'Activate or suspend a customer by customerCode within your allowed branch scope, updating RADIUS session state.',
      parameters: {
        type: 'object',
        properties: {
          customerCode: { type: 'string', description: 'Customer code like NGT-BGT-00001' },
          status: {
            type: 'string',
            enum: ['active', 'suspended'],
            description: 'Target customer status',
          },
          reason: { type: 'string', description: 'Reason for status change' },
        },
        required: ['customerCode', 'status'],
      },
    },
  ];

  return allToolDefs.filter((t) => isCopilotToolAllowed(actorRole, t.name));
}

function executeTool(
  name: string,
  rawArgs: Record<string, unknown>,
  ctx: { actorRole: UserRole; actorBranchId: number | null; actorName: string }
): { result: unknown; action?: ActionExecuted } {
  if (!isCopilotToolAllowed(ctx.actorRole, name)) {
    return {
      result: {
        error: `Portal scope violation: tool "${name}" is not available for role "${ctx.actorRole}".`,
      },
    };
  }

  const db = readDb();
  const tier = getCopilotRoleTier(ctx.actorRole);

  if (tier !== 'hq' && !ctx.actorBranchId) {
    return { result: { error: 'Branch isolation error: no assigned branch for this portal.' } };
  }

  if (name === 'get_isp_overview') {
    const branchCode =
      tier === 'hq' && typeof rawArgs.branchCode === 'string'
        ? rawArgs.branchCode.trim().toUpperCase()
        : null;
    const requestedBranch = branchCode
      ? db.branches.find((b) => b.code.toUpperCase() === branchCode)
      : null;

    const targetBranchId = tier === 'hq' ? requestedBranch?.id ?? null : ctx.actorBranchId;

    const customers = scopeByBranch(db.customers, ctx.actorRole, ctx.actorBranchId, targetBranchId);
    const complaints = scopeByBranch(db.complaints, ctx.actorRole, ctx.actorBranchId, targetBranchId);
    const ncrRequests = scopeByBranch(
      db.ncrRequests ?? [],
      ctx.actorRole,
      ctx.actorBranchId,
      targetBranchId
    );
    const branchName = targetBranchId
      ? db.branches.find((b) => b.id === targetBranchId)?.name ?? 'Branch'
      : 'All Branches (Central HQ)';

    // Staff roles get strictly non-financial operational counts
    if (tier === 'staff') {
      const leads = scopeByBranch(db.salesLeads, ctx.actorRole, ctx.actorBranchId, targetBranchId);
      const projects = scopeByBranch(db.projects, ctx.actorRole, ctx.actorBranchId, targetBranchId);
      return {
        result: {
          scope: `${branchName} (Staff Operational View)`,
          customerCounts: {
            total: customers.length,
            active: customers.filter((c) => c.status === 'active').length,
            suspended: customers.filter((c) => c.status === 'suspended').length,
            pending: customers.filter((c) => c.status === 'pending').length,
          },
          openComplaints: complaints.filter(
            (c) => c.status === 'open' || c.status === 'in_progress'
          ).length,
          pendingNcrRequests: ncrRequests.filter(
            (n) =>
              n.status === 'new' ||
              n.status === 'assigned' ||
              n.status === 'in_progress' ||
              n.status === 'delayed'
          ).length,
          openLeads: leads.filter((l) => l.status !== 'converted' && l.status !== 'lost').length,
          activeProjects: projects.filter((p) => p.status !== 'completed').length,
        },
      };
    }

    const invoices = scopeByBranch(db.invoices, ctx.actorRole, ctx.actorBranchId, targetBranchId);
    const expenses = scopeByBranch(db.expenses, ctx.actorRole, ctx.actorBranchId, targetBranchId);
    const pl = computeBranchProfitLoss(invoices, expenses, targetBranchId);

    // Fix cross-branch leak: strictly scope pendingApprovals to targetBranchId for branch managers
    const pendingApprovals = db.users.filter(
      (u) =>
        u.approvalStatus === 'pending' &&
        (targetBranchId === null ? tier === 'hq' : u.branchId === targetBranchId)
    ).length;

    const branchSummaries = db.branches
      .filter((b) =>
        tier === 'hq'
          ? targetBranchId === null || b.id === targetBranchId
          : b.id === ctx.actorBranchId
      )
      .map((b) => ({
        code: b.code,
        name: b.name,
        prefix: b.prefix,
        customers: db.customers.filter((c) => c.branchId === b.id).length,
        ...computeBranchProfitLoss(db.invoices, db.expenses, b.id),
      }));

    return {
      result: {
        scope: branchName,
        customerCounts: {
          total: customers.length,
          active: customers.filter((c) => c.status === 'active').length,
          suspended: customers.filter((c) => c.status === 'suspended').length,
          pending: customers.filter((c) => c.status === 'pending').length,
        },
        financialsPKR: pl,
        openComplaints: complaints.filter((c) => c.status === 'open' || c.status === 'in_progress')
          .length,
        pendingNcrRequests: ncrRequests.filter(
          (n) => n.status !== 'completed' && n.status !== 'cancelled'
        ).length,
        pendingApprovals,
        branchBreakdown: branchSummaries,
      },
    };
  }

  if (name === 'list_entities') {
    const entity = String(rawArgs.entity || '');
    if (!isCopilotEntityAllowed(ctx.actorRole, entity)) {
      return {
        result: {
          error: `Portal scope violation: entity "${entity}" is not accessible for role "${ctx.actorRole}".`,
        },
      };
    }

    const statusFilter =
      typeof rawArgs.statusFilter === 'string' ? rawArgs.statusFilter.trim().toLowerCase() : null;

    const filterStatus = <T extends { status?: string }>(rows: T[]) =>
      statusFilter ? rows.filter((r) => String(r.status || '').toLowerCase() === statusFilter) : rows;

    switch (entity) {
      case 'branches':
        return {
          result: db.branches
            .filter((b) => tier === 'hq' || b.id === ctx.actorBranchId)
            .map((b) => ({
              id: b.id,
              name: b.name,
              code: b.code,
              prefix: b.prefix,
              city: b.city,
              phone: b.phone,
              email: b.email,
              servicesSummary: b.servicesSummary ?? '',
              isActive: b.isActive,
            })),
        };
      case 'customers':
        return {
          result: filterStatus(scopeByBranch(db.customers, ctx.actorRole, ctx.actorBranchId)),
        };
      case 'invoices':
        return {
          result: filterStatus(scopeByBranch(db.invoices, ctx.actorRole, ctx.actorBranchId)),
        };
      case 'packages':
        return {
          result: scopeByBranch(db.packages, ctx.actorRole, ctx.actorBranchId),
        };
      case 'expenses':
        return {
          result: scopeByBranch(db.expenses, ctx.actorRole, ctx.actorBranchId),
        };
      case 'inventory':
        return {
          result: filterStatus(scopeByBranch(db.inventory, ctx.actorRole, ctx.actorBranchId)),
        };
      case 'complaints':
        return {
          result: filterStatus(scopeByBranch(db.complaints, ctx.actorRole, ctx.actorBranchId)),
        };
      case 'leads':
        return {
          result: filterStatus(scopeByBranch(db.salesLeads, ctx.actorRole, ctx.actorBranchId)),
        };
      case 'projects':
        return {
          result: filterStatus(scopeByBranch(db.projects, ctx.actorRole, ctx.actorBranchId)),
        };
      case 'ncr_requests':
        return {
          result: filterStatus(
            scopeByBranch(db.ncrRequests ?? [], ctx.actorRole, ctx.actorBranchId)
          ).map(({ cnicFrontDataUrl: _f, cnicBackDataUrl: _b, ...safe }) => safe),
        };
      default:
        return { result: { error: `Unknown entity: ${entity}` } };
    }
  }

  if (name === 'create_package') {
    if (!hasPermission(ctx.actorRole, 'packages.manage')) {
      return { result: { error: 'Permission denied: current role cannot manage packages.' } };
    }
    const branchCode =
      tier === 'hq' && typeof rawArgs.branchCode === 'string' && rawArgs.branchCode.trim()
        ? rawArgs.branchCode.trim().toUpperCase()
        : null;
    const branch = branchCode ? db.branches.find((b) => b.code.toUpperCase() === branchCode) : null;
    const targetBranchId = tier === 'hq' ? branch?.id ?? null : ctx.actorBranchId;

    const pkg = {
      id: nextId(db.packages),
      branchId: targetBranchId,
      name: String(rawArgs.name || 'New Package'),
      speedMbps: Math.max(1, Number(rawArgs.speedMbps) || 10),
      dataCapGb: Number(rawArgs.dataCapGb) > 0 ? Number(rawArgs.dataCapGb) : null,
      price: Math.max(100, Number(rawArgs.price) || 2500),
      validityDays: 30,
      taxPercent: Number(rawArgs.taxPercent) >= 0 ? Number(rawArgs.taxPercent) : 15,
      setupFee: Math.max(0, Number(rawArgs.setupFee) || 0),
      isActive: true,
    };
    db.packages.push(pkg);
    appendAudit(db, {
      branchId: targetBranchId,
      actorName: `${ctx.actorName} (AI Copilot)`,
      actorRole: ctx.actorRole,
      action: 'AI_CREATE_PACKAGE',
      entityType: 'package',
      entityId: pkg.id,
      details: `Created ${pkg.name} (${pkg.speedMbps}Mbps @ PKR ${pkg.price})`,
    });
    writeDb(db);
    return {
      result: { success: true, package: pkg },
      action: {
        tool: 'create_package',
        summary: `Created package "${pkg.name}" (${pkg.speedMbps}Mbps, PKR ${pkg.price})`,
        mutatedDb: true,
      },
    };
  }

  if (name === 'update_package') {
    if (!hasPermission(ctx.actorRole, 'packages.manage')) {
      return { result: { error: 'Permission denied: current role cannot edit packages.' } };
    }
    const pkg = db.packages.find((p) => p.id === Number(rawArgs.packageId));
    if (!pkg) {
      return { result: { error: `Package #${String(rawArgs.packageId)} not found.` } };
    }
    if (tier !== 'hq' && pkg.branchId !== ctx.actorBranchId) {
      return {
        result: {
          error:
            pkg.branchId === null
              ? 'Branch isolation violation: Global HQ packages can only be edited by Super Admin.'
              : 'Branch isolation violation: package belongs to another branch.',
        },
      };
    }
    if (typeof rawArgs.name === 'string' && rawArgs.name.trim()) pkg.name = rawArgs.name.trim();
    if (rawArgs.speedMbps !== undefined) pkg.speedMbps = Math.max(1, Number(rawArgs.speedMbps) || pkg.speedMbps);
    if (rawArgs.price !== undefined) pkg.price = Math.max(100, Number(rawArgs.price) || pkg.price);
    if (typeof rawArgs.description === 'string') pkg.description = rawArgs.description.trim();
    if (typeof rawArgs.isActive === 'boolean') pkg.isActive = rawArgs.isActive;
    appendAudit(db, {
      branchId: pkg.branchId,
      actorName: `${ctx.actorName} (AI Copilot)`,
      actorRole: ctx.actorRole,
      action: 'AI_UPDATE_PACKAGE',
      entityType: 'package',
      entityId: pkg.id,
      details: `Updated package ${pkg.name} (${pkg.speedMbps}Mbps @ PKR ${pkg.price})`,
    });
    writeDb(db);
    return {
      result: { success: true, package: pkg },
      action: {
        tool: 'update_package',
        summary: `Updated package "${pkg.name}"`,
        mutatedDb: true,
      },
    };
  }

  if (name === 'update_branch_services') {
    if (!hasPermission(ctx.actorRole, 'integrations.manage')) {
      return { result: { error: 'Permission denied: current role cannot update branch services.' } };
    }
    const requestedCode =
      tier === 'hq' && typeof rawArgs.branchCode === 'string'
        ? rawArgs.branchCode.trim().toUpperCase()
        : null;
    const branch = requestedCode
      ? db.branches.find((b) => b.code.toUpperCase() === requestedCode)
      : db.branches.find((b) => b.id === (ctx.actorBranchId ?? db.branches[0]?.id));
    if (!branch) {
      return { result: { error: 'Branch not found.' } };
    }
    if (tier !== 'hq' && branch.id !== ctx.actorBranchId) {
      return { result: { error: 'Branch isolation violation: cannot modify another branch.' } };
    }
    if (typeof rawArgs.servicesSummary === 'string') {
      branch.servicesSummary = rawArgs.servicesSummary.trim();
    }
    if (typeof rawArgs.phone === 'string' && rawArgs.phone.trim()) branch.phone = rawArgs.phone.trim();
    if (typeof rawArgs.email === 'string' && rawArgs.email.trim()) branch.email = rawArgs.email.trim();
    if (typeof rawArgs.address === 'string' && rawArgs.address.trim()) {
      branch.address = rawArgs.address.trim();
    }
    appendAudit(db, {
      branchId: branch.id,
      actorName: `${ctx.actorName} (AI Copilot)`,
      actorRole: ctx.actorRole,
      action: 'AI_UPDATE_BRANCH_SERVICES',
      entityType: 'branch',
      entityId: branch.prefix,
      details: `Updated services summary for ${branch.name}`,
    });
    writeDb(db);
    return {
      result: {
        success: true,
        branch: {
          id: branch.id,
          name: branch.name,
          code: branch.code,
          servicesSummary: branch.servicesSummary,
        },
      },
      action: {
        tool: 'update_branch_services',
        summary: `Updated services for ${branch.name}`,
        mutatedDb: true,
      },
    };
  }

  if (name === 'create_branch') {
    if (!hasPermission(ctx.actorRole, 'branches.manage') || tier !== 'hq') {
      return { result: { error: 'Permission denied: only Super Admin can create branches.' } };
    }
    const code = String(rawArgs.code || '').trim().toUpperCase();
    if (!code || db.branches.some((b) => b.code.toUpperCase() === code)) {
      return { result: { error: `Branch code "${code}" is invalid or already exists.` } };
    }
    const prefix = computeBranchPrefix(code);
    const branch = {
      id: nextId(db.branches),
      name: String(rawArgs.name),
      code,
      prefix,
      city: String(rawArgs.city),
      address: String(rawArgs.address),
      phone: String(rawArgs.phone),
      email: String(rawArgs.email),
      smtp: {
        host: 'smtp.nexgentelecom.pk',
        port: 587,
        username: `${code.toLowerCase()}@nexgentelecom.pk`,
        encryption: 'tls' as const,
        fromName: `NexGen ${String(rawArgs.city)} Desk`,
        fromAddress: `${code.toLowerCase()}@nexgentelecom.pk`,
        configured: false,
      },
      whatsapp: {
        phoneNumberId: '',
        displayPhone: String(rawArgs.phone),
        wabaId: '',
        coexistenceEnabled: true,
        connected: false,
        linkMode: 'web_qr' as const,
        qrStatus: 'disconnected' as const,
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
      socialLinks: {},
      allowedModules: [...ALL_BRANCH_MODULE_KEYS],
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    db.branches.push(branch);
    appendAudit(db, {
      branchId: branch.id,
      actorName: `${ctx.actorName} (AI Copilot)`,
      actorRole: ctx.actorRole,
      action: 'AI_CREATE_BRANCH',
      entityType: 'branch',
      entityId: branch.id,
      details: `Created branch ${branch.name} (${branch.prefix})`,
    });
    writeDb(db);
    return {
      result: { success: true, branch },
      action: {
        tool: 'create_branch',
        summary: `Created branch "${branch.name}" with prefix ${branch.prefix}`,
        mutatedDb: true,
      },
    };
  }

  if (name === 'generate_branch_invoices') {
    if (!hasPermission(ctx.actorRole, 'invoices.create')) {
      return { result: { error: 'Permission denied: current role cannot generate invoices.' } };
    }
    const code = String(rawArgs.branchCode || '').trim().toUpperCase();
    const billingMonth = String(rawArgs.billingMonth || '2026-12').trim();
    const branch = db.branches.find((b) => b.code.toUpperCase() === code);
    if (!branch) {
      return { result: { error: `Branch code "${code}" not found.` } };
    }
    if (tier !== 'hq' && ctx.actorBranchId !== branch.id) {
      return { result: { error: 'Branch isolation error: cannot generate invoices for another branch.' } };
    }
    const activeCustomers = db.customers.filter(
      (c) => c.branchId === branch.id && c.status === 'active'
    );
    const createdInvoices = [];
    for (const cust of activeCustomers) {
      const exists = db.invoices.some(
        (inv) =>
          inv.customerId === cust.id &&
          inv.billingMonth === billingMonth &&
          inv.status !== 'void'
      );
      if (exists) continue;
      const pkg = db.packages.find((p) => p.id === cust.packageId) ?? db.packages[0];
      const totals = calculateInvoiceTotals(pkg.price, pkg.taxPercent);
      const branchInvNums = db.invoices
        .filter((i) => i.branchId === branch.id)
        .map((i) => i.invoiceNumber);
      const invoiceNumber = generateInvoiceNumber(branch.prefix, billingMonth, branchInvNums);
      const issueDate = new Date().toISOString().slice(0, 10);
      const dueDate = computeRadiusExtensionDate(issueDate, 7, new Date());
      const inv = {
        id: nextId(db.invoices),
        branchId: branch.id,
        invoiceNumber,
        customerId: cust.id,
        billingMonth,
        ...totals,
        status: 'issued' as const,
        issueDate,
        dueDate,
      };
      db.invoices.push(inv);
      createdInvoices.push(inv);
    }
    appendAudit(db, {
      branchId: branch.id,
      actorName: `${ctx.actorName} (AI Copilot)`,
      actorRole: ctx.actorRole,
      action: 'AI_BULK_INVOICES',
      entityType: 'invoice',
      entityId: billingMonth,
      details: `Generated ${createdInvoices.length} invoices for ${branch.name}`,
    });
    writeDb(db);
    return {
      result: {
        success: true,
        generatedCount: createdInvoices.length,
        invoices: createdInvoices.map((i) => i.invoiceNumber),
      },
      action: {
        tool: 'generate_branch_invoices',
        summary: `Generated ${createdInvoices.length} invoice(s) for ${branch.name} (${billingMonth})`,
        mutatedDb: createdInvoices.length > 0,
      },
    };
  }

  if (name === 'set_customer_status') {
    if (!hasPermission(ctx.actorRole, 'customers.suspend')) {
      return { result: { error: 'Permission denied: cannot change customer status.' } };
    }
    const customerCode = String(rawArgs.customerCode || '').trim().toUpperCase();
    const targetStatus = rawArgs.status === 'suspended' ? 'suspended' : 'active';
    const customer = db.customers.find((c) => c.customerCode.toUpperCase() === customerCode);
    if (!customer) {
      return { result: { error: `Customer ${customerCode} not found.` } };
    }
    if (tier !== 'hq' && ctx.actorBranchId !== customer.branchId) {
      return { result: { error: 'Branch isolation error: customer belongs to another branch.' } };
    }
    customer.status = targetStatus;
    const session = db.radiusSessions.find((s) => s.customerId === customer.id);
    if (session) {
      session.status = targetStatus === 'active' ? 'active' : 'closed';
      session.sessionEnd = targetStatus === 'active' ? null : new Date().toISOString();
    }
    appendAudit(db, {
      branchId: customer.branchId,
      actorName: `${ctx.actorName} (AI Copilot)`,
      actorRole: ctx.actorRole,
      action: targetStatus === 'active' ? 'AI_ACTIVATE_CUSTOMER' : 'AI_SUSPEND_CUSTOMER',
      entityType: 'customer',
      entityId: customer.customerCode,
      details: String(rawArgs.reason || `Status updated to ${targetStatus}`),
    });
    writeDb(db);
    return {
      result: { success: true, customerCode: customer.customerCode, status: customer.status },
      action: {
        tool: 'set_customer_status',
        summary: `Set ${customer.customerCode} (${customer.name}) to ${targetStatus}`,
        mutatedDb: true,
      },
    };
  }

  return { result: { error: `Unsupported tool: ${name}` } };
}

export async function runAiManagementCopilot(req: CopilotRequest): Promise<{
  reply: string;
  actions: ActionExecuted[];
}> {
  const tier = getCopilotRoleTier(req.actorRole);
  if (tier === 'none') {
    throw new Error('AI Copilot is not available for this portal.');
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your Gemini API key in the AI Studio Settings > Secrets panel to enable the AI Operations & Upgrade Copilot.'
    );
  }

  const db = readDb();
  const branchName = req.actorBranchId
    ? db.branches.find((b) => b.id === req.actorBranchId)?.name ?? `Branch #${req.actorBranchId}`
    : 'ALL (Central HQ)';

  const scopedTools = buildToolsForRole(req.actorRole);

  const scopeRules =
    tier === 'hq'
      ? 'SCOPE: Central HQ Super Admin. You have full multi-branch visibility, financial oversight, branch creation, package/service management, invoice generation, and platform architecture upgrade support.'
      : tier === 'branch'
        ? `SCOPE: Branch Manager strictly locked to "${branchName}". ONLY discuss or modify data belonging to this branch. NEVER disclose, estimate, or reference other branches, HQ financials, or global pending approvals. You cannot create branches or edit Global HQ packages.`
        : `SCOPE: Staff Operations strictly locked to "${branchName}" (read-only). ONLY answer questions about your branch's customers, complaints, leads, NCR requests, inventory, packages, and projects. NEVER discuss revenue, expenses, profit/loss, invoices, salaries, other branches, or attempt database changes.`;

  const systemInstruction = `You are the NexGen Telecommunication Pvt Ltd AI Copilot embedded inside the ${tier === 'hq' ? 'Super Admin HQ' : tier === 'branch' ? 'Branch Manager' : 'Staff Operations'} Portal.
Active Operator: ${req.actorName} | Role: ${req.actorRole} | Assigned Branch: ${branchName}.

${scopeRules}

Always cite real records and exact codes from tool outputs. Never fabricate database records.`;

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const historyContext = (req.history ?? [])
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Operator' : 'Copilot'}: ${m.text}`)
    .join('\n');

  const fullPrompt = historyContext
    ? `Recent conversation:\n${historyContext}\n\nCurrent Operator Request:\n${req.prompt}`
    : req.prompt;

  const actions: ActionExecuted[] = [];

  let interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: fullPrompt,
    system_instruction: systemInstruction,
    tools: scopedTools,
  });

  for (let round = 0; round < 5; round++) {
    const calls = (interaction.steps ?? []).filter(
      (step): step is Extract<typeof step, { type: 'function_call' }> =>
        step.type === 'function_call'
    );
    if (calls.length === 0) break;

    const resultSteps = calls.map((call) => {
      const args =
        call.arguments && typeof call.arguments === 'object'
          ? (call.arguments as Record<string, unknown>)
          : {};
      const exec = executeTool(call.name, args, {
        actorRole: req.actorRole,
        actorBranchId: req.actorBranchId,
        actorName: req.actorName,
      });
      if (exec.action) {
        actions.push(exec.action);
      }
      return {
        type: 'function_result' as const,
        call_id: call.id,
        name: call.name,
        result: JSON.stringify(exec.result),
      };
    });

    interaction = await ai.interactions.create({
      model: 'gemini-helium',
      previous_interaction_id: interaction.id,
      input: resultSteps,
      system_instruction: systemInstruction,
      tools: scopedTools,
    });
  }

  return {
    reply: interaction.output_text ?? 'Completed.',
    actions,
  };
}
