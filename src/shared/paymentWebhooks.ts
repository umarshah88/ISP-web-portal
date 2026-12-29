export interface ParsedWebhookEvent {
  provider: 'jazzcash' | 'easypaisa';
  transactionRef: string;
  invoiceOrOrderRef: string;
  amountPKR: number;
  responseCode: string;
  paid: boolean;
  receivedHash: string;
  canonicalString: string;
  rawStatus: string;
}

/**
 * Builds the canonical sorted-key string required by JazzCash Integrity Salt HMAC-SHA256:
 * SALT&val1&val2&... sorted alphabetically by pp_* keys (excluding pp_SecureHash).
 */
export function buildJazzCashCanonicalString(
  params: Record<string, unknown>,
  integritySalt: string
): string {
  const keys = Object.keys(params)
    .filter((k) => k.startsWith('pp_') && k !== 'pp_SecureHash' && k !== 'pp_SecureHash2')
    .filter((k) => params[k] !== undefined && params[k] !== null && String(params[k]).trim() !== '')
    .sort((a, b) => a.localeCompare(b));
  const values = keys.map((k) => String(params[k]).trim());
  return [integritySalt, ...values].join('&');
}

export function parseJazzCashWebhookPayload(
  payload: Record<string, unknown>,
  integritySalt: string
): ParsedWebhookEvent {
  const responseCode = String(payload.pp_ResponseCode ?? payload.responseCode ?? '').trim();
  const txnRef = String(payload.pp_TxnRefNo ?? payload.txnRefNo ?? '').trim();
  const orderRef = String(payload.pp_BillReference ?? payload.billReference ?? txnRef).trim();
  const amountRaw = Number(payload.pp_Amount ?? payload.amount ?? 0);
  // JazzCash sends amount in paisa (x100) when using integer strings like "350000"
  const amountPKR =
    payload.pp_Amount !== undefined && Number.isInteger(amountRaw) && amountRaw >= 10000
      ? Math.round(amountRaw / 100)
      : Math.round(amountRaw);
  const receivedHash = String(payload.pp_SecureHash ?? payload.secureHash ?? '').trim().toUpperCase();
  const canonicalString = buildJazzCashCanonicalString(payload, integritySalt);
  const paid = responseCode === '000' || responseCode === '00' || String(payload.status || '').toLowerCase() === 'paid';

  return {
    provider: 'jazzcash',
    transactionRef: txnRef || `JC-${Date.now()}`,
    invoiceOrOrderRef: orderRef,
    amountPKR,
    responseCode,
    paid,
    receivedHash,
    canonicalString,
    rawStatus: String(payload.pp_ResponseMessage ?? responseCode ?? 'unknown'),
  };
}

/**
 * Builds canonical string for EasyPaisa IPN/Webhook HMAC-SHA256 verification.
 */
export function buildEasyPaisaCanonicalString(params: Record<string, unknown>): string {
  const keys = ['orderId', 'storeId', 'transactionAmount', 'transactionStatus', 'transactionId'] as const;
  return keys
    .map((k) => `${k}=${String(params[k] ?? '').trim()}`)
    .join('&');
}

export function parseEasyPaisaWebhookPayload(payload: Record<string, unknown>): ParsedWebhookEvent {
  const statusRaw = String(payload.transactionStatus ?? payload.status ?? '').trim().toUpperCase();
  const txnId = String(payload.transactionId ?? payload.paymentToken ?? '').trim();
  const orderId = String(payload.orderId ?? payload.billReference ?? txnId).trim();
  const amountPKR = Math.round(Number(payload.transactionAmount ?? payload.amount ?? 0));
  const receivedHash = String(payload.merchantHashedReq ?? payload.signature ?? '').trim().toUpperCase();
  const canonicalString = buildEasyPaisaCanonicalString(payload);
  const paid = statusRaw === 'PAID' || statusRaw === 'SUCCESS' || statusRaw === '0000' || statusRaw === 'COMPLETED';

  return {
    provider: 'easypaisa',
    transactionRef: txnId || `EP-${Date.now()}`,
    invoiceOrOrderRef: orderId,
    amountPKR,
    responseCode: statusRaw,
    paid,
    receivedHash,
    canonicalString,
    rawStatus: statusRaw || 'UNKNOWN',
  };
}
