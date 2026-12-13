# Signature International Services: website and admin

| Folder      | What it is                                                                                           |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| `frontend/` | The public website and the admin area (React 19, Vite, React Router). See `frontend/README.md`.      |
| `server/`   | The API (Node.js, Express, Prisma, PostgreSQL): the services list, admin login and the activity log. |

Two admins can log in at `/admin` to add, edit, hide, delete and reorder the services and sub-services shown on the
website. Every change and every login is recorded in an activity log that cannot be edited or deleted.

## Who can log in

There is no public sign-up. The developer creates the first admin account once, when the site is set up (see
"Deploying"). From then on the client manages access from **Admins** in the admin area, without touching any settings:

- **Invite admin**: enter a name and email to get a one-time link, then send it by WhatsApp or email (buttons
  provided). The person opens it, chooses their own password and is logged in. Links expire after 48 hours.
- **Reset password**: creates the same kind of link for an admin who forgot their password.
- **Deactivate**: stops that person logging in straight away. They can be reactivated later.
- At most `MAX_ADMINS` admins (2 by default) can have access at once; an open invitation also takes a place.

Invitations, resets and deactivations all appear in the activity log.

## Run locally

You need Node.js 22.9 or newer and PostgreSQL (14 or newer).

### 1. Create the databases

```bash
createdb signature_dev    # for running the site
createdb signature_test   # used only by the tests, which wipe it
```

### 2. Set up and start the API

```bash
cd server
npm install
cp .env.example .env      # then fill it in, see "Environment variables" below
npm run db:migrate        # creates the tables
npm run db:seed           # loads the current services and creates the first admin from ADMIN1_* in .env
npm run dev               # http://localhost:4000
```

The seed only adds what is missing, so running it again never overwrites changes made in the admin area or resets a
password.

### 3. Start the website (in a second terminal)

```bash
cd frontend
npm install
npm run dev -- --port 5174   # http://localhost:5174
```

Vite forwards every `/api` request to `http://localhost:4000`, so the site and the API share one address locally and
the login cookie works without extra settings. Log in at <http://localhost:5174/admin/login> with the `ADMIN1_EMAIL`
and `ADMIN1_PASSWORD` from `server/.env`, then invite the second admin from **Admins**.

If the API is not running, the website still works: it shows the built-in services from
`frontend/src/data/services.js`.

### Tests

```bash
cd server
npm test     # applies migrations to signature_test, then runs the auth, admins, audit log and seed tests
```

Set `TEST_DATABASE_URL` to use a different test database. Its name must contain `test`, because the tests delete
its data.

## Environment variables

### API (`server/.env`, or the Render dashboard)

| Variable                                         | Purpose                                                                                                               |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                   | PostgreSQL connection string.                                                                                         |
| `JWT_SECRET`                                     | At least 32 random characters; signs the login cookie. Generate with `openssl rand -hex 32`.                          |
| `SITE_ORIGIN`                                    | The website address(es) allowed to call the API, comma separated, e.g. `https://www.example.co.uk`.                   |
| `PORT`                                           | Port to listen on (default 4000; Render sets it).                                                                     |
| `NODE_ENV`                                       | `production` on the live server. This also marks the login cookie `Secure` (HTTPS only).                              |
| `TRUST_PROXY`                                    | `1` on Render, `0` locally, so the visitor's real IP is used for rate limiting and the log.                           |
| `MAX_ADMINS`                                     | How many admins can have access at once (default 2).                                                                  |
| `ADMIN1_NAME`, `ADMIN1_EMAIL`, `ADMIN1_PASSWORD` | The first admin, created once by `npm run db:seed` (password 12+ characters). Optional `ADMIN2_…` works the same way. |

These `ADMIN…` values are only used once, to create the first account. After that, admins are managed from the
**Admins** page and nobody needs to edit this file.

### Website (`frontend/.env`, or the Render dashboard)

| Variable          | Purpose                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------- |
| `VITE_SERVER_URL` | Leave empty: the website reaches the API through its own `/api` address.                 |
| `VITE_SITE_URL`   | Live site address, used for `sitemap.xml`, `robots.txt` and Open Graph tags.             |
| `VITE_API_URL`    | Where the contact form posts. Leave empty to use the website's own `/api` (recommended). |
| `VITE_ENABLE_MAP` | `true` shows the Google Maps embed on the contact page.                                  |

Never commit `.env` files. Only the `.env.example` files, which hold placeholders, are in git.

## Contact details

The email, phone, WhatsApp number, address and opening hours are edited in the admin area under **Contact details**.
They appear on the Contact page, in the footer, in the mobile menu, on the map card and in the privacy policy. The seed
loads the starting values from `server/prisma/contact-data.json`; until an admin saves new ones, or if the API is down,
the website uses the values in `frontend/src/data/company.js`.

## Contact form email

The contact form posts to `POST /api/contact` (`server/src/routes/contact-form.js`). The server checks the fields,
limits each visitor to 5 messages an hour, ignores bots that fill the hidden "website" field, and emails the enquiry
through Brevo's HTTP API to `CONTACT_TO_EMAIL`, from `CONTACT_FROM_NAME <CONTACT_FROM_EMAIL>`, with reply-to set to the
visitor. Set `BREVO_API_KEY` in Render; the sender address must be verified in Brevo. Without a key, development only
logs the email (a dry run) and the live site asks visitors to email the company instead. Brevo errors are logged as
`[contact] Sending through Brevo failed: …`.

## How the services data works

- The API (`GET /api/services`) controls which services exist, their names, icons, order and visibility.
- The detailed page content (overview, what's included, process, FAQs, photos) stays in
  `frontend/src/data/services.js`, matched by slug.
- A service or sub-service added in the admin area has no detailed content yet, so its page shows the title,
  description, items and a "Contact us" button. To give it a full page, add an entry with the same slug to
  `services.js`.
- Changing a slug in the admin area changes the page's web address. Old links stop working, and the page loses its
  detailed content until `services.js` uses the new slug.
- The public list is cached for 60 seconds, so changes can take up to a minute to appear.
- `sitemap.xml` is built from `services.js` when the site is deployed, so services added in the admin area are not
  listed in it until that file is updated and the site redeployed.

## Security notes

- Admin logins use an httpOnly, `SameSite=Strict` cookie that lasts 8 hours; tokens are never stored in the browser's
  storage. In production the cookie is also `Secure`.
- Logging out removes the cookie. Because the token is stateless, a copy of it taken before logout would stay valid
  until it expires (8 hours). Deactivating an admin (`isActive = false`) blocks them immediately.
- Logins are limited to 5 failed attempts per 15 minutes per IP address. Failed attempts return the same message
  whether or not the email exists.
- Deleting a category or item is a soft delete: it disappears from the site and the admin list but stays in the
  database. Its slug stays reserved, so a new entry cannot reuse it.

## Deploying (Render)

`render.yaml` describes both services: the API (`signature-international-api`, a Node web service) and the website
(`signature-international`, a static site). In Render choose **New > Blueprint**, select this repository, and fill in
every variable marked "sync: false" when asked.

**Database.** Render's free PostgreSQL databases expire after a short trial period, so for a live site use
[Neon](https://neon.tech) (free tier), Supabase, or Render's paid PostgreSQL. With Neon, copy the connection string
with **connection pooling switched off** into `DATABASE_URL` (database migrations do not run through the pooler).

**Without a custom domain.** The website passes every `/api/...` request through to the API (the first rewrite in
`render.yaml`), so the browser only ever talks to the website's address and the login cookie works. Set
`SITE_ORIGIN` and `VITE_SITE_URL` to the website's address, for example `https://signature-international.onrender.com`.
If Render gives the API a different address from `signature-international-api.onrender.com` (the name was taken),
change the rewrite destination in `render.yaml` to match.

The API runs on Render's free plan for testing: it sleeps after 15 minutes without visitors, so the first page
load after that takes up to a minute. Switch `plan` to `starter` for the real launch.

After the first deploy, run the seed once. The free plan has no Shell tab, so run it from your own computer in the
`server` folder, pointing at the live database (the empty `ADMIN2_*` stop your local second admin being copied):

```bash
DATABASE_URL="<live connection string>" ADMIN1_NAME="…" ADMIN1_EMAIL="…" ADMIN1_PASSWORD="…" \
  ADMIN2_NAME= ADMIN2_EMAIL= ADMIN2_PASSWORD= npm run db:seed
```

This loads the services and contact details and creates the first admin account. Running it again is safe.

**Adding the domain later.** Add it to the website service under **Settings > Custom Domains**, then change
`SITE_ORIGIN` and `VITE_SITE_URL` to the new address and redeploy both services. The `/api` rewrite keeps working.
