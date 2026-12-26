// Church Scheduling System - Cloudflare Worker
// Serves the app (public/) and the API. Each /api/ area has its own file in routes/.
// To add an API area: write routes/<name>.js exporting a handler that returns a
// Response for its own paths and null for any other path, then add it to ROUTES.

import { json } from './lib/http.js';
import { handlePrototypeRoutes } from './routes/prototype.js';
import { handleVolunteerRoutes } from './routes/volunteer.js';
import { handleStateRoutes } from './routes/state.js';
import { handleAuthRoutes } from './routes/auth.js';
import { freshStartOnce } from './lib/fresh-start.js';

// Tried in this order; the first one that answers wins
const ROUTES = [handlePrototypeRoutes, handleVolunteerRoutes, handleStateRoutes, handleAuthRoutes];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path.startsWith('/api/')) {
      if (!env.DB) return json({ error: 'no_database' }, 500);
      try {
        await freshStartOnce(env.DB, !!env.PROTO_DB);
        for (const handle of ROUTES) {
          const res = await handle(request, env, path);
          if (res) return res;
        }
        return json({ error: 'not_found' }, 404);
      } catch (err) {
        console.error(err);
        return json({ error: 'server_error', message: 'Something went wrong on the server. Please try again.' }, 500);
      }
    }

    return env.ASSETS.fetch(request);
  }
};
