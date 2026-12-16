PROJECT: "Lifted" (repo, domain and handle slug: getlifted) - a mobile-first web app that turns a user's height, weight, age, sex, goal (strength, ripped, stay fit), days per week, equipment and injuries into a weekly gym plan, recommends meals, and logs meals by photo plus description.

STACK
- Frontend: React 18 + Vite + TypeScript, Tailwind CSS, Framer Motion, canvas-confetti, TanStack Query, React Router.
- Backend: Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2 + Alembic, pytest.
- Data/auth/storage: Supabase (Postgres, Auth, private Storage bucket) with row-level security.
- Monorepo: /web (frontend), /api (backend), /db (migrations, seed data), /docs.

ARCHITECTURE RULES
1. Plan generation is deterministic rules code in /api/app/engine. It must not call an LLM.
2. Nutrition numbers always come from the foods table, never from a model's guess.
3. The vision model is used only by POST /meals/analyze. Its output is an estimate and must be confirmed by the user before saving.
4. Every user-owned table has user_id and a row-level security policy. Never bypass it with a service key on user routes.
5. No secrets in code. Read config from environment variables and keep /.env.example current.

CODE RULES
- Type everything (TypeScript strict, Python type hints). No `any`.
- Small modules, pure functions for logic, no business logic in route handlers or React components.
- Every new function in /api/app/engine has pytest tests.
- Handle loading, empty and error states on every screen.

UI RULES
- Mobile first (390 px wide), one main action per screen, plain words ("Get stronger", not "hypertrophy").
- Palette: background #F4F1FF, ink #1B1433, violet #5B3DF5, lime #D6F74A, coral #FF9B82, sky #A8E4FF. Fonts: Bricolage Grotesque for headings, Nunito for body.
- Touch targets at least 44 px, text contrast at least 4.5:1, real <button> and <a> elements, aria-labels on icon-only buttons.
- Respect prefers-reduced-motion. Confetti only when a workout is completed or a meal is saved.

WORKFLOW RULES
- Before coding, write a short plan and list the files you will create or change.
- After coding, run the tests, type check and build, and report the results.
- Do not add dependencies or features beyond the task. If something is ambiguous, state your assumption and continue.
- Finish with a summary: what changed, how to run it, what is left.