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
| `functions/api/state.js` | Small server code: loads and saves the church data |
| Cloudflare Pages | Hosts the app and runs the server code |
| Cloudflare D1 | The database (the table is created automatically on first use) |
| Cloudflare Access | Sign-in: invited emails get a one-time code, no passwords |

If two people save at the same time, the second person sees a message and the
latest data, so nobody silently overwrites someone else's work.

## Setup on Cloudflare (one time)

1. **Pages project:** Workers & Pages → Create → **Pages** → Connect to Git →
   choose this repo. Framework preset: **None**, build command: *empty*,
   build output directory: **`public`**. Save and Deploy.
2. **Database:** Storage & Databases → **D1** → Create → name it
   `church-scheduling-db`.
3. **Connect them:** your Pages project → Settings → **Bindings** → Add →
   **D1 database** → variable name **`DB`** → choose `church-scheduling-db` →
   Save. Then Deployments → latest → **Retry deployment**.
4. **Login:** Zero Trust → Access → Applications → Add → **Self-hosted** →
   domain = your `*.pages.dev` address → policy **Allow**, include **Emails**
   (list the coordinators) → login method **One-time PIN**. Until this is done,
   the app shows a warning that anyone with the link can see and change data.

## Run locally

```
npx wrangler pages dev public --d1 DB=local-db
```
