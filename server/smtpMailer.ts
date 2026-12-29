import net from 'node:net';
import tls from 'node:tls';

export interface SmtpSendOptions {
  host: string;
  port: number;
  username: string;
  password: string;
  encryption: 'tls' | 'ssl' | 'none';
  fromName: string;
  fromAddress: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  timeoutMs?: number;
}

export interface SmtpSendResult {
  sent: boolean;
  error?: string;
  response?: string;
}

function sanitizeHeader(v: string): string {
  return String(v || '').replace(/[\r\n]+/g, ' ').trim();
}

function dotStuff(body: string): string {
  return body.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
}

function encodeMimeBody(options: SmtpSendOptions): string {
  const fromLine = options.fromName
    ? `"${sanitizeHeader(options.fromName).replace(/"/g, '')}" <${sanitizeHeader(options.fromAddress)}>`
    : sanitizeHeader(options.fromAddress);
  const boundary = `nexgen-${Date.now().toString(16)}`;
  const headers = [
    `From: ${fromLine}`,
    `To: <${sanitizeHeader(options.to)}>`,
    `Subject: ${sanitizeHeader(options.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `MIME-Version: 1.0`,
  ];
  if (options.html) {
    headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
    return [
      ...headers,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: 8bit',
      '',
      options.text,
      '',
      `--${boundary}`,
      'Content-Type: text/html; charset=utf-8',
      'Content-Transfer-Encoding: 8bit',
      '',
      options.html,
      '',
      `--${boundary}--`,
      '',
    ].join('\r\n');
  }
  headers.push('Content-Type: text/plain; charset=utf-8');
  return [...headers, '', options.text, ''].join('\r\n');
}

function isBlockedHost(host: string): boolean {
  const h = host.trim().toLowerCase();
  if (!h || h === '169.254.169.254' || h === 'metadata.google.internal') return true;
  if (!/^[a-z0-9.-]+$/i.test(h)) return true;
  return false;
}

/**
 * Lightweight zero-dependency SMTP client supporting SSL (465), STARTTLS (587), and plain (25).
 */
export async function sendSmtpEmail(options: SmtpSendOptions): Promise<SmtpSendResult> {
  const host = options.host.trim();
  const port = Number(options.port) || (options.encryption === 'ssl' ? 465 : 587);
  if (isBlockedHost(host)) {
    return { sent: false, error: 'Invalid or blocked SMTP hostname.' };
  }
  if (!options.username || !options.password) {
    return { sent: false, error: 'SMTP username and password are both required.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(options.to)) {
    return { sent: false, error: 'Invalid recipient email address.' };
  }
  const timeoutMs = options.timeoutMs ?? 12_000;

  return new Promise<SmtpSendResult>((resolve) => {
    let settled = false;
    let socket: net.Socket | tls.TLSSocket;
    let buffer = '';
    let pending: ((line: { code: number; text: string }) => void) | null = null;

    const finish = (result: SmtpSendResult) => {
      if (settled) return;
      settled = true;
      try {
        socket?.destroy();
      } catch {
        // ignore
      }
      resolve(result);
    };

    const timer = setTimeout(() => {
      finish({ sent: false, error: `SMTP connection timed out after ${timeoutMs}ms.` });
    }, timeoutMs);

    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (/^\d{3} /.test(line) && pending) {
          const cb = pending;
          pending = null;
          cb({ code: Number(line.slice(0, 3)), text: line });
        }
      }
    };

    const waitResp = (): Promise<{ code: number; text: string }> =>
      new Promise((res) => {
        pending = res;
      });

    const cmd = async (line: string, expectCodes: number[]) => {
      const p = waitResp();
      socket.write(`${line}\r\n`);
      const resp = await p;
      if (!expectCodes.includes(resp.code)) {
        throw new Error(`SMTP error for "${line.split(' ')[0]}": ${resp.text}`);
      }
      return resp;
    };

    const runSession = async () => {
      try {
        const greet = await waitResp();
        if (greet.code !== 220) {
          throw new Error(`Unexpected SMTP greeting: ${greet.text}`);
        }
        await cmd('EHLO nexgentele.local', [250]);

        if (options.encryption === 'tls' && !(socket instanceof tls.TLSSocket)) {
          await cmd('STARTTLS', [220]);
          socket.removeListener('data', onData);
          const tlsSocket = tls.connect({
            socket,
            servername: host,
            rejectUnauthorized: true,
          });
          await new Promise<void>((res, rej) => {
            tlsSocket.once('secureConnect', () => res());
            tlsSocket.once('error', rej);
          });
          socket = tlsSocket;
          socket.on('data', onData);
          socket.on('error', (err) => finish({ sent: false, error: err.message }));
          await cmd('EHLO nexgentele.local', [250]);
        }

        await cmd('AUTH LOGIN', [334]);
        await cmd(Buffer.from(options.username, 'utf8').toString('base64'), [334]);
        await cmd(Buffer.from(options.password, 'utf8').toString('base64'), [235]);
        await cmd(`MAIL FROM:<${sanitizeHeader(options.fromAddress)}>`, [250]);
        await cmd(`RCPT TO:<${sanitizeHeader(options.to)}>`, [250, 251]);
        await cmd('DATA', [354]);
        const dataDone = waitResp();
        socket.write(`${dotStuff(encodeMimeBody(options))}\r\n.\r\n`);
        const endResp = await dataDone;
        if (endResp.code !== 250) {
          throw new Error(`SMTP message rejected: ${endResp.text}`);
        }
        try {
          socket.write('QUIT\r\n');
        } catch {
          // ignore
        }
        clearTimeout(timer);
        finish({ sent: true, response: endResp.text });
      } catch (err) {
        clearTimeout(timer);
        finish({
          sent: false,
          error: err instanceof Error ? err.message : 'SMTP delivery failed.',
        });
      }
    };

    try {
      socket =
        options.encryption === 'ssl'
          ? tls.connect({ host, port, servername: host, rejectUnauthorized: true })
          : net.connect({ host, port });
      socket.on('data', onData);
      socket.on('error', (err) => {
        clearTimeout(timer);
        finish({ sent: false, error: err.message });
      });
      void runSession();
    } catch (err) {
      clearTimeout(timer);
      finish({ sent: false, error: err instanceof Error ? err.message : 'SMTP connect failed.' });
    }
  });
}
