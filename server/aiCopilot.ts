import { GoogleGenAI } from '@google/genai';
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

const copilotTools = [
  {
    type: 'function' as const,
    name: 'get_isp_overview',
    description:
      'Get live branch-scoped KPIs, revenue, expenses, net margin, active/suspended customer counts, pending approvals, and open complaints.',
    parameters: {
      type: 'object',
      properties: {
        branchCode: {
          type: 'string',
          description: 'Optional branch code filter like MAIN, BGT, SLW. Omit for all allowed branches.',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'list_entities',
    description:
      'List live records from the ISP database (customers, invoices, packages, expenses, inventory, complaints, leads, projects, branches).',
    parameters: {
      type: 'object',
      properties: {
        entity: {
          type: 'string',
          enum: [
            'branches',
            'customers',
            'invoices',
            'packages',
            'expenses',
            'inventory',
            'complaints',
            'leads',
            'projects',
          ],
          description: 'The table/module to query.',
        },
        statusFilter: {
          type: 'string',
          description: 'Optional status filter (e.g. overdue, issued, active, suspended, open, pending).',
        },
      },
      required: ['entity'],
    },
  },
  {
    type: 'function' as const,
    name: 'create_package',
    description: 'Create a new internet service package globally or scoped to a specific branch.',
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
        branchCode: {
          type: 'string',
          description: 'Optional branch code (e.g. BGT, SLW). Omit for global package.',
        },
      },
      required: ['name', 'speedMbps', 'price'],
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
    description: 'Generate monthly invoices for all active customers in a branch who do not yet have an invoice for that billing month.',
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
    description: 'Activate or suspend a customer by customerCode (e.g. NGT-BGT-00002), updating RADIUS session state.',
    parameters: {
      type: 'object',
      properties: {
        customerCode: { type: 'string', description: 'Customer code like NGT-BGT-00001' },
        status: { type: 'string', enum: ['active', 'suspended'], description: 'Target customer status' },
        reason: { type: 'string', description: 'Reason for status change' },
      },
      required: ['customerCode', 'status'],
    },
  },
];

function executeTool(
  name: string,
  rawArgs: Record<string, unknown>,
  ctx: { actorRole: UserRole; actorBranchId: number | null; actorName: string }
): { result: unknown; action?: ActionExecuted } {
  const db = readDb();

  if (name === 'get_isp_overview') {
    const branchCode = typeof rawArgs.branchCode === 'string' ? rawArgs.branchCode.trim().toUpperCase() : null;
    const requestedBranch = branchCode
      ? db.branches.find((b) => b.code.toUpperCase() === branchCode)
      : null;

    const targetBranchId =
      ctx.actorRole === 'super-admin'
        ? requestedBranch?.id ?? null
        : ctx.actorBranchId;

    const customers = scopeByBranch(db.customers, ctx.actorRole, ctx.actorBranchId, targetBranchId);
    const invoices = scopeByBranch(db.invoices, ctx.actorRole, ctx.actorBranchId, targetBranchId);
    const expenses = scopeByBranch(db.expenses, ctx.actorRole, ctx.actorBranchId, targetBranchId);
    const complaints = scopeByBranch(db.complaints, ctx.actorRole, ctx.actorBranchId, targetBranchId);
    const pl = computeBranchProfitLoss(invoices, expenses, targetBranchId);

    const branchSummaries = db.branches
      .filter((b) => ctx.actorRole === 'super-admin' || b.id === ctx.actorBranchId)
      .map((b) => ({
        code: b.code,
        name: b.name,
        prefix: b.prefix,
        customers: db.customers.filter((c) => c.branchId === b.id).length,
        ...computeBranchProfitLoss(db.invoices, db.expenses, b.id),
      }));

    return {
      result: {
        scope: targetBranchId
          ? db.branches.find((b) => b.id === targetBranchId)?.name ?? 'Branch'
          : 'All Branches (Central HQ)',
        customerCounts: {
          total: customers.length,
          active: customers.filter((c) => c.status === 'active').length,
          suspended: customers.filter((c) => c.status === 'suspended').length,
          pending: customers.filter((c) => c.status === 'pending').length,
        },
        financialsPKR: pl,
        openComplaints: complaints.filter((c) => c.status === 'open' || c.status === 'in_progress').length,
        pendingApprovals: db.users.filter((u) => u.approvalStatus === 'pending').length,
        branchBreakdown: branchSummaries,
      },
    };
  }

  if (name === 'list_entities') {
    const entity = String(rawArgs.entity || '');
    const statusFilter =
      typeof rawArgs.statusFilter === 'string' ? rawArgs.statusFilter.trim().toLowerCase() : null;

    const filterStatus = <T extends { status?: string }>(rows: T[]) =>
      statusFilter ? rows.filter((r) => String(r.status || '').toLowerCase() === statusFilter) : rows;

    switch (entity) {
      case 'branches':
        return {
          result: db.branches.filter((b) => ctx.actorRole === 'super-admin' || b.id === ctx.actorBranchId),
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
      default:
        return { result: { error: `Unknown entity: ${entity}` } };
    }
  }

  if (name === 'create_package') {
    if (!hasPermission(ctx.actorRole, 'packages.manage')) {
      return { result: { error: 'Permission denied: current role cannot manage packages.' } };
    }
    const branchCode =
      typeof rawArgs.branchCode === 'string' && rawArgs.branchCode.trim()
        ? rawArgs.branchCode.trim().toUpperCase()
        : null;
    const branch = branchCode ? db.branches.find((b) => b.code.toUpperCase() === branchCode) : null;
    const targetBranchId =
      ctx.actorRole === 'super-admin' ? branch?.id ?? null : ctx.actorBranchId;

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

  if (name === 'create_branch') {
    if (!hasPermission(ctx.actorRole, 'branches.manage')) {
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
    if (ctx.actorRole !== 'super-admin' && ctx.actorBranchId !== branch.id) {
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
    if (ctx.actorRole !== 'super-admin' && ctx.actorBranchId !== customer.branchId) {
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
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your Gemini API key in the AI Studio Settings > Secrets panel to enable the AI Operations & Upgrade Copilot.'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const systemInstruction = `You are the NexGen Telecommunication Pvt Ltd AI Operations & Architecture Copilot embedded inside the ISP Management Platform.
Active Operator: ${req.actorName} | Role: ${req.actorRole} | Scoped Branch ID: ${req.actorBranchId ?? 'ALL (Central HQ)'}.

Your dual mandate:
1. Live Operations Management: Use the provided function tools to inspect real database metrics, list customers/invoices/complaints/inventory/leads/projects, create packages or branches, generate monthly invoices, and suspend/activate customer RADIUS connections while strictly respecting branch isolation.
2. Platform Upgrades & Engineering Changes: When the user asks to upgrade, extend, or modify the codebase (for example adding new Laravel/TypeScript modules, JazzCash/EasyPaisa webhook handlers, FreeRADIUS SQL sync scripts, or UI enhancements), provide complete, production-ready, copy-pasteable TypeScript/React/Express or Laravel/PHP code grounded in NexGen's exact schema (branches with NGT/NGT-BGT/NGT-SLW prefixes, branch-scoped customers, invoices, expenses, inventory, RADIUS bridge, Meta WhatsApp Cloud API).

Always cite real PKR numbers and exact customer/invoice codes from tool outputs. Never fabricate database records.`;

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
    tools: copilotTools,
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
      tools: copilotTools,
    });
  }

  return {
    reply: interaction.output_text ?? 'Completed.',
    actions,
  };
}
