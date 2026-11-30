# Church Scheduling System (MVP)

Monthly serving roster for the English Sunday services (7:30 am and 5:00 pm) at
Wesley Methodist Church Sibu. Built by Team Fourmula for CSS3632.

Unlike the prototype, the MVP saves the church's data **online**, so every
coordinator sees the same members, absence dates and roster on any device, and
only approved coordinators can sign in.

## How it works

| Part | What it does |
|---|---|
| `public/index.html` | The whole app (HTML, CSS, JavaScript) |
| `src/worker.js` | Cloudflare Worker: serves the app and the API |
| `src/auth.js` | Coordinator accounts: sign up, log in, profile, approval, activity log |
| `functions/api/state.js` | Loads and saves the church data (signed-in coordinators only) |
| `wrangler.jsonc` | Cloudflare settings (app folder, database) |
| Cloudflare D1 | The database, created automatically on the first deploy |

## Coordinator accounts

- The **first person to sign up becomes Admin** (this should be Miss Tian).
- Everyone after that signs up, then waits until an admin taps **Approve** on
  the Coordinators page.
- Forgot password: an admin taps **Reset password** and sends the temporary
  password on WhatsApp; the coordinator chooses a new one at next login.
- Volunteers do not have accounts. They get the roster PDF.
- Passwords are hashed (PBKDF2-SHA256, 100,000 rounds); sessions last 14 days.

If two people save at the same time, the second person sees a message and the
latest data, so nobody silently overwrites someone else's work.

## Setup on Cloudflare (one time)

1. **Workers project:** Workers & Pages → Create application → import this
   GitHub repo. Keep the defaults (deploy command `npx wrangler deploy`).
   Every push to `main` deploys automatically, and the D1 database
   `church-scheduling-db` is created on the first deploy.
2. **First account:** open the app and sign up as the admin straight away,
   before sharing the link.

## Run locally

```
npx wrangler dev
```
