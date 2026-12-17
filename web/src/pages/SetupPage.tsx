import { SportArt } from "../components/SportArt";
import { useEffect, useState, type FormEvent } from "react";
import { getSupabaseClient } from "../lib/supabase";
import { useNavigate } from "react-router-dom";
import type { ProfileCreateRequest } from "../api/client";
import { useCreateProfile } from "../hooks/useProfile";
import { useAuth } from "../lib/authContext";
import { Button, Card, Chip, Toast } from "../ui";

type EquipmentPreset = "home" | "dumbbells" | "full_gym";
type InjuryOption = "shoulder" | "knee" | "lower back";

interface OnboardingDraft {
  step: 1 | 2 | 3 | 4;
  heightCm: string;
  weightKg: string;
  age: string;
  sex: ProfileCreateRequest["sex"];
  goal: ProfileCreateRequest["goal"];
  experience: NonNullable<ProfileCreateRequest["experience"]>;
  daysPerWeek: number;
  equipmentPreset: EquipmentPreset;
  injuries: InjuryOption[];
  diet: ProfileCreateRequest["diet"];
}

const DRAFT_STORAGE_KEY = "getlifted.onboardingDraft";

const DEFAULT_DRAFT: OnboardingDraft = {
  step: 1,
  heightCm: "175",
  weightKg: "72",
  age: "26",
  sex: "male",
  goal: "fit",
  experience: "intermediate",
  daysPerWeek: 4,
  equipmentPreset: "dumbbells",
  injuries: [],
  diet: "any",
};

const EQUIPMENT_PRESETS: ReadonlyArray<{
  key: EquipmentPreset;
  label: string;
  hint: string;
  tags: string[];
}> = [
  { key: "home", label: "Home", hint: "Bodyweight only", tags: ["bodyweight"] },
  {
    key: "dumbbells",
    label: "Dumbbells",
    hint: "Dumbbells + bodyweight",
    tags: ["bodyweight", "dumbbell"],
  },
  {
    key: "full_gym",
    label: "Full gym",
    hint: "Barbells, cables, machines & bands",
    tags: ["bodyweight", "dumbbell", "barbell", "machine", "cable", "band"],
  },
];

const INJURY_OPTIONS: ReadonlyArray<{ value: InjuryOption; label: string }> = [
  { value: "shoulder", label: "Shoulder" },
  { value: "knee", label: "Knee" },
  { value: "lower back", label: "Lower back" },
];

const GOAL_CARDS: ReadonlyArray<{
  value: ProfileCreateRequest["goal"];
  title: string;
  subtitle: string;
}> = [
  {
    value: "strength",
    title: "Get stronger",
    subtitle: "Heavy compound lifts, 3–6 reps, longer rests.",
  },
  {
    value: "ripped",
    title: "Get ripped",
    subtitle: "Trim fat and keep muscle, 6–12 reps.",
  },
  {
    value: "fit",
    title: "Feel great",
    subtitle: "Steady energy and consistency, 8–15 reps.",
  },
];

const SEX_OPTIONS: ReadonlyArray<{ value: ProfileCreateRequest["sex"]; label: string }> = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "other", label: "Other" },
];

const DIET_OPTIONS: ReadonlyArray<{ value: ProfileCreateRequest["diet"]; label: string }> = [
  { value: "veg", label: "Veg" },
  { value: "egg", label: "Egg" },
  { value: "any", label: "Any" },
];

function describeSplit(days: number): string {
  if (days <= 3) {
    return "Full body sessions — train every major muscle each day with rest days between.";
  }
  if (days === 4) {
    return "Upper / Lower split — two upper-body days and two lower-body days.";
  }
  return "Push / Pull / Legs split — focused chest/shoulders, back/arms, and leg days.";
}

function loadDraft(): OnboardingDraft {
  if (typeof window === "undefined") {
    return DEFAULT_DRAFT;
  }
  try {
    const raw = window.sessionStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return DEFAULT_DRAFT;
    const parsed = JSON.parse(raw) as Partial<OnboardingDraft>;
    return { ...DEFAULT_DRAFT, ...parsed };
  } catch {
    return DEFAULT_DRAFT;
  }
}

export function SetupPage() {
  const navigate = useNavigate();
  const { session, user, isConfigured, signUp, signIn, signInWithGoogle } = useAuth();
  const createProfile = useCreateProfile();

  const [draft, setDraft] = useState<OnboardingDraft>(() => loadDraft());
  const [stepErrors, setStepErrors] = useState<Record<string, string>>({});
  const [returningSignInMode, setReturningSignInMode] = useState(false);

  const [authMode, setAuthMode] = useState<"signup" | "signin">("signup");
  const [email, setEmail] = useState("");
  const [imperial,setImperial] = useState(false);
  const [visible, setVisible] = useState(false);
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{
    tone: "warning" | "info";
    title: string;
    text: string;
  } | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // Ignore storage quota errors
    }
  }, [draft]);

  const clearFieldError = (key: string) => {
    setStepErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const validateStep1 = (): boolean => {
    const errors: Record<string, string> = {};
    const h = Number(draft.heightCm);
    const w = Number(draft.weightKg);
    const a = Number(draft.age);

    if (!Number.isFinite(h) || h < 100 || h > 250) {
      errors.heightCm = "Enter a height between 100 and 250 cm.";
    }
    if (!Number.isFinite(w) || w < 30 || w > 300) {
      errors.weightKg = "Enter a weight between 30 and 300 kg.";
    }
    if (!Number.isInteger(a) || a < 13 || a > 100) {
      errors.age = "Enter a whole age between 13 and 100.";
    }

    setStepErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleNext = () => {
    setStatusBanner(null);
    if (draft.step === 1 && !validateStep1()) {
      return;
    }
    if (draft.step < 4) {
      setStepErrors({});
      setDraft((prev) => ({ ...prev, step: (prev.step + 1) as 1 | 2 | 3 | 4 }));
    }
  };

  const handleBack = () => {
    setStatusBanner(null);
    setStepErrors({});
    if (draft.step > 1) {
      setDraft((prev) => ({ ...prev, step: (prev.step - 1) as 1 | 2 | 3 | 4 }));
    }
  };

  const toggleInjury = (injury: InjuryOption) => {
    setDraft((prev) => ({
      ...prev,
      injuries: prev.injuries.includes(injury)
        ? prev.injuries.filter((item) => item !== injury)
        : [...prev.injuries, injury],
    }));
  };

  const submitProfileToApi = async () => {
    const preset = EQUIPMENT_PRESETS.find(
      (item) => item.key === draft.equipmentPreset
    );
    const equipmentTags = preset ? preset.tags : ["bodyweight", "dumbbell"];
    const generated = await createProfile.mutateAsync({
      height_cm: Number(draft.heightCm),
      weight_kg: Number(draft.weightKg),
      age: Number(draft.age),
      sex: draft.sex,
      goal: draft.goal,
      days_per_week: draft.daysPerWeek,
      equipment: equipmentTags,
      injuries: draft.injuries,
      diet: draft.diet,
      experience: draft.experience ?? "intermediate",
    });
    if (typeof window !== "undefined") {
      window.sessionStorage.removeItem(DRAFT_STORAGE_KEY);
    }
    // Intentionally do NOT trigger confetti here (saved for workout completion / meal save).
    navigate("/plan", { replace: true, state: { welcome: generated.plan.id } });
  };

  const validateAccountInputs = (): boolean => {
    const errors: Record<string, string> = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.email = "Enter a valid email address.";
    }
    if (password.length < 6) {
      errors.password = "Password must be at least 6 characters.";
    }
    setStepErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleReturningSignIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateAccountInputs()) return;
    setSubmitting(true);
    setStatusBanner(null);
    const res = await signIn(email.trim(), password);
    setSubmitting(false);
    if (res.error) {
      setStatusBanner({ tone: "warning", title: "Sign in failed", text: res.error });
    }
  };

  const handleFinalSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setStatusBanner(null);

    if (!validateStep1()) {
      setDraft((prev) => ({ ...prev, step: 1 }));
      return;
    }

    if (!session) {
      if (!validateAccountInputs()) {
        return;
      }
    }

    setSubmitting(true);
    try {
      if (!session) {
        let authResult =
          authMode === "signup"
            ? await signUp(email.trim(), password)
            : await signIn(email.trim(), password);

        if (
          authMode === "signup" &&
          authResult.error &&
          /already\s+(registered|exists)/i.test(authResult.error)
        ) {
          setAuthMode("signin");
          authResult = await signIn(email.trim(), password);
        }

        if (authResult.error) {
          const isEmailRateLimit =
            authMode === "signup" && /rate\s*limit/i.test(authResult.error);
          setStatusBanner({
            tone: "warning",
            title: authMode === "signup" ? "Sign up failed" : "Sign in failed",
            text: isEmailRateLimit
              ? "Too many signup emails right now. Switch to Sign in above if you already have an account."
              : authResult.error,
          });
          setSubmitting(false);
          return;
        }
        if (authResult.needsEmailConfirmation) {
          setStatusBanner({
            tone: "info",
            title: "Confirm your email",
            text: "Check your inbox to confirm your account, then sign in to finish.",
          });
          setSubmitting(false);
          return;
        }
      }

      await submitProfileToApi();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not save your profile right now.";
      setStatusBanner({ tone: "warning", title: "Could not build plan", text: message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setStatusBanner(null);
    const res = await signInWithGoogle();
    if (res.error) {
      setStatusBanner({ tone: "warning", title: "Google sign-in failed", text: res.error });
    }
  };

  if (returningSignInMode && !session) {
    return (
      <Card variant="white">
        <span className="inline-flex rounded-full bg-sky px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-ink">
          Welcome back
        </span>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-ink">
          Sign in to getLifted
        </h1>
        <p className="mt-1 text-sm font-semibold text-ink/80">
          Pick up your weekly plan and meal log where you left off.
        </p>

        {statusBanner ? (
          <div className="mt-4">
            <Toast
              open
              tone={statusBanner.tone}
              title={statusBanner.title}
              description={statusBanner.text}
            />
          </div>
        ) : null}

        <form
          onSubmit={(e) => void handleReturningSignIn(e)}
          noValidate
          className="mt-5 flex flex-col gap-4"
        >
          <div>
            <label htmlFor="signin-email" className="block text-sm font-bold text-ink">
              Email
            </label>
            <input
              id="signin-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clearFieldError("email");
              }}
              aria-invalid={Boolean(stepErrors.email) || undefined}
              aria-describedby={stepErrors.email ? "signin-email-error" : undefined}
              className="mt-1 min-h-[44px] w-full rounded-2xl border-2 border-ink/20 bg-canvas px-4 py-2 text-base font-semibold text-ink"
            />
            {stepErrors.email ? (
              <p id="signin-email-error" role="alert" className="mt-1 text-xs font-bold text-ink">
                {stepErrors.email}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="signin-password" className="block text-sm font-bold text-ink">
              Password
            </label>
            <input
              id="signin-password"
              type={visible ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                clearFieldError("password");
              }}
              aria-invalid={Boolean(stepErrors.password) || undefined}
              aria-describedby={stepErrors.password ? "signin-password-error" : undefined}
              className="mt-1 min-h-[44px] w-full rounded-2xl border-2 border-ink/20 bg-canvas px-4 py-2 text-base font-semibold text-ink"
            />
            <button type="button" className="min-h-11 text-sm font-bold" onClick={() => setVisible(!visible)}>{visible ? "Hide" : "Show"} password</button>
            {stepErrors.password ? (
              <p id="signin-password-error" role="alert" className="mt-1 text-xs font-bold text-ink">
                {stepErrors.password}
              </p>
            ) : null}
          </div>

          <Button type="submit" variant="primary" size="lg" fullWidth loading={submitting}>
            Sign in
          </Button>
          <button className="min-h-11 font-bold underline" type="button" disabled={submitting} onClick={async () => {
            if (!email.trim()) return setStatusBanner({tone:"warning",title:"Enter your email",text:"We’ll send a password recovery link."});
            setSubmitting(true);
            try {
              const client = getSupabaseClient();
              if (!client) throw new Error();
              const {error} = await client.auth.resetPasswordForEmail(email.trim(), {redirectTo: window.location.origin + "/recover"});
              if (error) throw error;
              setStatusBanner({tone:"info", title:"Check your inbox",text:"If your account exists, you’ll receive a password recovery link."});
            } catch {
              setStatusBanner({tone:"warning",title:"Couldn’t request a link", text:"Check your email and try again."});
            } finally {
              setSubmitting(false);
            }
          }}>Forgot password?</button>
        </form>

        <div className="mt-3 flex flex-col gap-2">
          <Button variant="ghost" fullWidth onClick={() => void handleGoogleSignIn()}>
            Continue with Google
          </Button>
          <Button
            variant="ghost"
            fullWidth
            onClick={() => {
              setStepErrors({});
              setStatusBanner(null);
              setReturningSignInMode(false);
            }}
          >
            Back to setup
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between text-xs font-extrabold uppercase tracking-wide text-ink/80">
          <span>Step {draft.step} of 4</span>
          <span>{Math.round((draft.step / 4) * 100)}%</span>
        </div>
        <div
          role="progressbar"
          aria-label="Onboarding progress"
          aria-valuemin={1}
          aria-valuemax={4}
          aria-valuenow={draft.step}
          className="h-2.5 w-full overflow-hidden rounded-full bg-ink/10"
        >
          <div
            className="h-full rounded-full bg-violet transition-all duration-200"
            style={{ width: `${(draft.step / 4) * 100}%` }}
          />
        </div>
      </div>

      {draft.step === 1 ? (
        <Card variant="white" className="setup-sheet">
          <div className="setup-banner">
            <img src="/whistle.svg" alt=""/>
            <span className="eyebrow">About you</span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-ink">
            Your body basics
          </h1>
          </div>
          <p className="mt-1 text-sm font-semibold text-ink/80">
            We use this to calculate your daily calories and protein.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleNext();
            }}
            noValidate
            className="measurements mt-5 flex flex-col gap-4"
          >
            <div>
              <label htmlFor="setup-height" className="block text-sm font-bold text-ink">
                Height (cm)
              </label>
              <input
                id="setup-height"
                type="number"
                inputMode="decimal"
                value={draft.heightCm}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, heightCm: e.target.value }));
                  clearFieldError("heightCm");
                }}
                aria-invalid={Boolean(stepErrors.heightCm) || undefined}
                aria-describedby={stepErrors.heightCm ? "setup-height-error" : undefined}
                className="mt-1 min-h-[44px] w-full rounded-2xl border-2 border-ink/20 bg-canvas px-4 py-2 text-base font-bold text-ink"
              />
              <input className="measure-ruler" type="range" aria-label="Adjust height" min="100" max="250" step="1"
                value={draft.heightCm || 100} onChange={event => {
                  setDraft({...draft,heightCm:event.target.value});
                  clearFieldError("heightCm");
                }}/>
              {stepErrors.heightCm ? (
                <p id="setup-height-error" role="alert" className="mt-1 text-xs font-bold text-ink">
                  {stepErrors.heightCm}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="setup-weight" className="block text-sm font-bold text-ink">
                Weight (kg)
              </label>
              <input
                id="setup-weight"
                type="number"
                inputMode="decimal"
                step="0.5"
                value={draft.weightKg}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, weightKg: e.target.value }));
                  clearFieldError("weightKg");
                }}
                aria-invalid={Boolean(stepErrors.weightKg) || undefined}
                aria-describedby={stepErrors.weightKg ? "setup-weight-error" : undefined}
                className="mt-1 min-h-[44px] w-full rounded-2xl border-2 border-ink/20 bg-canvas px-4 py-2 text-base font-bold text-ink"
              />
              <input className="measure-ruler" type="range" aria-label="Adjust weight" min="30" max="300" step="0.5"
                value={draft.weightKg || 30} onChange={event => {
                  setDraft({...draft,weightKg:event.target.value});
                  clearFieldError("weightKg");
                }}/>
              {stepErrors.weightKg ? (
                <p id="setup-weight-error" role="alert" className="mt-1 text-xs font-bold text-ink">
                  {stepErrors.weightKg}
                </p>
              ) : null}
            </div>

            <div>
              <button type="button" aria-pressed={imperial} className="unit-toggle" onClick={() => setImperial(!imperial)}>
                {imperial ? "Hide ft/in and lb" : "Show ft/in and lb"}
              </button>
              {imperial && <output className="block font-bold mb-3">{Math.floor(Math.round(Number(draft.heightCm)/2.54)/12)} ft {Math.round(Number(draft.heightCm)/2.54)%12} in · {(Number(draft.weightKg)*2.20462262).toFixed(1)} lb</output>}
              <label htmlFor="setup-age" className="block text-sm font-bold text-ink">
                Age (years)
              </label>
              <input
                id="setup-age"
                type="number"
                inputMode="numeric"
                value={draft.age}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, age: e.target.value }));
                  clearFieldError("age");
                }}
                aria-invalid={Boolean(stepErrors.age) || undefined}
                aria-describedby={stepErrors.age ? "setup-age-error" : undefined}
                className="mt-1 min-h-[44px] w-full rounded-2xl border-2 border-ink/20 bg-canvas px-4 py-2 text-base font-bold text-ink"
              />
              {stepErrors.age ? (
                <p id="setup-age-error" role="alert" className="mt-1 text-xs font-bold text-ink">
                  {stepErrors.age}
                </p>
              ) : null}
            </div>

            <div>
              <p className="text-sm font-bold text-ink">Sex</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {SEX_OPTIONS.map((option) => (
                  <Chip
                    key={option.value}
                    selected={draft.sex === option.value}
                    onToggle={() => setDraft((prev) => ({ ...prev, sex: option.value }))}
                  >
                    {option.label}
                  </Chip>
                ))}
              </div>
            </div>

            <div className="mt-2 flex gap-2">
              <Button type="submit" variant="primary" size="lg" fullWidth>
                Next
              </Button>
            </div>
          </form>

          {!session ? (
            <div className="mt-3">
              <Button
                variant="ghost"
                fullWidth
                onClick={() => {
                  setStepErrors({});
                  setStatusBanner(null);
                  setReturningSignInMode(true);
                }}
              >
                Already have an account? Sign in
              </Button>
            </div>
          ) : null}
        </Card>
      ) : null}

      {draft.step === 2 ? (
        <Card variant="white">
          <span className="inline-flex rounded-full bg-lime px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-ink">
            Training
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-ink">
            Pick your goal
          </h1>
          <p className="mt-1 text-sm font-semibold text-ink/80">
            Choose what matters most right now and how often you can train.
          </p>
          <label className="mt-4 block font-bold">Training experience
            <select className="field" value={draft.experience ?? "intermediate"} onChange={event => setDraft({...draft, experience: event.target.value as OnboardingDraft["experience"]})}>
              <option value="beginner">Beginner</option><option value="intermediate">Intermediate</option><option value="advanced">Advanced</option>
            </select>
          </label>

          <div className="mt-4 flex flex-col gap-3">
            {GOAL_CARDS.map((card) => {
              const isSelected = draft.goal === card.value;
              return (
                <button
                  key={card.value}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setDraft((prev) => ({ ...prev, goal: card.value }))}
                  className={`flex min-h-[76px] w-full cursor-pointer flex-col items-start rounded-[24px] border-2 p-4 text-left transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                    isSelected
                      ? "border-violet bg-violet text-white"
                      : "border-ink/15 bg-canvas text-ink hover:border-ink/35"
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="font-display text-lg font-extrabold">{card.title}</span>
                    <SportArt kind={card.value}/>
                  </div>
                  <span
                    className={`mt-1 text-xs font-semibold ${
                      isSelected ? "text-white/95" : "text-ink/80"
                    }`}
                  >
                    {card.subtitle}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-5">
            <p className="text-sm font-bold text-ink">Days per week</p>
            <div className="mt-2 grid grid-cols-5 gap-2">
              {[2, 3, 4, 5, 6].map((dayCount) => {
                const active = draft.daysPerWeek === dayCount;
                return (
                  <button
                    key={dayCount}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDraft((prev) => ({ ...prev, daysPerWeek: dayCount }))}
                    className={`min-h-[44px] cursor-pointer rounded-full border-2 text-sm font-extrabold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                      active
                        ? "border-ink bg-lime text-ink"
                        : "border-ink/20 bg-white text-ink hover:border-ink/40"
                    }`}
                  >
                    {dayCount}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs font-semibold text-ink/85" aria-live="polite">
              {describeSplit(draft.daysPerWeek)}
            </p>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3">
            <Button variant="ghost" size="lg" onClick={handleBack}>
              Back
            </Button>
            <Button variant="primary" size="lg" onClick={handleNext}>
              Next
            </Button>
          </div>
        </Card>
      ) : null}

      {draft.step === 3 ? (
        <Card variant="white">
          <span className="inline-flex rounded-full bg-coral px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-ink">
            Setup
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-ink">
            Gear, injuries &amp; food
          </h1>
          <p className="mt-1 text-sm font-semibold text-ink/80">
            We use your gear and reported limitations to filter exercises. Skip any move that hurts.
          </p>

          <div className="mt-4 flex flex-col gap-5">
            <div>
              <p className="text-sm font-bold text-ink">Equipment</p>
              <div className="mt-2 grid grid-cols-1 gap-2">
                {EQUIPMENT_PRESETS.map((preset) => {
                  const active = draft.equipmentPreset === preset.key;
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, equipmentPreset: preset.key }))
                      }
                      className={`flex min-h-[48px] w-full cursor-pointer items-center justify-between rounded-2xl border-2 px-4 py-2.5 text-left transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                        active
                          ? "border-violet bg-violet text-white"
                          : "border-ink/15 bg-canvas text-ink hover:border-ink/35"
                      }`}
                    >
                      <SportArt kind={preset.key}/>
                      <span className="font-display text-sm font-extrabold">{preset.label}</span>
                      <span
                        className={`text-xs font-semibold ${
                          active ? "text-white/95" : "text-ink/80"
                        }`}
                      >
                        {preset.hint}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-sm font-bold text-ink">Injuries to avoid</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Chip
                  selected={draft.injuries.length === 0}
                  onToggle={() => setDraft((prev) => ({ ...prev, injuries: [] }))}
                >
                  None
                </Chip>
                {INJURY_OPTIONS.map((inj) => (
                  <Chip
                    key={inj.value}
                    selected={draft.injuries.includes(inj.value)}
                    onToggle={() => toggleInjury(inj.value)}
                  >
                    {inj.label}
                  </Chip>
                ))}
              </div>
            </div>

            <div>
              <p className="text-sm font-bold text-ink">Diet preference</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {DIET_OPTIONS.map((option) => (
                  <Chip
                    key={option.value}
                    selected={draft.diet === option.value}
                    onToggle={() => setDraft((prev) => ({ ...prev, diet: option.value }))}
                  >
                    {option.label}
                  </Chip>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3">
            <Button variant="ghost" size="lg" onClick={handleBack}>
              Back
            </Button>
            <Button variant="primary" size="lg" onClick={handleNext}>
              Next
            </Button>
          </div>
        </Card>
      ) : null}

      {draft.step === 4 ? (
        <Card variant="white">
          <span className="inline-flex rounded-full bg-lime px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-ink">
            Finish
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-ink">
            {session
              ? "Ready to build"
              : authMode === "signup"
                ? "Save your plan"
                : "Sign in to build your plan"}
          </h1>
          <p className="mt-1 text-sm font-semibold text-ink/80">
            {session
              ? `Signed in as ${user?.email ?? "your account"}. Tap below to build your week.`
              : authMode === "signup"
                ? "Create an account with email or Google so we can save your week."
                : "Sign in to your existing account and save your new weekly plan."}
          </p>

          <div className="mt-4 rounded-2xl bg-canvas p-4">
            <h2 className="font-bold">Your training preferences</h2>
            <p>{GOAL_CARDS.find(card => card.value === draft.goal)?.title} · {draft.daysPerWeek} days a week</p>
            <p>{describeSplit(draft.daysPerWeek)}</p>
            <p>{EQUIPMENT_PRESETS.find(item => item.key === draft.equipmentPreset)?.label} · {draft.experience ?? "intermediate"}</p>
          </div>
          {!isConfigured && !session ? (
            <div className="mt-4">
              <Toast
                open
                tone="info"
                title="Supabase config needed"
                description="Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in web/.env."
              />
            </div>
          ) : null}

          {statusBanner ? (
            <div className="mt-4">
              <Toast
                open
                tone={statusBanner.tone}
                title={statusBanner.title}
                description={statusBanner.text}
              />
            </div>
          ) : null}

          <form
            onSubmit={(e) => void handleFinalSubmit(e)}
            noValidate
            className="mt-5 flex flex-col gap-4"
          >
            {!session ? (
              <>
                <div role="group" aria-label="Account mode" className="flex flex-wrap gap-2">
                  <Chip
                    selected={authMode === "signup"}
                    onToggle={() => {
                      setStatusBanner(null);
                      setStepErrors({});
                      setAuthMode("signup");
                    }}
                  >
                    Create account
                  </Chip>
                  <Chip
                    selected={authMode === "signin"}
                    onToggle={() => {
                      setStatusBanner(null);
                      setStepErrors({});
                      setAuthMode("signin");
                    }}
                  >
                    Sign in
                  </Chip>
                </div>

                <div>
                  <label htmlFor="setup-email" className="block text-sm font-bold text-ink">
                    Email
                  </label>
                  <input
                    id="setup-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clearFieldError("email");
                    }}
                    aria-invalid={Boolean(stepErrors.email) || undefined}
                    aria-describedby={stepErrors.email ? "setup-email-error" : undefined}
                    className="mt-1 min-h-[44px] w-full rounded-2xl border-2 border-ink/20 bg-canvas px-4 py-2 text-base font-semibold text-ink"
                  />
                  {stepErrors.email ? (
                    <p id="setup-email-error" role="alert" className="mt-1 text-xs font-bold text-ink">
                      {stepErrors.email}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label htmlFor="setup-password" className="block text-sm font-bold text-ink">
                    Password
                  </label>
                  <input
                    id="setup-password"
                    type={visible ? "text" : "password"}
                    autoComplete={authMode === "signup" ? "new-password" : "current-password"}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearFieldError("password");
                    }}
                    aria-invalid={Boolean(stepErrors.password) || undefined}
                    aria-describedby={stepErrors.password ? "setup-password-error" : undefined}
                    className="mt-1 min-h-[44px] w-full rounded-2xl border-2 border-ink/20 bg-canvas px-4 py-2 text-base font-semibold text-ink"
                  />
                  <button type="button" className="min-h-11 text-sm font-bold" onClick={() => setVisible(!visible)}>{visible ? "Hide" : "Show"} password</button>
            {stepErrors.password ? (
                    <p
                      id="setup-password-error"
                      role="alert"
                      className="mt-1 text-xs font-bold text-ink"
                    >
                      {stepErrors.password}
                    </p>
                  ) : null}
                </div>

                <Button
                  variant="ghost"
                  fullWidth
                  onClick={() => void handleGoogleSignIn()}
                >
                  Continue with Google
                </Button>
              </>
            ) : null}

            <div className="mt-2 grid grid-cols-2 gap-3">
              <Button variant="ghost" size="lg" onClick={handleBack} disabled={submitting}>
                Back
              </Button>
              <Button type="submit" variant="accent" size="lg" loading={submitting}>
                {!session && authMode === "signin" ? "Sign in & build week" : "Build my week"}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
