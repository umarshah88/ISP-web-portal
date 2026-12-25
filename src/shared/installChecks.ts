export type InstallDbMode = 'json' | 'mysql' | 'postgres';

export interface InstallDbConfig {
  mode: InstallDbMode;
  host: string;
  port: number;
  database: string;
  username: string;
  password?: string;
}

export interface InstallCheckItem {
  id: string;
  category: 'runtime' | 'permissions' | 'dependencies' | 'integrations';
  label: string;
  status: 'ok' | 'warn' | 'fail';
  detail: string;
  required: boolean;
}

export function validateInstallDbConfig(
  input: Record<string, unknown>
): { valid: true; data: InstallDbConfig } | { valid: false; errors: string[] } {
  const modeRaw = String(input.mode || 'json').toLowerCase();
  const mode: InstallDbMode =
    modeRaw === 'mysql' || modeRaw === 'postgres' ? modeRaw : 'json';

  if (mode === 'json') {
    return {
      valid: true,
      data: {
        mode: 'json',
        host: 'localhost',
        port: 0,
        database: 'data/nexgen-db.json',
        username: 'local',
      },
    };
  }

  const errors: string[] = [];
  const host = String(input.host || '').trim();
  const portDefault = mode === 'mysql' ? 3306 : 5432;
  const port = Number(input.port || portDefault);
  const database = String(input.database || '').trim();
  const username = String(input.username || '').trim();
  const password = typeof input.password === 'string' ? input.password : '';

  if (!host || !/^[a-zA-Z0-9.-]+$/.test(host)) {
    errors.push('Valid database host (hostname or IPv4) is required.');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    errors.push('Database port must be between 1 and 65535.');
  }
  if (!database || database.length > 64) {
    errors.push('Database name is required.');
  }
  if (!username || username.length > 64) {
    errors.push('Database username is required.');
  }

  if (errors.length > 0) return { valid: false, errors };
  return {
    valid: true,
    data: { mode, host, port, database, username, password },
  };
}

export function validateInstallAdminInput(
  input: Record<string, unknown>
):
  | { valid: true; data: { name: string; email: string; password: string } }
  | { valid: false; errors: string[] } {
  const errors: string[] = [];
  const name = String(input.name || 'Central HQ Super Admin').trim();
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  const confirmPassword = String(input.confirmPassword || password);

  if (name.length < 2) errors.push('Admin name must be at least 2 characters.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.push('Please enter a valid Super Admin email address.');
  }
  if (password.length < 8) {
    errors.push('Super Admin password must be at least 8 characters.');
  }
  if (password !== confirmPassword) {
    errors.push('Password confirmation does not match.');
  }

  if (errors.length > 0) return { valid: false, errors };
  return { valid: true, data: { name, email, password } };
}
