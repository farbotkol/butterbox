"use client";

import {
  Bell, Building2, CalendarCheck, CalendarDays, ChartColumn, CircleHelp, ClipboardCheck, Clock, Database, History,
  Hourglass, LayoutDashboard, Megaphone, MoreHorizontal, Settings2, ShieldCheck, Tablet, Timer, UserRound, UsersRound,
  Wallet,
  type LucideIcon,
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
  more: MoreHorizontal, me: UserRound,
};

function NavigationPending() {
  const { pending } = useLinkStatus();

  return (
    <span role={pending ? "status" : undefined} aria-live="polite" className="ml-auto inline-flex h-5 w-5 shrink-0">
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
  const tabs = mobileNavigation(role);
  const primaryItems = tabs.flatMap((tab) => tab.item ? [tab.item] : []);
  const current = activeNavigationItem(pathname, [...groups.flatMap((group) => group.items), helpNavigation]);
  const renderItem = (item: NavigationItem) => {
    const Icon = icons[item.icon];
    const active = current?.href === item.href;
    return <Link key={item.href} href={navigationHref(item, businessId, venueId)}
      aria-current={active ? "page" : undefined} onClick={() => setOpen(false)}
      className={`flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ocean md:w-full md:px-4 ${
        active ? "bg-soft-sea text-ocean" : "text-muted hover:bg-cloud hover:text-ocean"
      }`}>
      <Icon size={18} aria-hidden="true" className="shrink-0" />
      <span className="md:sr-only lg:not-sr-only">{item.label}</span>
      <span className="md:hidden lg:inline-flex"><NavigationPending /></span>
    </Link>;
  };

  return (
    <nav aria-label="Main navigation" className="px-3 pb-3 md:px-2 md:pb-4 lg:px-3"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          toggle.current?.focus();
        }
      }}>
      <div role="group" aria-label="Mobile destinations"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(23,58,64,0.08)] md:hidden">
        {tabs.map((tab) => {
          const Icon = icons[tab.icon];
          const active = tab.item
            ? current?.href === tab.item.href
            : !primaryItems.some((item) => activeNavigationItem(pathname, [item]));
          if (tab.item) {
            return <Link key={tab.id} href={navigationHref(tab.item, businessId, venueId)}
              aria-current={active && !open ? "page" : undefined} onClick={() => setOpen(false)}
              className={`flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 px-1 text-[10px] font-semibold focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ocean ${
                active ? "text-ocean" : "text-muted"
              }`}>
              <Icon size={20} aria-hidden="true" />
              <span className="max-w-full truncate">{tab.label}</span>
            </Link>;
          }
          return <button key={tab.id} ref={toggle} type="button" aria-expanded={open} aria-controls={panelId}
            aria-current={active && !open ? "page" : undefined} onClick={() => setOpen(!open)}
            className={`flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 px-1 text-[10px] font-semibold focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ocean ${
              active || open ? "text-ocean" : "text-muted"
            }`}>
            <Icon size={20} aria-hidden="true" />
            <span className="max-w-full truncate">{tab.label}</span>
          </button>;
        })}
      </div>
      <div id={panelId}
        className={`${open ? "fixed inset-x-3 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 mx-auto block max-h-[70vh] max-w-md overflow-y-auto overscroll-contain rounded-xl border border-line bg-white p-3 shadow-xl" : "hidden"} space-y-4 md:static md:mt-0 md:block md:max-h-none md:max-w-none md:overflow-visible md:rounded-none md:border-0 md:bg-transparent md:p-0 md:shadow-none`}>
        {groups.map((group) => {
          const labelId = `${panelId}-${group.id}`;
          return (
            <div key={group.id} role="group" aria-labelledby={labelId} className="space-y-0.5">
              <p id={labelId} className="px-4 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted md:sr-only lg:not-sr-only">
                {group.label}
              </p>
              {group.items.map(renderItem)}
            </div>
          );
        })}
        <div className="border-t border-line pt-2">{renderItem(helpNavigation)}</div>
      </div>
    </nav>
  );
}
