# Dizayr: Goal & Net Worth Planner (2026–2040)

Plan how much you want to make and spend every month from 2026 to 2040. Add property, vehicles, investments and status items, and watch your total earned, total spent, money left and net worth update in real time.

## Run it

```bash
npm install     # first time only
cp .env.example .env.local   # then fill in your Firebase values (see below)
npm run dev     # then open http://localhost:5173
```

Production build: `npm run build`, then `npm run preview`.

## How it works

- **Each month** has a *Goal to make*, a *Budget*, and an optional *Earned* amount. If Earned is left blank, the goal is used.
- **Running totals** (Total earned, Total spent, Money left) add up every month from January 2026 onward.
- **Items** have a kind: Land/Property, Vehicle, Investments, Status & Other and Travel to start with. Add, rename, recolour, reorder or delete kinds with **Edit kinds** (Assets, the sidebar, or the Add item window); there is always at least one. Each item is Appreciating (green), Depreciating (red) or Stable (blue). An item is blocked with an error if it would go over that month's budget.
- **Net worth** = money left + the current value of your items (using the yearly % you set).
- **Moving items:** drag an item to another month (hold **Ctrl** to copy, or drag onto a year tab to switch years). You can also use the Copy / Cut / Paste buttons, or the ⇄ "Move / copy to…" dialog, which can copy to several months at once.
- **Currency:** everything is entered and stored in Philippine Pesos (₱). A US dollar equivalent is shown under each amount, based on the rate in the header (default ₱62.70 = $1, so ₱100,000 ≈ $1,595). Change the rate any time.
- Money boxes accept `100k`, `1.5m` or `250,000`.
- **Accounts:** everyone signs in with Google. Data is saved automatically to their own account (Firestore document `users/{uid}`) and syncs across their devices. **Export** / **Import** still work for offline backups.
- **Saving never loses data, and never goes back to an old version:** every save is a transaction that reads the cloud's copy first and merges this device's changes into it (`src/lib/merge.ts`: whatever only one side changed is kept from that side; something is only removed when one side deleted it and the other didn't touch it). The merge is against the cloud's copy *as this version of the app sees it* (`seenData` in `src/store.ts`), so an older installed copy keeps anything a newer version added instead of deleting it. Each save carries `rev`, one above the copy it read, and the app ignores anything older than what it already has. Changes not saved yet (offline, tab closed, a failed save) are kept on the device (`src/lib/pending.ts`) and merged in the next time the app opens there. **Expenses are kept apart**, one document per month (`users/{uid}/expenseMonths/{YYYY-MM}`, see `src/lib/expenseMonths.ts`), so they never fill the 1 MB one document can hold. The main document lists each month with the `rev` it was last written with, and a save writes it and the changed months in one transaction; the app only reads months whose `rev` it doesn't have (the last whole copy is kept on the device, `src/lib/planCopy.ts`). An account moves over by itself with its first save after the rules are published (`v` 4). From then on, don't go back to a version of the app from before this: it can't read the months (nothing is lost, but expenses wouldn't show). `firestore.rules` require `v >= 3`, never lower than before, and `rev` = previous + 1, so a copy of the app from before (or a save one of them queued offline) can never write over newer data. **Deploy order:** push the app first and let the deploy finish, then publish `firestore.rules` (Firebase console → Firestore → Rules). The app saves either way meanwhile.
- **Updates:** an installed app checks `/version.json` when it opens, when it comes back on screen and every 15 minutes. Just opened (nothing touched yet) or back after a minute away, it updates by itself after saving; otherwise it offers "Update now".

## Modes: Wants and Needs

Modes come in two sections, each with its own button in the header that lists its modes. The first mode of each section is its main one (marked with a crown), and any open mode can take its place from **Manage**. Each section allows 1 mode on the free trial, and unlimited on Yearly or Lifetime (`modeLimit` in `src/billing.ts`). **Wants** is the long-term plan (months, items, net worth, setups). **Needs** is everyday spending, laid out like the Overview: months show in 3 columns by default (pinch, Ctrl + scroll or the buttons zoom in to 2 or 1) and open into their weeks (always four: the 1st–7th, 8th–14th, 15th–21st, and the 22nd to the month's last day), and each week has its own items. Adding asks for a colour-coded category (Groceries, Transport…). Each month has a budget, with a usual one every month starts with. A Needs mode keeps its own items, apart from Expenses: an item only counts there once it's ticked (one by one, by week or by month), and it then stays the same on both sides until it's unticked. Expenses from before can be brought in with **Bring in from Expenses**. Needs modes are always green with a basket icon, and green is used for no Wants mode. See `src/lib/needs.ts`.

## Journal

A page per day, up to 2070, in the side menu under **Journal** (year → month → day calendar, sleep tracker with naps, journal with automatic time stamps, Grateful For + Goals, daily habits with sub-tasks, and Extras with tables). Every heading can be renamed; the journal, grateful and Extras boxes have formatting (size, bold, colour, highlight, headings, lists, tables).

- **Each new day** starts with sleep, the journal, grateful for and habit ticks cleared; Extras carry over from the last day written, and so do things to do, weekly goals and monthly goals that aren't done (with a small note of when they're from). Ticked ones are cleared the next day, when the week ends, and when the month ends (`carryFrom` in `src/lib/journal.ts`). Clearing a day keeps its Extras and unfinished to-dos and goals, so they still carry over. Today is checked against the day before it whenever it's opened, so anything that arrived or was added late still comes in (`followPrev` in `src/journalCloud.ts`); a small copy button under the goals and Extras does it by hand (it can be hidden, and shown again from the ⋯ menu). Headings and the habit list are one shared format that today and every later day follow; a past day keeps the format it had.
- **Saved apart from the plan**, one Firestore document per day (`users/{uid}/journal/{YYYY-MM-DD}`), plus `users/{uid}/journalMeta/template` (the format) and `journalMeta/m-YYYY-MM` (a small summary per month for the calendar), so it never runs into the 1 MB document limit and costs the same per day for every account. See `src/journalCloud.ts`.
- **Never lost, also offline:** every edit is kept on the device (IndexedDB), with the version it was made from, until the cloud confirms it. Every save is a transaction that reads the cloud's copy and merges into it: when two devices changed the same part (one of them offline, say), writing keeps the lines of both (`src/lib/mergeText.ts`) and lists keep the tasks of both. Only where both set the very same thing (the same bedtime) does the newest edit win, and the versions from before are kept in `journalHistory`. Waiting edits are sent as soon as the connection is back while the app is open, or the next time it's opened. The last month's days are kept on each device so they open offline. The page's ⋯ menu downloads or restores a journal backup.
- **Deploy:** publish `firestore.rules` (they now include the journal) after the app is deployed. Until they're published, what they turn down stays on the device and is retried (every few minutes, and when the app is back on screen or online), while everything else keeps syncing both ways: a turned-down save never stops a device from receiving the others' changes. Rules from before monthly goals turn down any day that has them: the rest of each day is then sent without them, and they follow once the rules are published.

## Settings

Press your profile picture → **Settings** (or Settings in the side menu). It has its own address (`#settings/appearance`), so Back works and a reload stays put. Settings are saved with the account and are the same on every device, in the installed app and on the website: accent colour, week start, clock, header buttons, side menu, text size, motion, blur, glow, start page, backup reminder, and the choices pages remember (calendar view, journal layout, which side menu blocks and plans are open, hidden charts, columns…, in `prefs.views`, see `src/views.ts`). Only what can't mean anything on another device stays on each one: reminders (each device asks for permission to notify), the quick Hide amounts switch, when a backup was last downloaded there, the page you're on, and the last choice picked in a form. See `src/lib/prefs.ts`.

## Setup: Google login and cloud saving (Firebase)

1. Go to https://console.firebase.google.com and click **Create a project**. Google Analytics is optional.
2. **Build → Authentication → Get started → Sign-in method → Google → Enable.** Pick a support email, then **Save**.
3. **Build → Firestore Database → Create database.** Choose a location near your users (e.g. `asia-southeast1`) and start in **production mode**.
4. In Firestore, open the **Rules** tab, paste the contents of [`firestore.rules`](firestore.rules), and click **Publish**. These rules let each user read and write only their own data.
5. **Project settings (gear icon) → General → Your apps → Web (`</>`).** Register an app called "Dizayr" (no Hosting needed). Copy `apiKey`, `authDomain`, `projectId` and `appId` into `.env.local`:
   ```
   VITE_FIREBASE_API_KEY=...
   VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
   VITE_FIREBASE_PROJECT_ID=your-project
   VITE_FIREBASE_APP_ID=1:...:web:...
   ```
   These values identify your project but are not secrets. The Firestore rules are what keep data private.

## Deploy (Cloudflare)

The site runs on Cloudflare Workers: the built app (`dist/`) is served as static files with the headers in [`public/_headers`](public/_headers), and the small server in [`worker/`](worker/) answers `/api/admin`, `/api/billing` and `/api/paddle`, and passes Firebase's sign-in pages (`/__/auth`, `/__/firebase`) through from `dezire-ce767.firebaseapp.com`. Settings are in [`wrangler.jsonc`](wrangler.jsonc).

1. Push this repo to GitHub.
2. In the Cloudflare dashboard: **Workers & Pages → Create → Import a repository**, pick the repo. Project name **`dizayr`** (it must match `name` in `wrangler.jsonc`), build command `npm run build`, deploy command `npx wrangler deploy`.
3. Add the settings (full list in [SETUP-PAYMENTS.md](SETUP-PAYMENTS.md), "Cloudflare settings"). Values the browser needs (`VITE_…`) go under **Settings → Build → Variables and secrets** (they're built into the app); the server's go under **Settings → Variables and Secrets**.
4. Every later `git push` to `main` builds and deploys automatically. To deploy from your computer instead: `npx wrangler login`, then `npm run deploy`.
5. Back in Firebase: **Authentication → Settings → Authorized domains → Add domain**, and add your domain (`dizayr.com`). Google sign-in is blocked on domains that aren't listed.
6. **Sign-in on phones** goes to Google and comes back to the site's own `/auth` page (see `src/googleRedirect.ts`), so Google must allow it: open https://console.cloud.google.com/apis/credentials for the same project, click **Web client (auto created by Google Service)**, and under **Authorized redirect URIs** add `https://your-domain/auth` (e.g. `https://dizayr.com/auth`). Keep the `/__/auth/handler` ones that are already there (computers still use them). Without it, phones get **Error 400: redirect_uri_mismatch** from Google.

## The app (install, offline, updates)

Dizayr installs as an app straight from the website (it's a Progressive Web App): **Download the app** on the About page, in the side menu, or in Settings → Help & app. Chrome, Edge and Android install in one tap; on iPhone/iPad it shows the two taps (Share → Add to Home Screen). The installed app is the same site, so it uses the same account and data, works offline (edits sync when back online), and needs nothing from an app store.

**Updating the app = pushing to GitHub.** Every deploy gets a version (the commit), written to `/version.json`. The app checks it when it opens, when it comes back to the screen, and every 15 minutes; if there's a newer one it shows **"A new version of Dizayr is ready · Update now"**, and after updating says **"Dizayr was updated"**. Users can also press **Check for updates** in Settings → Help & app. Nothing else to do.

## Payments: 14-day free trial and plans (Paddle)

How it works: anyone who signs in with Google gets **14 days free** (no card). The trial start is saved once in Firestore (`subscriptions/{uid}`) and can't be restarted. After that, they pick **Yearly ($24.99 a year)** or **Lifetime ($149 once)** in a Paddle checkout that opens over the page. Paddle tells the site about every subscription change, Lifetime purchase and refund through a webhook (`worker/paddle.ts`), which unlocks or locks the account. The Firestore rules enforce the same thing, so nobody can use the app past their trial without paying, even by editing the page. **Manage billing** (Paddle's customer portal) goes through `worker/billing.ts`.

**Full step-by-step setup (Paddle, Firebase rules and keys, Cloudflare settings, testing, going live): see [SETUP-PAYMENTS.md](SETUP-PAYMENTS.md).**

**Reviews** on the About page: add them in [`src/content/reviews.ts`](src/content/reviews.ts). The section only shows on the live site once there's at least one.

**Prices** shown on the page are in [`src/lib/plans.ts`](src/lib/plans.ts). Keep them the same as in Paddle. Both prices are in US dollars (Paddle can't charge in pesos) and include tax (each Paddle price is set to tax-inclusive).

The About page is what signed-out visitors see, and it's always at `/about`.

## Admin page (`/admin`)

A private console for the owner: every account with its email, membership and activity; each person's dreams/items, goals, money plans, spending, calendar and notes; a read-only view of their whole planner; and actions (lifetime access, free membership for any number of days, a new trial, disable / sign out everywhere, private notes, delete, CSV export).

- **Turn it on:** Cloudflare → Workers & Pages → dizayr → Settings → Variables and Secrets → add `ADMIN_PASSWORD` (type Secret, 8+ characters) → Deploy. It also needs `FIREBASE_SERVICE_ACCOUNT` (see Payments). Without both, `/admin` stays locked.
- **Open it:** `https://YOUR-SITE/admin`. It's never linked from the app.
- **Security:** the password lives only in Cloudflare, never in the code. Sessions are HttpOnly cookies that end after 8 hours (or 30 minutes idle), 5 wrong passwords lock that address out for 15 minutes, and every sign-in and change is listed under **Activity log** (Firestore `admin_log`). Changing `ADMIN_PASSWORD` signs every admin session out.
- **Free memberships** are saved as `compUntil` on `subscriptions/{uid}`; republish [`firestore.rules`](firestore.rules) after updating so they count.
- **Locally:** `npm run dev` doesn't run the `/api` server, so the admin page says so. Use the deployed site, or `npm run cf:dev` (needs a `.dev.vars` file, see [`.dev.vars.example`](.dev.vars.example)).

Built with Vite, React, TypeScript, Tailwind CSS v4, Zustand and Firebase (Auth + Firestore).
