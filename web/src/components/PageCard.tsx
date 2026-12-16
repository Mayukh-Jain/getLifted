import type { ReactNode } from "react";
import { Link } from "react-router-dom";

interface PageCardProps {
  badge: string;
  badgeTone: "lime" | "coral" | "sky";
  title: string;
  description: string;
  emptyMessage: string;
  actionLabel: string;
  actionTo: string;
  children?: ReactNode;
}

const BADGE_CLASSES: Record<PageCardProps["badgeTone"], string> = {
  lime: "bg-lime text-ink",
  coral: "bg-coral text-ink",
  sky: "bg-sky text-ink",
};

export function PageCard({
  badge,
  badgeTone,
  title,
  description,
  emptyMessage,
  actionLabel,
  actionTo,
  children,
}: PageCardProps) {
  return (
    <section className="flex flex-1 flex-col gap-5">
      <div className="rounded-3xl border-2 border-ink/10 bg-white p-6 shadow-sm">
        <span
          className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold tracking-wide uppercase ${BADGE_CLASSES[badgeTone]}`}
        >
          {badge}
        </span>

        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-ink">
          {title}
        </h1>

        <p className="mt-2 text-base font-medium leading-relaxed text-ink/80">
          {description}
        </p>

        <div className="mt-6 rounded-2xl border border-dashed border-ink/20 bg-canvas p-4">
          <p className="text-sm font-semibold text-ink/80">{emptyMessage}</p>
        </div>

        {children}

        <div className="mt-6">
          <Link
            to={actionTo}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-2xl bg-violet px-5 py-3 text-base font-bold text-white transition-transform active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            {actionLabel}
          </Link>
        </div>
      </div>
    </section>
  );
}
