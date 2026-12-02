import Link from "next/link";
import { rosterPlanningLensHref, rosterViewHref } from "@/lib/roster-view";

type RosterLensNavigationProps = {
  active: "week" | "day" | "planning";
  week: string;
  venue: string;
  business: string;
  department?: string;
  collapsed: readonly string[];
  query?: string;
  day?: string;
  planningDate: string;
};

export function RosterLensNavigation({
  active, week, venue, business, department, collapsed, query, day, planningDate,
}: RosterLensNavigationProps) {
  const views = [
    {
      label: "Week",
      href: rosterViewHref(week, department, collapsed, venue, query, business),
      lens: "week",
    },
    {
      label: "Day",
      href: rosterViewHref(week, department, collapsed, venue, query, business, day ?? week),
      lens: "day",
    },
    {
      label: "Planning",
      href: rosterPlanningLensHref(
        week, department, collapsed, venue, business, planningDate, query, day,
      ),
      lens: "planning",
    },
  ] as const;

  return (
    <nav aria-label="Roster views" className="mt-3 flex flex-wrap gap-2 rounded-lg border border-line bg-white p-2">
      {views.map(({ label, href, lens }) => (
        <Link key={lens} href={href} aria-current={active === lens ? "page" : undefined}
          className={`inline-flex min-h-11 items-center rounded-lg px-4 py-2 text-sm font-semibold ${
            active === lens ? "bg-ocean text-white" : "text-ocean hover:bg-soft-sea"
          }`}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
