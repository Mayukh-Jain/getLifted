import { Brand } from "../ui/Brand";
import { useState } from "react";
import {
  Button,
  Card,
  CheckToggle,
  Chip,
  ProgressRing,
  Stepper,
  TabBar,
  Toast,
  triggerConfetti,
  type TabKey,
} from "../ui";

const EQUIPMENT_OPTIONS = ["Bodyweight", "Dumbbell", "Barbell", "Cable"] as const;

export function StyleguidePage() {
  const [selectedGear, setSelectedGear] = useState<string[]>(["Bodyweight", "Dumbbell"]);
  const [setDone, setSetDone] = useState<boolean>(true);
  const [setTodo, setSetTodo] = useState<boolean>(false);
  const [reps, setReps] = useState<number>(8);
  const [servings, setServings] = useState<number>(1.5);
  const [previewTab, setPreviewTab] = useState<TabKey>("plan");
  const [toastOpen, setToastOpen] = useState<boolean>(true);
  const [confettiStatus, setConfettiStatus] = useState<string>(
    "Confetti fires on workout completion or meal save (skipped when reduced motion is enabled)."
  );

  const toggleGear = (item: string) => {
    setSelectedGear((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  return (
    <div className="flex flex-col gap-6 pb-8">
      <Card variant="white">
        <span className="inline-flex rounded-full bg-lime px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-ink">
          Design System
        </span>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-ink">
          getLifted UI Styleguide
        </h1>
        <p className="mt-2 text-sm font-semibold text-ink/80">
          Mobile-first tokens (8-pt spacing, 24 px cards, pill controls), high-contrast palette,
          and motion under 400 ms.
        </p>

        <div className="brand-samples">
          <div><Brand/></div>
          <div><Brand plain/></div>
          <div><Brand plain/></div>
          <div><Brand plain/></div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-violet p-3 text-xs font-bold text-white">
            Violet #5B3DF5
          </div>
          <div className="rounded-2xl bg-lime p-3 text-xs font-bold text-ink">
            Lime #D6F74A
          </div>
          <div className="rounded-2xl bg-coral p-3 text-xs font-bold text-ink">
            Coral #FF9B82
          </div>
          <div className="rounded-2xl bg-sky p-3 text-xs font-bold text-ink">
            Sky #A8E4FF
          </div>
          <div className="rounded-2xl border border-ink/15 bg-canvas p-3 text-xs font-bold text-ink">
            Canvas #F4F1FF
          </div>
          <div className="rounded-2xl bg-ink p-3 text-xs font-bold text-white">
            Ink #1B1433
          </div>
        </div>
      </Card>

      <Card variant="white">
        <h2 className="text-xl font-extrabold text-ink">Buttons</h2>
        <p className="mt-1 text-sm font-semibold text-ink/80">
          Primary dark, accent lime, and ghost states (press scales to 0.94).
        </p>
        <div className="mt-4 flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <Button variant="primary">Primary Dark</Button>
            <Button variant="accent">Accent Lime</Button>
            <Button variant="ghost">Ghost</Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" loading>
              Saving
            </Button>
            <Button variant="accent" disabled>
              Disabled Accent
            </Button>
            <Button variant="ghost" disabled>
              Disabled Ghost
            </Button>
          </div>
          <Button
            variant="accent"
            size="lg"
            fullWidth
            onClick={() => {
              const fired = triggerConfetti("workout_completed");
              setConfettiStatus(
                fired
                  ? "Workout completed! Confetti launched."
                  : "Reduced motion is active — confetti skipped."
              );
            }}
          >
            Complete Workout (Test Confetti)
          </Button>
          <p className="text-xs font-semibold text-ink/80" role="status">
            {confettiStatus}
          </p>
        </div>
      </Card>

      <section aria-labelledby="cards-heading" className="flex flex-col gap-3">
        <h2 id="cards-heading" className="text-xl font-extrabold text-ink">
          Cards
        </h2>
        <div className="grid grid-cols-2 gap-3">
          <Card variant="white">
            <p className="font-display text-base font-extrabold">White Card</p>
            <p className="mt-1 text-xs font-semibold text-ink/80">Default container</p>
          </Card>
          <Card variant="canvas">
            <p className="font-display text-base font-extrabold">Canvas Card</p>
            <p className="mt-1 text-xs font-semibold text-ink/80">Subtle surface</p>
          </Card>
          <Card variant="violet">
            <p className="font-display text-base font-extrabold">Violet Card</p>
            <p className="mt-1 text-xs font-semibold text-white/95">Featured highlight</p>
          </Card>
          <Card variant="lime">
            <p className="font-display text-base font-extrabold">Lime Card</p>
            <p className="mt-1 text-xs font-semibold text-ink">Streak / completion</p>
          </Card>
          <Card variant="coral">
            <p className="font-display text-base font-extrabold">Coral Card</p>
            <p className="mt-1 text-xs font-semibold text-ink">Warm alert / meals</p>
          </Card>
          <Card variant="sky">
            <p className="font-display text-base font-extrabold">Sky Card</p>
            <p className="mt-1 text-xs font-semibold text-ink">Info / setup step</p>
          </Card>
        </div>
      </section>

      <Card variant="white">
        <h2 className="text-xl font-extrabold text-ink">Chips &amp; Ticked Check Pop</h2>
        <p className="mt-1 text-sm font-semibold text-ink/80">
          Selectable chips use <code>aria-pressed</code>; checkboxes pop on tick.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {EQUIPMENT_OPTIONS.map((item) => (
            <Chip
              key={item}
              selected={selectedGear.includes(item)}
              onToggle={() => toggleGear(item)}
            >
              {item}
            </Chip>
          ))}
          <Chip selected={false} disabled onToggle={() => undefined}>
            Locked Gear
          </Chip>
        </div>

        <div className="mt-4 flex flex-col gap-2">
          <CheckToggle
            checked={setDone}
            label="Set 1 — Bench Press (8 reps)"
            onToggle={() => setSetDone((v) => !v)}
          />
          <CheckToggle
            checked={setTodo}
            label="Set 2 — Bench Press (8 reps)"
            onToggle={() => setSetTodo((v) => !v)}
          />
        </div>
      </Card>

      <Card variant="white">
        <h2 className="text-xl font-extrabold text-ink">ProgressRing</h2>
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <ProgressRing value={25} max={100} label="Protein" sublabel="35/140 g" tone="violet" size={96} />
          <ProgressRing value={reps} max={12} label="Reps" sublabel={`${reps}/12`} tone="ink" size={96} />
          <ProgressRing value={100} max={100} label="Week" sublabel="4/4 days" tone="coral" size={96} />
        </div>
      </Card>

      <Card variant="white">
        <h2 className="text-xl font-extrabold text-ink">Steppers</h2>
        <div className="mt-4 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-ink">Target Reps</span>
            <Stepper label="Target Reps" value={reps} min={3} max={15} onChange={setReps} />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-ink">Servings</span>
            <Stepper
              label="Servings"
              value={servings}
              min={0.5}
              max={4}
              step={0.5}
              onChange={setServings}
            />
          </div>
        </div>
      </Card>

      <Card variant="white">
        <h2 className="text-xl font-extrabold text-ink">TabBar (Interactive Preview)</h2>
        <p className="mt-1 text-sm font-semibold text-ink/80">
          Active tab: <span className="uppercase">{previewTab}</span>
        </p>
        <div className="mt-4">
          <TabBar
            activeTab={previewTab}
            onSelect={setPreviewTab}
            ariaLabel="Styleguide TabBar preview"
          />
        </div>
      </Card>

      <Card variant="white">
        <h2 className="text-xl font-extrabold text-ink">Toasts</h2>
        <div className="mt-4 flex flex-col gap-3">
          <Toast
            open={toastOpen}
            tone="success"
            title="Workout saved"
            description="Your bench press sets were logged."
            onClose={() => setToastOpen(false)}
          />
          {!toastOpen ? (
            <Button variant="ghost" onClick={() => setToastOpen(true)}>
              Show Success Toast
            </Button>
          ) : null}
          <Toast
            open
            tone="info"
            title="Estimate ready"
            description="Check servings before saving your meal."
          />
          <Toast
            open
            tone="warning"
            title="API offline"
            description="Start the backend to sync your plan."
          />
        </div>
      </Card>
    </div>
  );
}
