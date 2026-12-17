import { Link } from "react-router-dom";
import { useAuth } from "../lib/authContext";
import { Card } from "../ui";

export function PrivacyPage() {
  const { session } = useAuth();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <Link
          to={session ? "/settings" : "/setup"}
          className="inline-flex min-h-[44px] items-center rounded-full border-2 border-ink/15 bg-white px-4 text-sm font-extrabold text-ink transition-colors hover:bg-sky/40 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet"
        >
          {session ? "Back to settings" : "Back to setup"}
        </Link>
        <span className="inline-flex rounded-full bg-sky px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-ink">
          Privacy
        </span>
      </div>

      <Card variant="white" className="p-5">
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink">
          Your data &amp; privacy
        </h1>
        <p className="mt-2 text-sm font-semibold leading-relaxed text-ink/85">
          getLifted stores only what is needed to build your weekly workout plan, suggest
          daily meals, and track your logged progress. Nutrition figures are estimates,
          not medical advice.
        </p>
      </Card>

      <Card variant="white" className="p-5">
        <h2 className="font-display text-xl font-extrabold text-ink">
          What is stored
        </h2>
        <ul className="mt-2 flex flex-col gap-2 text-sm font-semibold leading-relaxed text-ink/85">
          <li>
            • Profile body stats (height, weight, age, sex), fitness goal, days per week,
            equipment, injury notes, and diet preference.
          </li>
          <li>
            • Weekly workout plans, logged sets/reps/weights, and bodyweight entries.
          </li>
          <li>
            • Confirmed meal logs, meal notes, and compressed meal photos stored in a
            private bucket restricted to your account.
          </li>
        </ul>
      </Card>

      <Card variant="white" className="p-5">
        <h2 className="font-display text-xl font-extrabold text-ink">
          Third parties &amp; meal photos
        </h2>
        <p className="mt-2 text-sm font-semibold leading-relaxed text-ink/85">
          Add food sends your search to Google Gemini when you pause typing.
          Gemini estimates the serving, calories and nutrients directly. These values can vary by recipe. Review them before saving.
        </p>
        <p className="mt-2 text-sm font-semibold leading-relaxed text-ink/85">
          We use Vercel Web Analytics to count visitors and page views. We remove query
          strings and fragments from page URLs before sending them.
        </p>
        <p className="mt-2 text-sm font-semibold leading-relaxed text-ink/85">
          When you upload a meal photo on the Log screen, getLifted strips EXIF camera and GPS
          location metadata, resizes the image, and sends the cleaned image to Google
          Gemini (Vision API) strictly to estimate dish names and servings. On the Log screen,
          photo storage is off by default. If you opt in, the image is stored at analysis time,
          even if you discard the draft. To erase an image, choose Delete stored photo before deleting the meal. Removing a meal alone does not erase its stored image. Database
          records, login sessions, and private meal photos are hosted in Supabase under
          row-level security so other users cannot view or access your data.
        </p>
      </Card>

      <Card variant="white" className="p-5">
        <h2 className="font-display text-xl font-extrabold text-ink">
          Device storage and reminders
        </h2>
        <p>Measurements, workout notes, readiness, effort, recipes, preferences, water and queued sets stay in this browser. Queued sets sync after reconnecting. Progress photos are encrypted with your passphrase and stay on this device. Clearing site data removes local records. People with access to this browser can read unencrypted device data.</p>
        <p>If you enable reminders, the server stores your push endpoint, time zone, weekdays and time. Your browser’s push provider delivers a generic notification. Turn reminders off in Settings before leaving a shared device.</p>
      </Card>
      <Card variant="white" className="p-5">
        <h2 className="font-display text-xl font-extrabold tracking-tight text-ink">
          How to delete everything
        </h2>
        <p className="mt-2 text-sm font-semibold leading-relaxed text-ink/85">
          You can erase your profile, plans, workout logs, bodyweight entries, targets,
          meal logs, and every stored meal photo at any time from Settings using the
          Delete my data button.
        </p>
        {session ? (
          <div className="mt-4">
            <Link
              to="/settings"
              className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-ink px-5 text-sm font-extrabold text-white transition-colors hover:bg-ink/90 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet"
            >
              Open Settings
            </Link>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
