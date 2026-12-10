// Lets Node load server files that import Cloudflare-only modules (e.g. cloudflare:sockets in src/mail.js).
// Those modules are replaced with empty stand-ins; rule tests never send mail.
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    if (spec.startsWith('cloudflare:')) return { url: 'data:text/javascript,export const connect = () => { throw new Error("not in tests"); };', shortCircuit: true };
    return next(spec, ctx);
  }
`));
