// Church Scheduling System - Cloudflare Worker
// Serves the app from /public and the shared-data API at /api/state (stored in D1).
import { onRequestGet, onRequestPut } from '../functions/api/state.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/state') {
      if (request.method === 'GET') return onRequestGet({ request, env });
      if (request.method === 'PUT') return onRequestPut({ request, env });
      return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, PUT' } });
    }
    return env.ASSETS.fetch(request);
  }
};
