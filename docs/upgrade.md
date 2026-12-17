# getLifted upgrade notes

## Before starting the updated API

Apply the database migration using the configured migration database.

```powershell
Set-Location api
python -m alembic upgrade head
Set-Location ..
npm run dev
```

Revision `0004_workout_sets` creates the unique index used by the API to
update individual workout sets safely. The migration leaves existing logs in
place. If it fails because of duplicates, review the matching rows before retrying.

```sql
SELECT user_id, plan_exercise_id, date, set_no, count(*)
FROM workout_logs
GROUP BY user_id, plan_exercise_id, date, set_no
HAVING count(*) > 1;
```

Allow the web origin followed by `/recover` in the Supabase Auth redirect list
for password recovery. The local URL is `http://localhost:5173/recover`.

## User-visible behavior

- Home opens today's workout. Focus mode shows one exercise at a time. The
  rest timer uses the exercise's prescribed rest and the browser clock.
- Track individual sets to save weight and reps separately. Quick completion
  records only a final-set entry. The calendar counts recorded volume only.
  Progression checks the prescribed set count before suggesting an increase.
- Settings supports editing the fitness profile, downloading a JSON export,
  changing appearance and updating a password. Profile changes generate a
  new plan while retaining previous logs. The export omits photo files and
  authentication credentials.
- Meal history supports editing, repeating and deleting entries. The API
  recalculates nutrients using the food catalog when saving edits.
- Photo analysis sends a sanitized image to the configured vision provider.
  The API defaults to `store_photo=false`. Opting in stores the image privately
  during analysis. Choose Delete stored photo before removing the meal to
  erase the file. Abandoned opt-in uploads have no automatic expiration.
- The production service worker caches fingerprinted JavaScript and CSS.
  A connection is still required for cold starts and reliable saves.

## Verification

Run `npm test`, `npm run typecheck`, `npm run build`, `npm --prefix web run lint`
and `npm run test:e2e` from the root. Playwright uses local SQLite and fake vision.
Set `TEST_DATABASE_URL` to a dedicated PostgreSQL test database for live seed
and row-level security tests.

## getLifted training tools and reports

Apply through revision `0006_weekly` from the api directory before deploying the new API. The app's authenticated routes use the existing RLS database role. The migrations add owner-scoped reminders and weekly snapshots. Both tables are included in account deletion.

```powershell
Set-Location api
python -m alembic upgrade head
python ../db/seed/load_foods.py --fdc-only
Set-Location ..
npm run dev
```

The scoped loader upserts only the FoodData Central rows by name. On a fresh development database, omit `--fdc-only` to install the entire seed, including the provisional foods used in the existing meal plan.

Fuel checks the database against 20 per-100 g records from [USDA FoodData Central SR Legacy](https://fdc.nal.usda.gov/download-datasets/), nutrient IDs 1008, 1003, 1005 and 1004. Each name includes its FDC ID. The other development seed foods are still approximate. Exclusions match ingredient names and some aliases, and cannot verify cross-contact, packaged products or restaurant recipes. Staple mode is a price proxy. Barcode associations are user-confirmed on the device.

Exercise metadata comes from the [free-exercise-db JSON](https://github.com/yuhonas/free-exercise-db). Secondary muscles use exact movement names where available. Other movements show general muscle group hints. The interactive figure is schematic. Artwork is original and unsupported animations fall back to guided instructions. Maintain the catalog's injury tags when importing exercises.

### Scheduled jobs

Run both commands from `api` in a trusted scheduler with the application environment. Use a database worker role with appropriate access to the required rows. The worker role is separate from the authenticated role used on user requests. Never expose worker credentials in Vite.

- Run `python -m app.services.weekly` late each Sunday in the server's configured time zone. This writes one snapshot per user and week. The live report also works without the job and includes late entries. Snapshots keep the original protein goal and totals.
- For optional Web Push, configure a P-256 VAPID key pair. Put the PEM private key in VAPID_PRIVATE_KEY, the uncompressed base64url public key in VAPID_PUBLIC_KEY and a mailto contact in VAPID_SUBJECT. Set VITE_VAPID_PUBLIC_KEY in the frontend build to the same public key. Run `python -m app.services.reminders` every minute. Settings registers one browser per account on supported secure production origins. The worker sends a generic empty push to approved provider hosts. It retries transient delivery failures within a ten-minute window and removes expired subscriptions. Disabling a reminder removes its schedule.

### Data scope

Sets sync automatically when the signed-in app reconnects. Open a workout online first. Queued sets are device-local until saved. Avoid editing the same set on multiple devices while offline. Exercise feedback, approved targets, notes, warm-ups, readiness ratings, unit controls, templates, recipes, grocery lists, water and measurements are browser-local. Progress photos use local passphrase encryption. Clearing site data removes those records. Account import restores missing weights, meals and sets for matching plan IDs through authenticated APIs. A failed batch may have saved earlier records. Preview the file again to skip matches.
