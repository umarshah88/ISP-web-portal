import type { InvoiceSettings, RecurringBillingConfig } from './types.ts';

export const DEFAULT_INVOICE_SETTINGS: InvoiceSettings = {
  customTitle: 'Tax Invoice / Payment Receipt',
  showLogo: true,
  showHqDetails: true,
  showCustomerEmail: true,
  showCustomerPhone: true,
  showCustomerAddress: true,
  showCustomerCnic: false,
  showPackageSpeed: true,
  showDiscount: true,
  showTax: true,
  showBankDetails: true,
  showPaymentTerms: true,
  showTransactionId: true,
  showPaidStamp: true,
  showSignatureLine: false,
  showFooterPage: true,
  termsText:
    'This is a computer-generated invoice. Keep this receipt for your billing record and support verification.',
  customFields: [],
};

export const DEFAULT_RECURRING_BILLING: RecurringBillingConfig = {
  enabled: false,
  dayOfMonth: 1,
  dueDaysAfterIssue: 10,
  autoSendEmail: true,
  autoSendWhatsApp: true,
  lastRunMonth: null,
};

export function resolveInvoiceSettings(raw?: Partial<InvoiceSettings> | null): InvoiceSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_INVOICE_SETTINGS, customFields: [] };
  const customFields = Array.isArray(raw.customFields)
    ? raw.customFields
        .slice(0, 12)
        .map((f) => ({
          label: String(f?.label ?? '').trim().slice(0, 60),
          value: String(f?.value ?? '').trim().slice(0, 180),
        }))
        .filter((f) => f.label && f.value)
    : [];
  return {
    customTitle:
      typeof raw.customTitle === 'string' && raw.customTitle.trim()
        ? raw.customTitle.trim().slice(0, 80)
        : DEFAULT_INVOICE_SETTINGS.customTitle,
    showLogo: raw.showLogo !== false,
    showHqDetails: raw.showHqDetails !== false,
    showCustomerEmail: raw.showCustomerEmail !== false,
    showCustomerPhone: raw.showCustomerPhone !== false,
    showCustomerAddress: raw.showCustomerAddress !== false,
    showCustomerCnic: Boolean(raw.showCustomerCnic),
    showPackageSpeed: raw.showPackageSpeed !== false,
    showDiscount: raw.showDiscount !== false,
    showTax: raw.showTax !== false,
    showBankDetails: raw.showBankDetails !== false,
    showPaymentTerms: raw.showPaymentTerms !== false,
    showTransactionId: raw.showTransactionId !== false,
    showPaidStamp: raw.showPaidStamp !== false,
    showSignatureLine: Boolean(raw.showSignatureLine),
    showFooterPage: raw.showFooterPage !== false,
    termsText:
      typeof raw.termsText === 'string'
        ? raw.termsText.trim().slice(0, 500)
        : DEFAULT_INVOICE_SETTINGS.termsText,
    customFields,
  };
}

export function resolveRecurringBillingConfig(
  raw?: Partial<RecurringBillingConfig> | null
): RecurringBillingConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_RECURRING_BILLING };
  const day = Number(raw.dayOfMonth);
  const due = Number(raw.dueDaysAfterIssue);
  return {
    enabled: Boolean(raw.enabled),
    dayOfMonth: Number.isFinite(day) && day >= 1 && day <= 28 ? Math.floor(day) : 1,
    dueDaysAfterIssue: Number.isFinite(due) && due >= 1 && due <= 60 ? Math.floor(due) : 10,
    autoSendEmail: raw.autoSendEmail !== false,
    autoSendWhatsApp: raw.autoSendWhatsApp !== false,
    lastRunMonth: typeof raw.lastRunMonth === 'string' ? raw.lastRunMonth : null,
  };
}

export const N8N_EVENT_OPTIONS = [
  { id: 'invoice_created', label: 'New Invoice Generated' },
  { id: 'invoice_paid', label: 'Payment Received / Paid Stamp' },
  { id: 'invoice_overdue', label: 'Overdue Billing Reminder' },
  { id: 'new_customer', label: 'New Customer Registered' },
  { id: 'complaint_created', label: 'New Support Ticket' },
  { id: 'news_alert', label: 'Breaking News / Blog Alert' },
] as const;

export function buildN8nWorkflowTemplate(params: {
  branchName: string;
  branchId: number;
  webhookPath: string;
}) {
  return {
    name: `NexGen ISP WhatsApp Automation — ${params.branchName}`,
    nodes: [
      {
        parameters: {
          httpMethod: 'POST',
          path: params.webhookPath,
          options: {},
        },
        name: 'NexGen Webhook',
        type: 'n8n-nodes-base.webhook',
        typeVersion: 2,
        position: [220, 300],
      },
      {
        parameters: {
          jsCode:
            "const body = $input.first().json.body || $input.first().json;\nconst phone = String(body.phone || body.data?.phone || '').replace(/[^0-9]/g, '');\nconst text = body.message || `NexGen Update (${body.event}): ${JSON.stringify(body.data || {})}`;\nreturn [{ json: { phone, text, event: body.event, branchId: body.branchId } }];",
        },
        name: 'Format WhatsApp Message',
        type: 'n8n-nodes-base.code',
        typeVersion: 2,
        position: [460, 300],
      },
      {
        parameters: {
          method: 'POST',
          url: 'https://YOUR_WHATSAPP_PROVIDER_ENDPOINT/send-message',
          sendBody: true,
          jsonBody:
            '={{ { "to": $json.phone, "message": $json.text, "branchId": $json.branchId } }}',
          options: {},
        },
        name: 'Send WhatsApp Message',
        type: 'n8n-nodes-base.httpRequest',
        typeVersion: 4.2,
        position: [720, 300],
      },
    ],
    connections: {
      'NexGen Webhook': {
        main: [[{ node: 'Format WhatsApp Message', type: 'main', index: 0 }]],
      },
      'Format WhatsApp Message': {
        main: [[{ node: 'Send WhatsApp Message', type: 'main', index: 0 }]],
      },
    },
    active: false,
    meta: { branchId: params.branchId, template: 'nexgen-isp-whatsapp-v1' },
  };
}
