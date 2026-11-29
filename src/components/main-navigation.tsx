"use client";

import {
  Bell, Building2, CalendarCheck, CalendarDays, ChartColumn, CircleHelp, ClipboardCheck, Clock, Database, Ellipsis,
  History, Hourglass, LayoutDashboard, Megaphone, Settings2, ShieldCheck, Tablet, Timer, UserRound, UsersRound,
  Wallet, type LucideIcon,
} from "lucide-react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useId, useRef, useState } from "react";
import {
  activeNavigationItem, helpNavigation, mobileNavigation, navigationGroups, navigationHref, type NavigationIcon,
  type NavigationItem,
} from "@/lib/navigation";

const icons: Record<NavigationIcon, LucideIcon> = {
  dashboard: LayoutDashboard, schedule: CalendarCheck, clock: Timer, availability: Clock, notifications: Bell,
  roster: CalendarDays, people: UsersRound, announcements: Megaphone, timesheets: ClipboardCheck, "work-time": Hourglass,
  exceptions: ChartColumn, kiosks: Tablet, departments: Building2, "venue-settings": Settings2,
  "demo-data": Database, payroll: Wallet,
  hours: ChartColumn, permissions: ShieldCheck, audit: History, help: CircleHelp,
};

function NavigationPending() {
  const { pending } = useLinkStatus();

  return (
    <span role={pending ? "status" : undefined} aria-live="polite" className="ml-auto inline-flex h-5 w-5 shrink-0 md:hidden lg:inline-flex">
      {pending && <>
        <span aria-hidden="true"
          className="h-5 w-5 animate-spin rounded-full border-2 border-sea-glass border-t-ocean motion-reduce:animate-none" />
        <span className="sr-only">Loading…</span>
      </>}
    </span>
  );
}

export function MainNavigation({ role, businessId, venueId }: { role: string; businessId?: string; venueId: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const groups = navigationGroups(role);
  const mobile = mobileNavigation(role);
  const allItems = [...groups.flatMap((group) => group.items), helpNavigation];
  const current = activeNavigationItem(pathname, allItems);
  const overflowActive = !mobile.items.some((item) => item.href === current?.href);
  const renderItem = (item: NavigationItem, suppressCurrent = false) => {
    const Icon = icons[item.icon];
    const active = current?.href === item.href;
    return <Link key={item.href} href={navigationHref(item, businessId, venueId)}
      aria-label={item.label} title={item.label}
      aria-current={active && !suppressCurrent ? "page" : undefined} onClick={() => setOpen(false)}
      className={`flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ocean md:justify-center md:px-2 lg:justify-start lg:px-4 ${
        active ? "bg-soft-sea text-ocean" : "text-muted hover:bg-cloud hover:text-ocean"
      }`}>
      <Icon size={18} aria-hidden="true" className="shrink-0" />
      <span className="md:hidden lg:inline">{item.label}</span>
      <NavigationPending />
    </Link>;
  };
  const renderGroups = (suffix: string, suppressCurrent = false) => (
    <>
      {groups.map((group) => {
        const labelId = `${panelId}-${suffix}-${group.id}`;
        return (
          <div key={group.id} role="group" aria-labelledby={labelId} className="space-y-0.5">
            <p id={labelId}
              className="px-4 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted md:sr-only lg:not-sr-only">
              {group.label}
            </p>
            {group.items.map((item) => renderItem(item, suppressCurrent))}
          </div>
        );
      })}
      <div className="border-t border-line pt-2">{renderItem(helpNavigation, suppressCurrent)}</div>
    </>
  );

  return (
    <nav aria-label="Main navigation" className="px-3 pb-3 md:px-2 md:pb-4 lg:px-3"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          toggle.current?.focus();
        }
      }}>
      <div className="hidden space-y-4 md:block">
        {renderGroups("desktop")}
      </div>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgba(24,40,43,0.08)] md:hidden">
        <div className={`grid ${mobile.items.length === 3 ? "grid-cols-4" : "grid-cols-5"} gap-1 px-2 pt-2`}>
          {mobile.items.map((item) => {
            const Icon = icons[item.icon];
            const active = current?.href === item.href;
            return <Link key={item.href} href={navigationHref(item, businessId, venueId)}
              aria-current={active ? "page" : undefined} onClick={() => setOpen(false)}
              className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ocean ${
                active ? "bg-soft-sea text-ocean" : "text-muted"
              }`}>
              <Icon size={19} aria-hidden="true" />
              <span className="max-w-full truncate">{item.label}</span>
            </Link>;
          })}
          <button ref={toggle} type="button" aria-expanded={open} aria-controls={panelId}
            aria-current={overflowActive ? "page" : undefined} onClick={() => setOpen(!open)}
            className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ocean ${
              overflowActive ? "bg-soft-sea text-ocean" : "text-muted"
            }`}>
            {mobile.overflowIcon === "more" ? <Ellipsis size={19} aria-hidden="true" /> : <UserRound size={19} aria-hidden="true" />}
            <span>{mobile.overflowLabel}</span>
          </button>
        </div>
        <div id={panelId} className={`${open ? "block" : "hidden"} absolute inset-x-0 bottom-full max-h-[65vh] space-y-4 overflow-y-auto overscroll-contain border-t border-line bg-white px-3 py-4 shadow-[0_-8px_24px_rgba(24,40,43,0.08)]`}>
          {renderGroups("mobile", true)}
        </div>
      </div>
    </nav>
  );
}
