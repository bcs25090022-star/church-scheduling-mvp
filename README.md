# Church Scheduling System (MVP)

Monthly serving roster for the English Sunday services (7:30 am and 5:00 pm) at
Wesley Methodist Church Sibu. Built by Team Fourmula for CSS3632.

Unlike the prototype, the MVP saves the church's data **online**, so every
coordinator sees the same members, absence dates and roster on any device, and
only invited people can sign in.

## How it works

| Part | What it does |
|---|---|
| `public/index.html` | The whole app (HTML, CSS, JavaScript) |
| `src/worker.js` | Cloudflare Worker: serves the app and the `/api/state` API |
| `functions/api/state.js` | Loads and saves the church data in the database |
| `wrangler.jsonc` | Cloudflare settings (app folder, database) |
| Cloudflare D1 | The database, created automatically on the first deploy |
| Cloudflare Access | Sign-in: invited emails get a one-time code, no passwords |

If two people save at the same time, the second person sees a message and the
latest data, so nobody silently overwrites someone else's work.

## Setup on Cloudflare (one time)

1. **Workers project:** Workers & Pages → Create application → import this
   GitHub repo. Keep the defaults (deploy command `npx wrangler deploy`).
   Every push to `main` deploys automatically, and the D1 database
   `church-scheduling-db` is created on the first deploy.
2. **Login:** Zero Trust → Access → Applications → Add → **Self-hosted** →
   domain = the `*.workers.dev` address → policy **Allow**, include **Emails**
   (list the coordinators) → login method **One-time PIN**. Until this is done,
   the app shows a warning that anyone with the link can see and change data.

## Run locally

```
npx wrangler dev
```
