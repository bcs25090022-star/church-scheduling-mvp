export function api(method, path, body) {
  var opts = { method: method, cache: 'no-store', credentials: 'same-origin', headers: { 'accept': 'application/json' } };
  if (body !== undefined) {
    opts.headers['content-type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  return fetch(path, opts).then(function (res) {
    return res.json().catch(function () { return {}; }).then(function (b) {
      return { status: res.status, ok: res.ok, body: b || {} };
    });
  });
}
