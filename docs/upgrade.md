# Lifted upgrade notes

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
