import { NavLink } from "react-router-dom";
import { TAB_ITEMS, type TabKey } from "./tokens";

export interface TabBarProps {
  activeTab?: TabKey;
  onSelect?: (tab: TabKey) => void;
  fixed?: boolean;
  ariaLabel?: string;
}

export function TabBar({
  activeTab,
  onSelect,
  fixed = false,
  ariaLabel = "Primary navigation",
}: TabBarProps) {
  const containerClasses = fixed
    ? "fixed bottom-0 left-1/2 z-10 w-full max-w-[390px] -translate-x-1/2 border-t border-ink/10 bg-white/95 px-4 py-2 backdrop-blur-sm"
    : "w-full rounded-[24px] border-2 border-ink/10 bg-white px-3 py-2 shadow-sm";

  return (
    <nav aria-label={ariaLabel} className={containerClasses}>
      <ul className="grid grid-cols-3 gap-2">
        {TAB_ITEMS.map((tab) => {
          if (onSelect) {
            const isActive = activeTab === tab.key;
            return (
              <li key={tab.key}>
                <button
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => onSelect(tab.key)}
                  className={`flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-full text-sm font-extrabold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                    isActive
                      ? "bg-violet text-white"
                      : "text-ink hover:bg-canvas"
                  }`}
                >
                  {tab.label}
                </button>
              </li>
            );
          }

          return (
            <li key={tab.key}>
              <NavLink
                to={tab.to}
                className={({ isActive }) =>
                  `flex min-h-[44px] w-full items-center justify-center rounded-full text-sm font-extrabold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                    isActive
                      ? "bg-violet text-white"
                      : "text-ink hover:bg-canvas"
                  }`
                }
              >
                {tab.label}
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
