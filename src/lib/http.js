// Small helpers for reading requests and sending JSON replies. Used by every route file.

export function nowIso() { return new Date().toISOString(); }

export function json(body, status = 200, extraHeaders) {
  const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  if (extraHeaders) for (const [k, v] of Object.entries(extraHeaders)) headers.append(k, v);
  return new Response(JSON.stringify(body), { status, headers });
}

export function getCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > -1 && part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return null;
}

// Reject cross-site form posts: a write must come from this app's own page.
export function sameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true; // same-origin fetch from some browsers omits it on same-site requests
  return origin === new URL(request.url).origin;
}

export async function readJson(request) {
  try { return await request.json(); } catch (err) { return null; }
}
