import { onRequestGet, onRequestPut } from '../functions/api/state.js';
import { handleAuthRoutes, json } from './auth.js';
import { handlePrototypeRoutes } from './prototype.js';
import { handleVolunteerRoutes } from './volunteer.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path.startsWith('/api/')) {
      if (!env.DB) return json({ error: 'no_database' }, 500);
      try {
        const proto = await handlePrototypeRoutes(request, env, path);
        if (proto) return proto;
        const vol = await handleVolunteerRoutes(request, env, path);
        if (vol) return vol;
        if (path === '/api/state') {
          if (request.method === 'GET') return await onRequestGet({ request, env });
          if (request.method === 'PUT') return await onRequestPut({ request, env });
          return json({ error: 'method_not_allowed' }, 405);
        }
        const res = await handleAuthRoutes(request, env, path);
        if (res) return res;
        return json({ error: 'not_found' }, 404);
      } catch (err) {
        console.error(err);
        return json({ error: 'server_error', message: 'Something went wrong on the server. Please try again.' }, 500);
      }
    }

    return env.ASSETS.fetch(request);
  }
};
