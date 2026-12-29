/**
 * RFC-4180 CSV helpers for bulk customer import/export with formula-injection protection.
 */

export const CUSTOMER_CSV_HEADERS = [
  'name',
  'email',
  'phone',
  'cnic',
  'address',
  'city',
  'packageName',
  'connectionType',
  'billingDay',
  'status',
  'radiusUsername',
] as const;

export function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '').replace(/\r\n/g, ' ').replace(/[\r\n]/g, ' ');
  // Guard against spreadsheet formula injection (CSV injection)
  if (/^[=+\-@\t]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvDocument(headers: readonly string[], rows: Array<Array<unknown>>): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headerLine, ...dataLines].join('\r\n');
}

export function buildCustomerExampleCsv(): string {
  return buildCsvDocument(CUSTOMER_CSV_HEADERS, [
    [
      'Tariq Mahmood',
      'tariq.mahmood@example.com',
      '03001234567',
      '38403-1234567-1',
      'House 14, Street 3, Satellite Town',
      'Sargodha',
      'Diamond 20 Mbps',
      'PPPoE',
      '1',
      'active',
      '',
    ],
    [
      'Sadia Bibi',
      'sadia.bibi@example.com',
      '03129876543',
      '38403-7654321-2',
      'Office 2, Main University Road',
      'Sargodha',
      'True 30 Mbps',
      'StaticIP',
      '5',
      'pending',
      '',
    ],
  ]);
}

export function parseCsvRecords(rawCsv: string): { headers: string[]; rows: Record<string, string>[] } {
  const input = String(rawCsv ?? '').replace(/^\uFEFF/, '');
  const matrix: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) matrix.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) matrix.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell !== '')) matrix.push(row);

  if (matrix.length === 0) return { headers: [], rows: [] };
  const headers = matrix[0].map((h) => h.trim());
  const rows = matrix.slice(1).map((cols) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = (cols[idx] ?? '').trim();
    });
    return obj;
  });
  return { headers, rows };
}

export function validateCustomerImportRow(
  row: Record<string, string>,
  rowIndex: number
):
  | {
      ok: true;
      data: {
        name: string;
        email: string;
        phone: string;
        cnic: string;
        address: string;
        city: string;
        packageName: string;
        connectionType: 'PPPoE' | 'Hotspot' | 'StaticIP';
        billingDay: number;
        status: 'active' | 'pending' | 'suspended';
        radiusUsername: string;
      };
    }
  | { ok: false; error: string } {
  const get = (key: string) => {
    const hit = Object.keys(row).find((k) => k.toLowerCase() === key.toLowerCase());
    return hit ? String(row[hit] ?? '').trim() : '';
  };
  const name = get('name').slice(0, 120);
  const email = get('email').toLowerCase().slice(0, 160);
  const phone = get('phone').slice(0, 30);
  const cnic = get('cnic').slice(0, 25);
  const address = get('address').slice(0, 250);
  const city = get('city').slice(0, 80);
  const packageName = get('packageName') || get('package');
  const connRaw = get('connectionType');
  const connectionType: 'PPPoE' | 'Hotspot' | 'StaticIP' =
    connRaw === 'Hotspot' || connRaw === 'StaticIP' ? connRaw : 'PPPoE';
  const dayNum = Number.parseInt(get('billingDay') || '1', 10);
  const billingDay = Number.isFinite(dayNum) && dayNum >= 1 && dayNum <= 28 ? dayNum : 1;
  const stRaw = get('status').toLowerCase();
  const status: 'active' | 'pending' | 'suspended' =
    stRaw === 'active' || stRaw === 'suspended' ? stRaw : 'pending';
  const radiusUsername = get('radiusUsername').slice(0, 80);

  if (name.length < 2) {
    return { ok: false, error: `Row ${rowIndex}: Name is required (min 2 chars).` };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: `Row ${rowIndex}: Valid email is required.` };
  }
  if (phone.replace(/\D/g, '').length < 10) {
    return { ok: false, error: `Row ${rowIndex}: Valid phone number is required.` };
  }
  return {
    ok: true,
    data: {
      name,
      email,
      phone,
      cnic,
      address: address || 'Imported Address',
      city,
      packageName,
      connectionType,
      billingDay,
      status,
      radiusUsername,
    },
  };
}
