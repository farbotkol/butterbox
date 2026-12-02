import { redirect } from "next/navigation";

type PlanningPageProps = {
  searchParams: Promise<{ business?: string; venue?: string; date?: string }>;
};

export default async function RosterPlanningPage({ searchParams }: PlanningPageProps) {
  const { business, venue, date } = await searchParams;
  const params = new URLSearchParams({ lens: "planning" });
  if (business) params.set("business", business);
  if (venue) params.set("venue", venue);
  if (date) {
    params.set("date", date);
    params.set("week", date);
  }
  redirect(`/roster?${params.toString()}`);
}
