"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { LayoutDashboard, Sprout, ClipboardList, Factory, Gauge, ScanSearch } from "lucide-react";

const TABS = [
  { id: "overview",  label: "Overview",  icon: LayoutDashboard },
  { id: "scan",      label: "Scan",      icon: ScanSearch },
  { id: "survey",    label: "Survey",    icon: ClipboardList },
  { id: "land",      label: "Land",      icon: Sprout },
  { id: "pollution", label: "Pollution", icon: Factory },
  { id: "risk",      label: "Risk",      icon: Gauge },
] as const;

type TabId = typeof TABS[number]["id"];

/**
 * Tab bar as real links (keyboard, middle-click and prefetch all work).
 * The scan tab is the main action, so it sits second and is drawn as a
 * filled pill when inactive.
 */
export default function DashboardTabs({ active }: { active: TabId }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const navRef = useRef<HTMLElement>(null);

  // On a phone the bar scrolls sideways; bring the active tab into view so the
  // user can see where they are. Only the bar scrolls, never the page.
  useEffect(() => {
    const nav = navRef.current;
    const el = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !el || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollLeft = el.offsetLeft - (nav.clientWidth - el.offsetWidth) / 2;
  }, [active]);

  const href = (tab: TabId) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", tab);
    return `${pathname}?${params.toString()}`;
  };

  return (
    <nav ref={navRef} aria-label="Dashboard sections" className="-mx-4 min-w-0 max-w-full overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:px-0">
      <ul className="flex min-w-max items-center gap-1 py-2">
        {TABS.map(({ id, label, icon: Icon }) => {
          const isActive = active === id;
          const isScan = id === "scan";
          return (
            <li key={id}>
              <Link
                href={href(id)}
                aria-current={isActive ? "page" : undefined}
                className={[
                  "flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-[14px] no-underline transition-colors",
                  isActive
                    ? "bg-[var(--brand)] font-semibold text-white"
                    : isScan
                      ? "bg-[var(--brand-pale)] font-semibold text-[var(--brand)] hover:bg-[#d6e6d9]"
                      : "font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)]",
                ].join(" ")}
              >
                <Icon size={17} aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
