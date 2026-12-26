# Church Scheduling System (MVP)

Monthly serving roster for the English Sunday services (7:30 am and 5:00 pm) at
Wesley Methodist Church Sibu. Built by Team Fourmula for CSS3632.

Unlike the prototype, the MVP saves the church's data **online**, so every
coordinator sees the same members, absence dates and roster on any device, and
only approved coordinators can sign in.

## How it works

| Part | What it does |
|---|---|
| `public/index.html` | The page shell (HTML) |
| `public/css/app.css` | All the styles |
| `public/js/main.js` | Starts the app: loads the modules and runs their start-up steps in order |
| `public/js/shared/roster-rules.js` | Roles, service times, roster days and slot keys. Used by both the website and the server, so a rule is changed in one place |
| `public/js/core/` | Data, saving, dates, roster rules, roster generation, PDF and WhatsApp export |
| `public/js/app/router.js` | Which screen draws each page. A new screen is one line here |
| `public/js/app/clicks.js` | The one click listener for coordinator screens; each screen adds its buttons with `onClick` |
| `public/js/screens/` | One file per screen (roster, members, availability, events, profile…) |
| `public/js/ui/` | Pieces used by many screens (calendar, clock picker, sign in pop-up, menu, theme) |
| `public/js/auth/`, `public/js/events/`, `public/js/app/` | Sign in forms, click and form handlers, page start-up |
| `public/js/i18n/zh.js` | Chinese mode |
| `public/vendor/` | jsPDF, served from the site (no CDN) |
| `src/worker.js` | Cloudflare Worker: serves the app and sends each `/api/` request to its route file |
| `src/routes/auth.js` | Coordinator accounts: sign up, log in, profile, recovery codes, admin, activity log |
| `src/routes/state.js` | Loads and saves the church data (signed-in coordinators only) |
| `src/routes/volunteer.js` | Volunteer sign-in, serving days, away dates, public roster |
| `src/routes/prototype.js` | Shared coordinator list for the old GitHub Pages prototype (test database) |
| `src/lib/` | Small helpers shared by the route files: JSON replies, cookies, hashing |
| `wrangler.jsonc` | Cloudflare settings (app folder, database) |
| Cloudflare D1 | The database, created automatically on the first deploy |

## Adding a feature

Each change should touch one or two small files. The usual places:

| To add | Do this |
|---|---|
| A coordinator screen | Write `public/js/screens/<name>.js` with a function that returns the screen's HTML. Add one line to `SCREENS` in `public/js/app/router.js`, allow the name in `getRouteFromHash` (`public/js/core/state.js`) and add a nav link in `index.html`. |
| A button on a screen | In that screen's file, add `onClick('#my-button', function (el) { ... })` inside its `...Clicks()` function. Change data on `state`, then call `saveState()` and `render()`. |
| A roster rule (which days, which roles, how many slots) | Change `public/js/shared/roster-rules.js`. The page and the server both use it. |
| An API endpoint | Add it to the matching file in `src/routes/`, or write a new route file and add it to `ROUTES` in `src/worker.js`. |
| Chinese text | Add the English and Chinese pair to the word list in `public/js/i18n/zh.js`. The Chinese test (`tests/e2e/06-chinese.spec.js`) lists any English left on a screen. |
| A test | Flow tests go in `tests/e2e/`, rule tests in `tests/unit/`. Run `npm test` before opening a pull request. |

Start-up order matters only for code that runs when the page loads. `public/js/main.js` runs each module's start-up step (`init1`, `init2`, ...) in a fixed order; put new start-up code in the module it belongs to and call it from there.

## Coordinator accounts

- The **first person to sign up becomes Admin** (this should be Miss Tian).
- Everyone after that signs up, then waits until an admin taps **Approve** on
  the Coordinators page.
- Forgot password: each coordinator has a **recovery code** (see below).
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
npm install
npm run dev
```

## Automatic tests

```
npx playwright install chromium   # once
npm test
```

- `tests/unit/`: roster rules, no browser (a few seconds).
- `tests/e2e/`: the main flows in a real browser against a local server with a fresh, empty database
  (accounts, members, roster, publish, events, volunteers, public roster, Chinese mode).

GitHub runs both on every pull request (the **Tests** check). Do not merge while it is red.

## Staging (try a change before it goes live)

Every branch pushed to GitHub gets its own preview site from Cloudflare (the **Workers Builds** check on the pull
request links to it in the Cloudflare dashboard). Its address is
`https://<branch-name>-church-scheduling-mvp.bcs25090022.workers.dev`.

Previews use the separate test database `church-scheduling` (see `previews` in `wrangler.jsonc`), so trying a change
never touches the real church data. The preview starts with that database's own test accounts and data.

Only merging into `main` changes the live site.

## Volunteers (Sprint 1)

Volunteers do not create accounts. On the **Members** page a coordinator taps **Get link** and sends the
personal link on WhatsApp. Opening it signs that volunteer in on their phone for 60 days. Making a new link
stops the old one.

Volunteers can see their own serving dates, confirm them or say "I can't make it", tell the coordinator
which Sundays they are away, take open slots that fit them, and see the published roster.

Coordinators see replies on the **Replies** tab, publish the roster with **Publish roster**, and see each
slot's status and the latest volunteer updates on the Roster page.

Volunteer actions are stored in their own tables (`vol_away`, `vol_slots`, `vol_log`) and laid on top of
the coordinator's roster, so they never clash with a coordinator's save. Link tokens and sessions are stored
only as SHA-256 hashes (`volunteer_links`, `volunteer_sessions`). See `src/routes/volunteer.js`.

The app starts empty: there is no sample data.

## Calendar and special events (Sprint 2)

The roster is a month calendar. Each day with services shows how many roles are filled (green = all filled,
orange = needs people). Tap a day to see and change its roles.

Coordinators can tap any day and **Add a service or event** (name, time, and how many people for each role).
Generate fills events as well as Sunday services, and events show for volunteers and in the PDF.

People who are not signed in see the calendar with dates and counts only, never names
(`GET /api/public/calendar`). Names are shown only to coordinators and to volunteers through their link.

## Sign in pop-up and volunteer away dates (Sprint 3)

- **Sign in / Sign up** sits in the top-right corner. It opens a pop-up: **Coordinator** (log in or create an account) or **Volunteer**.
- **Volunteers** type their name (full name, or first name if only one member has it). No password. They can then mark the days they are away for this month or next month. The coordinator sees it under **Replies** and **Absence Dates**, so there is no need to collect it in a Google Sheet.
- A name sign-in can only send away dates. It cannot see other people's names or change the roster. Confirming or swapping dates still uses the personal link.
- 10 name tries per 15 minutes per device, to stop guessing.
- The public calendar: tap a date to see each service and which roles are filled or still need someone. No names.

## Availability (Sprint 4)

Problem it solves: the coordinator used to collect unavailable dates by WhatsApp and a Google Sheet, then schedule by hand.

- **Volunteers** (Sign in > Volunteer > type name) see a month calendar for this month and the next 2. Tap any date to mark "not available", tap again to undo. It saves straight away and shows "Saved at …". Optional reason per date. They see only their own information, including the days they serve.
- If they mark a date they are already rostered on, they are told "the coordinator will be told", and a red warning goes to the coordinator.
- **Coordinators** have one **Availability** tab (Replies is now part of it): a calendar with how many people are away each day, tap a date to see who and why, a live updates feed (refreshes every 30 seconds), who has and hasn't replied with a WhatsApp reminder, and the old form to add dates for someone who told them directly.
- The roster shows a red "Not available. Find someone else" on any slot whose person is not available. Generate never schedules someone on a day they are not available.

## Every day and every month

- **Services on** setting: Every day (7:30 am and 5:00 pm, 5 duties each), or Sundays only.
- Each month keeps its own roster. Moving to another month never erases the one before. Any month shows its duty boxes, so names can be added by hand before or without Generate.
- Generate fills Sundays and special events first, then other days, so the monthly limit is used where it matters most. Days that have already passed keep who was on them.

## Forgot password: recovery codes

No email is needed, so it costs nothing to run.

- When a coordinator creates an account, the app shows a **recovery code** once (like `K7QM-2XPA`). They save it or take a screenshot.
- **Forgot password?** on the log in page: type the email, the recovery code and a new password. The code is then used up, a new one is shown to save, and they are logged in.
- **My profile > Recovery code**: make a new code at any time (needs the current password). The old code stops working.
- Accounts made before recovery codes existed are asked to save one right after they log in.
- Only a hash of each code is stored. After 5 wrong tries for one email (or 10 from one device in an hour) the app waits 15 minutes.

## Forgot password by email

Coordinators type their email and get a link that works once, for 30 minutes. The email is sent by a small Google Apps Script in the team Gmail (`tools/reset-mail.gs`).

- Turned on by the Cloudflare secret `MAIL_URL` (the script's web app address). Keep it private.
- Without `MAIL_URL`, the app uses recovery codes instead.
