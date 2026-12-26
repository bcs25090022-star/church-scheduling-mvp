// Sends one email through Gmail (or any SMTP server that accepts implicit TLS on port 465).
// Uses Cloudflare TCP sockets, no extra packages.
//
// Either one secret: MAIL_URL, the web app address of tools/reset-mail.gs (Google Apps Script)
// or two secrets on the Worker (Cloudflare dashboard > Settings > Variables and Secrets):
//   SMTP_USER  the Gmail address, e.g. wesleyroster@gmail.com
//   SMTP_PASS  a Gmail App password (16 letters, needs 2-Step Verification on that Gmail)
// Optional: SMTP_HOST (default smtp.gmail.com), MAIL_NAME (default "Church Scheduling System").
//
// For local testing only: DEV_MAIL=1 keeps emails in the dev_outbox table instead of sending.

import { connect } from 'cloudflare:sockets';

export function mailReady(env) {
  return env.DEV_MAIL === '1' || !!env.MAIL_URL || !!(env.SMTP_USER && env.SMTP_PASS);
}

function b64(s) {
  return btoa(String.fromCharCode.apply(null, new TextEncoder().encode(s)));
}

// Encoded word for non-ASCII header text
function headerText(s) {
  return /^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + b64(s) + '?=';
}

export async function sendMail(env, to, subject, text) {
  if (!/^[^\s<>,;]+@[^\s<>,;]+$/.test(to)) throw new Error('not an email address');
  if (env.DEV_MAIL === '1') {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS dev_outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, to_addr TEXT, subject TEXT, body TEXT)').run();
    await env.DB.prepare('INSERT INTO dev_outbox (at, to_addr, subject, body) VALUES (?, ?, ?, ?)')
      .bind(new Date().toISOString(), to, subject, text).run();
    return;
  }
  if (env.MAIL_URL) {
    // The script writes the email itself; it only needs the address and the link
    const link = (text.match(/https?:\/\/\S+#reset=[0-9a-f]{64}/) || [''])[0];
    const res = await fetch(env.MAIL_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ to: to, link: link }), redirect: 'follow' });
    const out = await res.json().catch(function () { return {}; });
    if (!res.ok || !out.ok) throw new Error('mail script answered ' + res.status);
    return;
  }
  const host = env.SMTP_HOST || 'smtp.gmail.com';
  const from = env.SMTP_USER;
  const name = env.MAIL_NAME || 'Church Scheduling System';
  const socket = connect({ hostname: host, port: 465 }, { secureTransport: 'on' });
  const writer = socket.writable.getWriter();
  const reader = socket.readable.getReader();
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  let buf = '';

  // Read one full SMTP reply (handles multi-line "250-" replies)
  async function reply() {
    for (;;) {
      const lines = buf.split('\r\n');
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d{3} /.test(lines[i])) {
          const code = parseInt(lines[i].slice(0, 3), 10);
          buf = lines.slice(i + 1).join('\r\n');
          return { code: code, line: lines[i] };
        }
      }
      const r = await reader.read();
      if (r.done) throw new Error('SMTP connection closed');
      buf += dec.decode(r.value, { stream: true });
    }
  }
  async function cmd(line, ok) {
    await writer.write(enc.encode(line + '\r\n'));
    const r = await reply();
    if (ok.indexOf(r.code) === -1) throw new Error('SMTP ' + r.line);
    return r;
  }

  try {
    let r = await reply();
    if (r.code !== 220) throw new Error('SMTP ' + r.line);
    await cmd('EHLO church-scheduling', [250]);
    await cmd('AUTH LOGIN', [334]);
    await cmd(b64(from), [334]);
    await cmd(b64(env.SMTP_PASS), [235]);
    await cmd('MAIL FROM:<' + from + '>', [250]);
    await cmd('RCPT TO:<' + to + '>', [250, 251]);
    await cmd('DATA', [354]);
    const body = text.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
    const msg = [
      'From: ' + headerText(name) + ' <' + from + '>',
      'To: <' + to + '>',
      'Subject: ' + headerText(subject),
      'Date: ' + new Date().toUTCString(),
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      b64(body).replace(/.{76}/g, '$&\r\n')
    ].join('\r\n');
    await writer.write(enc.encode(msg + '\r\n.\r\n'));
    r = await reply();
    if (r.code !== 250) throw new Error('SMTP ' + r.line);
    await cmd('QUIT', [221]).catch(function () {});
  } finally {
    try { await socket.close(); } catch (e) { /* already closed */ }
  }
}
