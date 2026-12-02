import { randomUUID } from "node:crypto";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  ChevronDown,
  Pencil,
  Plus,
  Send,
  UsersRound,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  confirmShiftOfferClaimAction,
  deleteShiftAction,
  publishRosterAction,
  sendShiftOfferAction,
  setShiftAcknowledgementRequirementAction,
  submitRosterReviewAction,
  withdrawShiftOfferAction,
} from "@/app/actions";
import { AppShell } from "@/components/app-shell";
import { helpHref } from "@/lib/help";
import { CopyRosterForm } from "@/components/copy-roster-form";
import { RosterLensNavigation } from "@/components/roster-lens-navigation";
import { RosterPlanningLens } from "@/components/roster-planning-lens";
import {
  QuickShiftActionMenu, QuickShiftDropTarget, QuickShiftHandle, RosterQuickChangeProvider,
  type QuickShiftWorker,
} from "@/components/roster-quick-changes";
import { RosterTimelineCell } from "@/components/roster-timeline";
import { RosterReviewPanel } from "@/components/roster-review-panel";
import { ConfirmedRosterDelete, RosterKeyboardControls } from "@/components/roster-productivity";
import { ShiftEditor, ShiftEditorDrawer } from "@/components/shift-editor";
import {
  availabilityForDate,
  formatWallTime,
  type AvailabilityException,
  type AvailabilityInterval,
} from "@/lib/availability";
import { readAllPages } from "@/lib/paginated-rows";
import { groupRosterEmployees } from "@/lib/roster-groups";
import { rosterOverlapConflicts } from "@/lib/roster-overlap-conflicts";
import { parseRosterPublicationMode, parseRosterReviews } from "@/lib/roster-review";
import {
  collapsedRosterDepartments, matchesRosterSearch, rosterCreateShiftHref, rosterPlanningLensHref,
  rosterSearchQuery,
  rosterViewHref as buildRosterViewHref, toggleRosterDepartment,
} from "@/lib/roster-view";
import { rosterDayTimeline } from "@/lib/roster-timetable";
import { shiftAcknowledgements } from "@/lib/shift-acknowledgements";
import { shiftConflicts, type ShiftConflict } from "@/lib/shift-conflicts";
import { shiftConversationHref } from "@/lib/shift-conversations";
import {
  defaultOfferExpiry,
  hasShiftStarted,
  ineligibilityLabels,
  loadRosterShiftOffers,
  MAX_OFFERABLE_SHIFTS,
  responseLabels,
  type ManagedShiftOffer,
  type OfferCandidate,
} from "@/lib/shift-offers";
import {
  suggestShiftOfferCandidates,
  type ShiftOfferSuggestion,
} from "@/lib/shift-offer-suggestions";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import { formatWorkedDuration } from "@/lib/worked-time";
import {
  addDays,
  formatDay,
  formatLocalDateTime,
  formatTime,
  getVenueDate,
  getWeekStart,
  localMidnightAsUtc,
  getWorkspace,
} from "@/lib/workspace";

const rosterSlotStarts = ["00:00", "06:00", "12:00", "18:00"];

type RosterPageProps = {
  searchParams: Promise<{ business?: string;
    week?: string;
    venue?: string;
    department?: string;
    collapsed?: string | string[];
    error?: string;
    saved?: string;
    deleted?: string;
    published?: string;
    copied?: string;
    ack_requirement?: string;
    edit?: string;
    edit_department?: string;
    agenda_date?: string;
    return_department?: string;
    created?: string;
    offer?: string;
    review?: string;
    q?: string | string[];
    day?: string;
    lens?: string;
    date?: string;
    create_date?: string;
    create_start?: string;
    create_department?: string;
    create_employee?: string;
  }>;
};

type PublicationReachability = {
  publication_id: string;
  inaccessible_count: number;
};
type OwnDepartment = { employee_id: string; department_id: string; name: string; active: boolean };

const errorMessages: Record<string, string> = {
  invalid: "Check the shift details and try again.",
  overlap: "That employee already has a shift during this time.",
  permission: "You don't have permission to change that department's roster.",
  save: "We couldn't save that shift. Check the date, employee and role.",
  delete: "We couldn't delete that shift. Published shifts cannot be deleted.",
  "delete-stale": "This draft changed since you opened the confirmation. Review the current shift and confirm deletion again.",
  publish: "We couldn't publish this roster. Check your permissions and try again.",
  "publish-unavailable": "This roster has unavailable workers. Review the affected shifts before publishing.",
  "publish-overlap": "This roster has overlapping shifts. Review the affected shifts before publishing.",
  "publish-duration": "This roster has shifts longer than 24 hours. Review the affected shifts before publishing.",
  "publish-busy": "The roster is being changed. Wait for the other change to finish, then try publishing again.",
  "publish-unknown": "The server could not confirm the publication result. Reload the roster before trying again.",
  "publish-acknowledgement": "Assign the open shift that requires acknowledgement, or remove its requirement before publishing.",
  review: "We couldn't update this roster review. Check your permissions and try again.",
  "review-permission": "You cannot decide this review. A different authorised reviewer with access to this department is required.",
  "review-settings": "The publication setting changed. Reload the roster and review the current setting before proceeding.",
  "review-pending": "A review is already pending for this department and week. Review or withdraw it first.",
  "review-empty": "There are no draft shifts to submit for review.",
  "review-stale": "The submitted drafts changed. Withdraw or reject the review and submit the current drafts.",
  "review-decided": "This review was already decided or the request was reused. Reload the roster before trying again.",
  "review-reason": "Enter a rejection reason of up to 500 characters and try again.",
  "review-unknown": "The server could not confirm the review result. Reload the roster before trying again.",
  acknowledgement: "We couldn't update the acknowledgement requirement. Check the draft, employee and your permissions, then try again.",
  inactive: "That department or job role is inactive. Choose an active one for new shifts.",
  "no-eligible": "No eligible worker is available. Check availability, leave, qualifications and overlapping shifts.",
  offer: "We couldn't update that shift offer. Check your permissions and try again.",
  "offer-audience": "Choose between 1 and 200 eligible team members to offer the shift to.",
  "offer-expiry": "Choose an offer expiry in the future and before the shift starts.",
  "offer-ineligible": "A selected team member is no longer eligible. Review the list and try again.",
  "offer-exists": "This shift already has an open offer.",
  "offer-shift": "Only upcoming published open shifts can be offered.",
  "offer-filled": "This shift has already been filled by another confirmation.",
  "offer-closed": "This offer is no longer open, or the shift has already started or been filled.",
  "offer-claim": "Only a team member who claimed the shift can be confirmed.",
  "offer-claim-unavailable": "That team member is no longer available or eligible, so they were not confirmed. The shift is still open.",
  "offer-retry": "The roster changed while confirming. Reload and try again.",
  "offer-unknown": "The server could not confirm the result. Reload the roster before trying again.",
};

function withRosterReturnContext(
  href: string, department: string | undefined, day: string | undefined, search: string | null,
) {
  const url = new URL(href, "http://localhost");
  if (department) {
    if (department === "all" && url.searchParams.has("edit")) {
      const targetDepartment = url.searchParams.get("department");
      if (targetDepartment) url.searchParams.set("edit_department", targetDepartment);
      url.searchParams.set("department", "all");
    } else if (department === "all" && url.searchParams.has("create_start")) {
      const targetDepartment = url.searchParams.get("department");
      if (targetDepartment) url.searchParams.set("create_department", targetDepartment);
      url.searchParams.set("department", "all");
    }
    url.searchParams.set("return_department", department);
  }
  if (day) url.searchParams.set("day", day);
  if (search) url.searchParams.set("q", search);
  return `${url.pathname}${url.search}${url.hash}`;
}

const offerMessages: Record<string, string> = {
  sent: "Shift offer sent. The shift stays open until you confirm a claim.",
  withdrawn: "Shift offer withdrawn.",
  confirmed: "Claim confirmed and the shift assigned.",
};

const reviewMessages: Record<string, string> = {
  submitted: "Roster submitted for review. The submitted shifts remain private until approved.",
  approved: "Roster approved and the reviewed shifts published.",
  rejected: "Roster review rejected. The submitted shifts remain drafts.",
  withdrawn: "Roster review withdrawn. The submitted shifts remain drafts.",
};

type OfferFormContext = { week: string; businessId: string; venueId: string; filterDepartment?: string; collapsed: string[] };

function OfferContextFields({ context }: { context: OfferFormContext }) {
  return (
    <>
      <input type="hidden" name="venue_id" value={context.venueId} />
      <input type="hidden" name="week" value={context.week} />
      {context.filterDepartment && <input type="hidden" name="filter_department" value={context.filterDepartment} />}
      <CollapsedFields departments={context.collapsed} />
    </>
  );
}

function ShiftOfferPanel({ shiftId, label, startsAt, timezone, offer, candidates, suggestions, employeeNames, context }: {
  shiftId: string; label: string; startsAt: string; timezone: string;
  offer?: ManagedShiftOffer; candidates?: OfferCandidate[];
  suggestions: ShiftOfferSuggestion[] | null;
  employeeNames: Map<string, string>; context: OfferFormContext;
}) {
  const { businessId, venueId } = context;
  const formatStamp = (value: string) => new Intl.DateTimeFormat("en-AU", {
    timeZone: timezone, day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
  }).format(new Date(value));
  if (offer) {
    return (
      <section aria-label={`Offer for ${label}`} className="mt-2 rounded-lg border border-amber-200 bg-white p-3 text-xs">
        <p className="font-semibold text-amber-900">
          Offered to {offer.recipients.length} · sent <time dateTime={offer.created_at}>{formatStamp(offer.created_at)}</time>
          {" · "}expires <time dateTime={offer.expires_at}>{formatStamp(offer.expires_at)}</time>
        </p>
        <ul className="mt-2 space-y-1.5">
          {offer.recipients.map((recipient) => {
            const name = employeeNames.get(recipient.employee_id) ?? "Team member";
            return (
              <li key={recipient.employee_id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-medium text-ink">{name}</span>{" — "}
                  {recipient.outcome === "unavailable" ? "Not confirmed: unavailable" : responseLabels[recipient.response]}
                  {recipient.responded_at && (
                    <> · <time dateTime={recipient.responded_at}>{formatStamp(recipient.responded_at)}</time></>
                  )}
                </span>
                {recipient.response === "accepted" && !recipient.outcome && (
                  <form action={confirmShiftOfferClaimAction}>
                    <OfferContextFields context={context} />
                    <input type="hidden" name="offer_id" value={offer.id} />
                    <input type="hidden" name="employee_id" value={recipient.employee_id} />
                    <button type="submit" aria-label={`Confirm ${name} for ${label}`}
                      className="rounded bg-ocean px-2 py-1 font-semibold text-white hover:bg-ocean/90">
                      Confirm
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
        <form action={withdrawShiftOfferAction} className="mt-2">
          <OfferContextFields context={context} />
          <input type="hidden" name="offer_id" value={offer.id} />
          <button type="submit" aria-label={`Withdraw offer for ${label}`}
            className="rounded border border-amber-300 px-2 py-1 font-semibold text-amber-900 hover:bg-amber-50">
            Withdraw offer
          </button>
        </form>
      </section>
    );
  }
  if (!candidates) return null;
  const eligible = candidates.filter((candidate) => !candidate.ineligibility);
  const audienceTooLarge = eligible.length > 200;
  const expiryId = `offer-expiry-${shiftId}`;
  return (
    <details className="mt-2 rounded-lg border border-amber-200 bg-white text-xs">
      <summary className="cursor-pointer px-3 py-2 font-semibold text-amber-900">Offer shift</summary>
      <form action={sendShiftOfferAction} className="space-y-2 px-3 pb-3">
        <OfferContextFields context={context} />
        <input type="hidden" name="shift_id" value={shiftId} />
        <details className="rounded border border-line bg-soft-sand">
          <summary className="cursor-pointer px-3 py-2 font-semibold text-ocean">Suggested candidates</summary>
          <div className="space-y-2 px-3 pb-3 text-muted">
            <p>
              Rule-based suggestions, not a generative AI model. Eligible staff are checked for role
              restrictions, availability and overlapping work. A matching role tag ranks first, then
              the least scheduled time this week in this department. Ties use a stable identifier.
            </p>
            <p>
              Scheduled time includes breaks and draft or published shifts starting this week; other
              departments, venues and businesses are excluded. A missing availability pattern may be
              treated as available, not confirmed availability. Data can change: refresh before choosing.
              No offer is sent until you review the selected staff and choose Send offer; confirming a claim is separate.
            </p>
            <Link href={helpHref("shifts", businessId, venueId)} className="inline-block font-semibold text-ocean underline">
              Help with open shifts
            </Link>
            {suggestions === null ? (
              <p role="alert" className="font-semibold text-red-800">
                Suggestions are unavailable. Reload the roster before relying on them.
              </p>
            ) : suggestions.length === 0 ? (
              <p>No eligible suggestions are available for this shift.</p>
            ) : (
              <ol aria-label={`Suggested candidates for ${label}`} className="list-decimal space-y-2 pl-5">
                {suggestions.map((suggestion) => (
                  <li key={suggestion.employeeId} className="break-words">
                    <span className="font-semibold text-ink">{suggestion.employeeName}</span>
                    {" — "}{suggestion.roleMatch === "recorded" ? "Matching role tag recorded"
                      : suggestion.roleMatch === "not_recorded" ? "No matching role tag recorded"
                      : "No matching active role tag configured"}
                    {" · "}{formatWorkedDuration(suggestion.scheduledSeconds)} scheduled
                    {" · "}{suggestion.hasAvailabilityPattern ? "Availability pattern on file"
                      : "No availability pattern visible"}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </details>
        <fieldset>
          <legend className="font-semibold text-ink">Invite eligible team members for {label}</legend>
          {candidates.length === 0 && <p className="mt-1 text-muted">No active team members are linked to this department.</p>}
          {audienceTooLarge && (
            <p className="mt-1 text-muted">
              More than 200 team members are eligible. Select up to 200 to send this offer.
            </p>
          )}
          <ul className="mt-1 space-y-1">
            {candidates.map((candidate) => (
              <li key={candidate.employee_id}>
                <label className={`flex items-center gap-2 ${candidate.ineligibility ? "text-muted" : "text-ink"}`}>
                  <input type="checkbox" name="employee_id" value={candidate.employee_id}
                    disabled={Boolean(candidate.ineligibility)} defaultChecked={!candidate.ineligibility && !audienceTooLarge} />
                  <span>{candidate.employee_name}</span>
                  {candidate.ineligibility && <span>· {ineligibilityLabels[candidate.ineligibility]}</span>}
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
        <div>
          <label htmlFor={expiryId} className="block font-semibold text-ink">Offer expires</label>
          <input id={expiryId} type="datetime-local" name="expires_at" required
            defaultValue={formatLocalDateTime(defaultOfferExpiry(startsAt), timezone)}
            max={formatLocalDateTime(startsAt, timezone)}
            className="mt-1 rounded border border-line px-2 py-1" />
        </div>
        <button type="submit" disabled={eligible.length === 0}
          className="rounded-lg bg-ocean px-3 py-2 font-semibold text-white hover:bg-ocean/90 disabled:opacity-50">
          Send offer
        </button>
      </form>
    </details>
  );
}

const conflictMessages: Record<ShiftConflict, string> = {
  "invalid-duration": "Shift exceeds 24 hours; review availability manually",
  "overlapping-shift": "Overlaps another shift",
  "blocked-date": "Date blocked",
  "approved-leave": "Approved leave",
  "recurring-availability": "Outside submitted availability",
};

function ConflictNotice({ label, conflicts, open = false }: {
  label: string; conflicts: ShiftConflict[]; open?: boolean;
}) {
  if (conflicts.length === 0) return null;
  return (
    <div role="note" aria-label={label}
      className="mt-1 rounded border border-rose-200 bg-rose-50 px-1.5 py-1 text-[10px] font-medium text-rose-900">
      <span className="block font-semibold">Conflict</span>
      {conflicts.map((conflict) => (
        <span key={conflict} className="block">
          {open && conflict === "invalid-duration" ? "Shift exceeds 24 hours" : conflictMessages[conflict]}
        </span>
      ))}
    </div>
  );
}

function isManager(role: string) {
  return ["owner", "admin", "general_manager", "foh_manager", "boh_manager", "department_manager"].includes(role);
}

function weekInput(date: string, hour: number) {
  return `${date}T${String(hour).padStart(2, "0")}:00`;
}

function addWallHours(value: string, hours: number) {
  const date = new Date(`${value}:00Z`);
  date.setUTCHours(date.getUTCHours() + hours);
  return date.toISOString().slice(0, 16);
}

function CollapsedFields({ departments }: { departments: readonly string[] }) {
  return departments.map((departmentId) => (
    <input key={departmentId} type="hidden" name="collapsed" value={departmentId} />
  ));
}

function AcknowledgementRequirementControl({
  shiftId, departmentId, required, label, week, venueId, filterDepartment, collapsed,
}: {
  shiftId: string; departmentId: string; required: boolean; label: string;
  week: string; venueId: string; filterDepartment?: string; collapsed: string[];
}) {
  return (
    <form action={setShiftAcknowledgementRequirementAction} className="mt-1">
      <input type="hidden" name="shift_id" value={shiftId} />
      <input type="hidden" name="department_id" value={departmentId} />
      <input type="hidden" name="venue_id" value={venueId} />
      <input type="hidden" name="week" value={week} />
      <input type="hidden" name="required" value={String(!required)} />
      {filterDepartment && <input type="hidden" name="filter_department" value={filterDepartment} />}
      <CollapsedFields departments={collapsed} />
      <button type="submit"
        aria-label={required ? `Remove requirement (acknowledgement) for ${label}` : `Require acknowledgement for ${label}`}
        className="rounded border border-ocean/30 bg-white px-2 py-1 text-[10px] font-semibold text-ocean hover:bg-soft-sea">
        {required ? "Remove requirement" : "Require acknowledgement"}
      </button>
    </form>
  );
}

export default async function RosterPage({ searchParams }: RosterPageProps) {
  if (!isSupabaseConfigured()) redirect("/login?error=setup");
  const params = await searchParams;
  const workspace = await getWorkspace(params.venue, { businessId: params.business, page: true });
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the roster workspace.", { message: workspace.message });
    return (
      <main className="mx-auto mt-20 max-w-lg rounded-2xl bg-white p-8">
        <h1 className="text-xl font-semibold">Roster unavailable</h1>
        <p role="alert" className="mt-3 text-sm text-muted">
          We couldn&apos;t load the selected venue. Check your access and connection, then try again.
        </p>
        <Link href="/roster" className="mt-4 inline-block text-sm font-semibold text-ocean">
          Return to an available roster
        </Link>
      </main>
    );
  }

  const search = rosterSearchQuery(params.q);
  if (search === null) console.error("Invalid roster team-member search.");
  const rosterViewHref = (
    week: string, department: string | undefined, collapsed: readonly string[], venue?: string, day?: string,
  ) => buildRosterViewHref(week, department, collapsed, venue, search ?? "", workspace.business.id, day);
  const week = getWeekStart(params.week, workspace.venue.timezone);
  const days = Array.from({ length: 7 }, (_, index) => addDays(week, index));
  const selectedDay = typeof params.day === "string" && days.includes(params.day) ? params.day : undefined;
  if (params.lens === "planning") {
    return (
      <RosterPlanningLens
        workspace={workspace}
        week={week}
        date={params.date}
        day={selectedDay}
        department={params.department}
        collapsed={params.collapsed}
        query={search}
      />
    );
  }
  const weekEnd = addDays(week, 7);
  const startAt = localMidnightAsUtc(week, workspace.venue.timezone);
  const endAt = localMidnightAsUtc(weekEnd, workspace.venue.timezone);
  const [venueResult, departmentResult, employeeResult, jobRoleResult, linkResult, ownDepartmentsResult, patternResult, intervalResult, shiftResult] = await Promise.all([
    readAllPages((from, to) => workspace.supabase.from("venues")
      .select("id, name, block_manual_unavailability, block_publish_unavailability, block_publish_overlap, block_publish_long_shift, roster_publication_mode", { count: "exact" })
      .eq("business_id", workspace.business.id).order("created_at").order("id").range(from, to),
    (venue) => venue.id),
    readAllPages((from, to) => workspace.supabase.from("departments")
      .select("id, name, active", { count: "exact" }).eq("venue_id", workspace.venue.id)
      .order("name").order("id").range(from, to), (department) => department.id),
    readAllPages((from, to) => workspace.supabase.from("employees")
      .select("id, name, department_id, role_title, active", { count: "exact" })
      .eq("venue_id", workspace.venue.id).order("name").order("id").range(from, to), (employee) => employee.id),
    readAllPages((from, to) => workspace.supabase.from("job_roles")
      .select("id, name, department_id", { count: "exact" }).eq("venue_id", workspace.venue.id)
      .eq("active", true).order("name").order("id").range(from, to), (role) => role.id),
    readAllPages((from, to) => workspace.supabase.from("employee_departments")
      .select("employee_id, department_id", { count: "exact" }).eq("business_id", workspace.business.id)
      .order("employee_id").order("department_id").range(from, to),
    (link) => `${link.employee_id}:${link.department_id}`),
    readAllPages<OwnDepartment>((from, to) => workspace.supabase.rpc("list_own_linked_roster_departments", {
      p_business_id: workspace.business.id,
      p_venue_id: workspace.venue.id,
    }, { count: "exact" }).order("employee_id").order("department_id").range(from, to),
    (department) => `${department.employee_id}:${department.department_id}`),
    readAllPages((from, to) => workspace.supabase.from("employee_availability_patterns")
      .select("employee_id", { count: "exact" })
      .eq("venue_id", workspace.venue.id).order("employee_id").range(from, to),
      (pattern) => pattern.employee_id),
    readAllPages((from, to) => workspace.supabase.from("employee_availability_intervals")
      .select("id, employee_id, weekday, start_minute, end_minute", { count: "exact" })
      .eq("venue_id", workspace.venue.id).order("id").range(from, to),
      (interval) => interval.id),
    readAllPages((from, to) => workspace.supabase.from("shifts")
      .select("id, department_id, employee_id, role_title, starts_at, ends_at, break_minutes, is_published, requires_acknowledgement, updated_at", { count: "exact" })
      .eq("venue_id", workspace.venue.id).eq("status", "scheduled")
      .gte("starts_at", startAt).lt("starts_at", endAt).order("starts_at").order("id").range(from, to),
    (shift) => shift.id),
  ]);
  const exceptionDates = [
    week,
    addDays(weekEnd, -1),
    ...(shiftResult.data ?? [])
      .filter((shift) => shift.employee_id &&
        new Date(shift.ends_at).valueOf() - new Date(shift.starts_at).valueOf() <= 24 * 60 * 60 * 1000)
      .map((shift) => getVenueDate(shift.ends_at, workspace.venue.timezone)),
  ].sort();
  // Include overnight shifts and clock changes that cross local date boundaries.
  const [exceptionResult, overlapResult] = await Promise.all([
    readAllPages((from, to) => workspace.supabase
      .from("employee_availability_exceptions")
      .select("id, employee_id, starts_on, ends_on, exception_type, status", { count: "exact" })
      .eq("venue_id", workspace.venue.id)
      .lte("starts_on", addDays(exceptionDates[exceptionDates.length - 1], 2))
      .gte("ends_on", addDays(exceptionDates[0], -2))
      .order("id").range(from, to), (exception) => exception.id),
    rosterOverlapConflicts(workspace.supabase, workspace.business.id, workspace.venue.id,
      (shiftResult.data ?? []).map((shift) => shift.id)),
  ]);
  const departmentRows = departmentResult.data;
  const employeeRows = employeeResult.data;
  const jobRoleRows = jobRoleResult.data;
  const ownDepartments = ownDepartmentsResult.data ?? [];
  const linkRows = [
    ...(linkResult.data ?? []),
    ...ownDepartments.map(({ employee_id, department_id }) => ({ employee_id, department_id })),
  ];
  const departmentMap = new Map((departmentRows ?? []).map((department) => [department.id, department]));
  for (const department of ownDepartments) {
    if (!departmentMap.has(department.department_id)) {
      departmentMap.set(department.department_id, {
        id: department.department_id,
        name: department.name,
        active: department.active,
      });
    }
  }
  const departments = [...departmentMap.values()].sort((a, b) => a.name.localeCompare(b.name));
  const defaultDepartment =
    departments.find((department) => department.id === workspace.membership.department_id)?.id ??
    departments[0]?.id;
  const selectedDepartment =
    params.department === "all"
      ? undefined
      : departments.find((department) => department.id === params.department)?.id ??
        defaultDepartment;
  const filterDepartment = selectedDepartment ?? (params.department === "all" ? "all" : undefined);
  const returnDepartment = params.department === "all" || params.return_department === "all"
    ? "all"
    : departments.some((department) => department.id === params.return_department)
      ? params.return_department : selectedDepartment;

  const loadError = venueResult.error || departmentResult.error || employeeResult.error || jobRoleResult.error ||
    linkResult.error || ownDepartmentsResult.error || patternResult.error || intervalResult.error ||
    exceptionResult.error || overlapResult.error || shiftResult.error;
  const currentVenue = venueResult.data?.find((venue) => venue.id === workspace.venue.id);
  const rosterMode = parseRosterPublicationMode(currentVenue?.roster_publication_mode);
  if (loadError || !currentVenue || !rosterMode) {
    console.error("Could not load the roster.", loadError
      ? { code: loadError.code, message: loadError.message }
      : { message: "The selected venue or its publication setting is unavailable." });
    return (
      <AppShell businessName={workspace.business.name} businessId={workspace.business.id} businessCount={workspace.businesses.length} email={workspace.user.email ?? ""}
        role={workspace.membership.role} venueId={workspace.venue.id} venueName={workspace.venue.name}>
        <h1 className="text-3xl font-semibold">Weekly roster</h1>
        <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-red-800">
          We couldn&apos;t load the roster. Try again before making changes.
        </p>
      </AppShell>
    );
  }
  const shifts = shiftResult.data;

  const visibleShifts = (shifts ?? []).filter(
    (shift) => !selectedDepartment || shift.department_id === selectedDepartment,
  );
  const patternEmployees = new Set((patternResult.data ?? []).map((pattern) => pattern.employee_id));
  const employeeIntervals = new Map<string, AvailabilityInterval[]>();
  for (const interval of intervalResult.data ?? []) {
    const intervals = employeeIntervals.get(interval.employee_id) ?? [];
    intervals.push(interval);
    employeeIntervals.set(interval.employee_id, intervals);
  }
  const employeeExceptions = new Map<string, AvailabilityException[]>();
  for (const exception of exceptionResult.data ?? []) {
    const exceptions = employeeExceptions.get(exception.employee_id) ?? [];
    exceptions.push(exception);
    employeeExceptions.set(exception.employee_id, exceptions);
  }
  const availabilityIntervals = (employeeId: string) => patternEmployees.has(employeeId)
    ? employeeIntervals.get(employeeId) ?? [] : null;
  const overlapRows: { shift_id: string }[] = overlapResult.data ?? [];
  const overlappingShifts = new Set(overlapRows.map((conflict) => conflict.shift_id));
  const conflictsByShift = new Map<string, ShiftConflict[]>();
  for (const shift of visibleShifts) {
    const conflicts = shiftConflicts({
      startsAt: shift.starts_at,
      endsAt: shift.ends_at,
      timezone: workspace.venue.timezone,
      intervals: shift.employee_id ? availabilityIntervals(shift.employee_id) : null,
      exceptions: shift.employee_id ? employeeExceptions.get(shift.employee_id) ?? [] : [],
    });
    if (overlappingShifts.has(shift.id)) conflicts.unshift("overlapping-shift");
    conflictsByShift.set(shift.id, conflicts);
  }
  const employees = (employeeRows ?? []).filter(
    (employee) =>
      employee.active && (!selectedDepartment ||
        (linkRows ?? []).some(
          (link) => link.employee_id === employee.id && link.department_id === selectedDepartment,
        )),
  );
  const rosterGroups = groupRosterEmployees(
    departments.filter((department) => !selectedDepartment || department.id === selectedDepartment),
    employeeRows ?? [],
    linkRows ?? [],
    visibleShifts,
  );
  const matchingGroups = search === null ? [] : rosterGroups.map((group) => ({
    ...group, employees: group.employees.filter((employee) => matchesRosterSearch(employee.name, search)),
  })).filter((group) => !search || group.employees.length > 0);
  const matchingEmployeeIds = new Set(matchingGroups.flatMap(({ employees: groupEmployees }) =>
    groupEmployees.map((employee) => employee.id),
  ));
  const agendaShifts = visibleShifts.filter((shift) =>
    !shift.employee_id || matchingEmployeeIds.has(shift.employee_id),
  );
  const scheduleDays = selectedDay ? [selectedDay] : days;
  const scheduleShifts = visibleShifts.filter((shift) =>
    scheduleDays.includes(getVenueDate(shift.starts_at, workspace.venue.timezone)),
  );
  const canManage = isManager(workspace.membership.role);
  const canManageDepartment = (departmentId: string) => {
    const { role, venue_id: venueId, department_id: departmentIdScope } = workspace.membership;
    if (["owner", "admin"].includes(role)) return true;
    if (venueId && venueId !== workspace.venue.id) return false;
    return role === "general_manager" ||
      (["foh_manager", "boh_manager", "department_manager"].includes(role) &&
        departmentIdScope === departmentId);
  };
  const shiftEditHref = (shiftId: string, departmentId: string) => withRosterReturnContext(
    `${rosterViewHref(week, departmentId, collapsed, workspace.venue.id, selectedDay)}&edit=${shiftId}`,
    returnDepartment ?? filterDepartment ?? departmentId, selectedDay, search,
  );
  const canManageSelectedDepartment = selectedDepartment
    ? canManageDepartment(selectedDepartment) : false;
  const quickWorkers: QuickShiftWorker[] = [];
  const quickWorkerIds = new Set<string>();
  const employeesById = new Map((employeeRows ?? []).map((employee) => [employee.id, employee]));
  for (const link of linkRows) {
    const employee = employeesById.get(link.employee_id);
    const department = departmentMap.get(link.department_id);
    const key = `${link.department_id}:${link.employee_id}`;
    if (employee?.active && department?.active && canManageDepartment(department.id) &&
      !quickWorkerIds.has(key)) {
      quickWorkerIds.add(key);
      quickWorkers.push({ id: employee.id, name: employee.name, departmentId: department.id });
    }
  }
  quickWorkers.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const acknowledgementStatuses = await shiftAcknowledgements(
    workspace.supabase, workspace.business.id, workspace.venue.id,
    visibleShifts.filter((shift) => shift.is_published && shift.requires_acknowledgement)
      .map((shift) => shift.id),
  );
  const [publicationHistory, notificationReachability, reviewResult] = canManageSelectedDepartment && selectedDepartment
    ? await Promise.all([
        readAllPages((from, to) => workspace.supabase.from("roster_publications")
          .select("id, version, published_at, venue_timezone, new_shift_count, shift_count, notifications_recorded", { count: "exact" })
          .eq("business_id", workspace.business.id).eq("venue_id", workspace.venue.id)
          .eq("department_id", selectedDepartment).eq("week_start", week)
          .order("version", { ascending: false }).range(from, to), (publication) => publication.id),
        readAllPages<PublicationReachability>((from, to) => workspace.supabase.rpc(
          "list_roster_notification_reachability",
          {
            p_business_id: workspace.business.id, p_venue_id: workspace.venue.id,
            p_department_id: selectedDepartment, p_week_start: week,
          },
          { count: "exact" },
        ).order("publication_id").range(from, to), (result) => result.publication_id),
        workspace.supabase.rpc("list_roster_reviews", {
          p_business_id: workspace.business.id, p_venue_id: workspace.venue.id,
          p_department_id: selectedDepartment, p_week_start: week,
        }),
      ])
    : [null, null, null];
  const reviews = reviewResult ? parseRosterReviews(reviewResult.data) : [];
  const reviewLoadError = Boolean(reviewResult?.error) || reviews === null;
  if (reviewLoadError) {
    console.error("Could not load roster reviews.", {
      code: reviewResult?.error?.code,
      message: reviewResult?.error?.message ?? "The server returned an invalid review snapshot.",
    });
  }
  if (publicationHistory?.error) {
    console.error("Could not load roster publication history.", {
      code: publicationHistory.error.code,
      message: publicationHistory.error.message,
    });
  }
  const reachabilityByPublication = new Map(
    (notificationReachability?.data ?? []).map((result) => [result.publication_id, result.inaccessible_count]),
  );
  const incompleteReachability = publicationHistory?.data?.some((publication) => {
    const count = reachabilityByPublication.get(publication.id);
    return count === undefined || !Number.isSafeInteger(count) || count < 0;
  }) ?? false;
  const reachabilityError = notificationReachability?.error || incompleteReachability;
  if (reachabilityError) {
    console.error("Could not load roster notification reachability.", {
      code: notificationReachability?.error?.code,
      message: notificationReachability?.error?.message ?? "The result did not cover every publication.",
    });
  }
  const selectedDepartmentActive =
    departments.find((department) => department.id === selectedDepartment)?.active ?? false;
  const offerableShiftIds = visibleShifts.filter((shift) => !shift.employee_id && shift.is_published &&
    !hasShiftStarted(shift.starts_at) && canManageDepartment(shift.department_id) &&
    departments.find((department) => department.id === shift.department_id)?.active)
    .map((shift) => shift.id).slice(0, MAX_OFFERABLE_SHIFTS);
  const rosterOffers = await loadRosterShiftOffers(
    workspace.supabase, workspace.business.id, workspace.venue.id, offerableShiftIds,
  );
  const roleAssignments = rosterOffers && rosterOffers.candidates.size > 0
    ? await readAllPages((from, to) => workspace.supabase.from("employee_job_roles")
      .select("employee_id, department_id, job_role_id", { count: "exact" })
      .eq("business_id", workspace.business.id).eq("venue_id", workspace.venue.id)
      .order("employee_id").order("job_role_id").range(from, to),
    (assignment) => `${assignment.employee_id}:${assignment.job_role_id}`)
    : { data: [], error: null };
  if (roleAssignments.error) {
    console.error("Could not load role tags for shift suggestions.", {
      code: roleAssignments.error.code, message: roleAssignments.error.message,
    });
  }
  const suggestionsByShift = new Map<string, ShiftOfferSuggestion[] | null>();
  for (const shift of visibleShifts) {
    const candidates = rosterOffers?.candidates.get(shift.id);
    if (!candidates) continue;
    const suggestions = suggestShiftOfferCandidates({
      candidates, departmentId: shift.department_id, roleTitle: shift.role_title,
      roles: jobRoleRows ?? [], assignments: roleAssignments.data, shifts: shifts ?? [], patternEmployees,
    });
    if (roleAssignments.data && suggestions === null) {
      console.error("Could not rank shift suggestions because a scheduled duration was invalid.", { shiftId: shift.id });
    }
    suggestionsByShift.set(shift.id, suggestions);
  }
  const employeeNames = new Map((employeeRows ?? []).map((employee) => [employee.id, employee.name]));
  const requestedEditDepartment = selectedDepartment ?? departments.find(
    (department) => department.id === params.edit_department,
  )?.id;
  const editingShift = params.edit && requestedEditDepartment &&
    canManageDepartment(requestedEditDepartment) &&
    departments.find((department) => department.id === requestedEditDepartment)?.active
    ? visibleShifts.find((shift) =>
        shift.id === params.edit && shift.department_id === requestedEditDepartment && !shift.is_published)
    : undefined;
  const requestedCreateDate = typeof params.create_date === "string" && days.includes(params.create_date)
    ? params.create_date : undefined;
  const requestedCreateStart = requestedCreateDate && typeof params.create_start === "string" &&
    new RegExp(`^${requestedCreateDate}T(?:00|06|12|18):00$`).test(params.create_start)
    ? params.create_start : undefined;
  const requestedCreateDepartment = selectedDepartment ?? departments.find(
    (department) => department.id === params.create_department,
  )?.id;
  const createDepartmentActive = departments.find((department) => department.id === requestedCreateDepartment)?.active;
  const createStart = requestedCreateDepartment && createDepartmentActive &&
    canManageDepartment(requestedCreateDepartment) ? requestedCreateStart : undefined;
  const editorDepartmentId = editingShift?.department_id ??
    (createStart ? requestedCreateDepartment : selectedDepartment);
  const editorEmployees = employees.filter((employee) => !editorDepartmentId ||
    linkRows.some((link) => link.employee_id === employee.id && link.department_id === editorDepartmentId));
  const unavailableEmployee = editingShift?.employee_id &&
    !editorEmployees.some((employee) => employee.id === editingShift.employee_id)
    ? employeeRows?.find((employee) => employee.id === editingShift.employee_id) ?? {
        id: editingShift.employee_id,
        name: "Former team member",
        role_title: "Profile unavailable",
      }
    : undefined;
  const roleSuggestions = (jobRoleRows ?? []).filter(
    (role) => role.department_id === editorDepartmentId,
  );
  const createEmployee = createStart && typeof params.create_employee === "string"
    ? editorEmployees.find((employee) => employee.id === params.create_employee)
    : undefined;
  const errorMessage = params.error ? errorMessages[params.error] : undefined;
  const previousWeek = addDays(week, -7);
  const nextWeek = addDays(week, 7);
  const collapsed = collapsedRosterDepartments(params.collapsed, departments.map((department) => department.id));
  const createSlotsFor = (date: string, departmentId: string, employeeId?: string) =>
    rosterSlotStarts.map((start) => ({
      start,
      href: withRosterReturnContext(rosterCreateShiftHref(
        week, departmentId, collapsed, workspace.venue.id, workspace.business.id, date, start, employeeId,
      ), returnDepartment ?? departmentId, selectedDay, search),
    }));
  const weekLabel = `${formatDay(week)} – ${formatDay(addDays(week, 6))}`;
  const addDepartmentId = selectedDepartment
    ? (canManageSelectedDepartment && selectedDepartmentActive ? selectedDepartment : undefined)
    : [departments.find((department) => department.id === defaultDepartment), ...departments]
        .find((department) => department?.active && canManageDepartment(department.id))?.id;
  const primaryAddHref = addDepartmentId
    ? withRosterReturnContext(rosterCreateShiftHref(
        week, addDepartmentId, collapsed, workspace.venue.id, workspace.business.id, selectedDay ?? week, "06:00",
      ), returnDepartment ?? addDepartmentId, selectedDay, search)
    : undefined;
  const copiedCount = params.copied && /^\d+$/.test(params.copied) &&
    Number.isSafeInteger(Number(params.copied)) ? Number(params.copied) : undefined;
  const shiftEditorProps = {
    businessId: workspace.business.id,
    week,
    venueId: workspace.venue.id,
    departmentId: editorDepartmentId!,
    returnDepartment: returnDepartment ?? editorDepartmentId!,
    day: selectedDay,
    search: search ?? undefined,
    collapsed,
    employees: editorEmployees,
    unavailableEmployee,
    roleSuggestions: roleSuggestions.map((role) => role.name),
    shiftId: editingShift?.id,
    agendaDate: typeof params.agenda_date === "string" && scheduleDays.includes(params.agenda_date)
      ? params.agenda_date : undefined,
    expectedUpdatedAt: editingShift?.updated_at,
    cancelHref: rosterViewHref(
      week, returnDepartment ?? selectedDepartment, collapsed, workspace.venue.id, selectedDay,
    ),
    initialValues: {
      role: editingShift?.role_title ?? createEmployee?.role_title ?? "",
      employee: editingShift?.employee_id ?? createEmployee?.id ?? "",
      start: editingShift ? formatLocalDateTime(editingShift.starts_at, workspace.venue.timezone)
        : createStart ?? weekInput(week, 8),
      end: editingShift ? formatLocalDateTime(editingShift.ends_at, workspace.venue.timezone)
        : createStart ? addWallHours(createStart, 4) : weekInput(week, 16),
      break: String(editingShift?.break_minutes ?? 30),
    },
  };

  return (
    <AppShell
      businessName={workspace.business.name} businessId={workspace.business.id} businessCount={workspace.businesses.length}
      email={workspace.user.email ?? ""}
      role={workspace.membership.role}
      venueId={workspace.venue.id} venueName={workspace.venue.name}
    >
      <div className="flex flex-col">
      <div className="flex flex-col gap-3 max-sm:-order-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 id="roster-heading" tabIndex={-1} className="text-2xl font-semibold sm:text-3xl">Weekly roster</h1>
          <p className="mt-1 break-words text-sm text-muted">
            {workspace.venue.name} · {selectedDepartment
              ? departments.find((department) => department.id === selectedDepartment)?.name
              : "All departments"} · Monday–Sunday
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-line bg-white p-1.5">
            <Link
              id="roster-previous-week"
              href={rosterViewHref(previousWeek, filterDepartment, collapsed, workspace.venue.id,
                selectedDay ? addDays(selectedDay, -7) : undefined)}
              aria-label="Previous week"
              className="rounded-lg p-2 text-muted hover:bg-soft-sea"
            >
              <ArrowLeft size={18} aria-hidden="true" />
            </Link>
            <div className="min-w-[110px] text-center text-sm font-semibold sm:min-w-[155px]">
              {weekLabel}
            </div>
            <Link
              id="roster-next-week"
              href={rosterViewHref(nextWeek, filterDepartment, collapsed, workspace.venue.id,
                selectedDay ? addDays(selectedDay, 7) : undefined)}
              aria-label="Next week"
              className="rounded-lg p-2 text-muted hover:bg-soft-sea"
            >
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
          {primaryAddHref && (
            <Link href={primaryAddHref} scroll={false}
              className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-lg bg-ocean px-4 py-2 text-sm font-semibold text-white">
              <Plus size={16} aria-hidden="true" />
              Add a shift
            </Link>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 sm:justify-between">
        {(venueResult.data ?? []).length > 1 && (
          <form action="/roster" className="flex min-w-0 flex-wrap items-center gap-2">
            <input type="hidden" name="business" value={workspace.business.id} />
            {search && <input type="hidden" name="q" value={search} />}
            <input type="hidden" name="week" value={week} />
            <label htmlFor="venue-filter" className="text-sm text-muted">Venue</label>
            <select id="venue-filter" name="venue" defaultValue={workspace.venue.id}
              className="max-w-full rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium outline-none focus:border-ocean">
              {venueResult.data?.map((venue) => <option key={venue.id} value={venue.id}>{venue.name}</option>)}
            </select>
            <button type="submit" className="min-h-11 rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium">
              Switch venue
            </button>
          </form>
        )}
        <form action="/roster" className="flex min-w-0 flex-wrap items-center gap-2">
          <input type="hidden" name="business" value={workspace.business.id} />
          {search && <input type="hidden" name="q" value={search} />}
          <input type="hidden" name="week" value={week} />
          <input type="hidden" name="venue" value={workspace.venue.id} />
          <CollapsedFields departments={collapsed} />
          <label htmlFor="department-filter" className="text-sm text-muted">
            Department
          </label>
          <select
            className="max-w-full rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium outline-none focus:border-ocean"
            defaultValue={selectedDepartment ?? (departments.length > 1 ? "all" : "")}
            id="department-filter"
            name="department"
          >
            {departments.length > 1 && <option value="all">All departments</option>}
            {departments.map((department) => (
              <option key={department.id} value={department.id}>
                {department.name}{department.active ? "" : " (inactive)"}
              </option>
            ))}
          </select>
          <button type="submit" className="min-h-11 rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium">
            Apply filter
          </button>
        </form>
        <div className="ml-auto flex items-center gap-2 text-sm text-muted">
          <UsersRound size={17} aria-hidden="true" />
          <span>
            {scheduleShifts.filter((shift) => shift.employee_id).length} assigned
            <span className="mx-2 text-muted/40">·</span>
            {scheduleShifts.filter((shift) => !shift.employee_id).length} open
          </span>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-end gap-2">
        <form action="/roster" aria-label="Choose schedule view"
          className="flex min-w-0 flex-1 flex-wrap items-end gap-2 rounded-lg border border-line bg-white p-2">
         <input type="hidden" name="business" value={workspace.business.id} />
         <input type="hidden" name="venue" value={workspace.venue.id} />
         <input type="hidden" name="week" value={week} />
         {filterDepartment && <input type="hidden" name="department" value={filterDepartment} />}
         {search && <input type="hidden" name="q" value={search} />}
         <CollapsedFields departments={collapsed} />
         <div className="min-w-0 flex-1 text-sm font-medium">
           <label htmlFor="roster-day-view">Schedule view</label>
           <select id="roster-day-view" name="day" defaultValue={selectedDay ?? "week"}
             className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-line bg-white px-3">
             <option value="week">Full week</option>
             {days.map((date) => <option key={date} value={date}>{formatDay(date)}</option>)}
           </select>
         </div>
         <button type="submit" className="min-h-11 rounded-lg border border-line bg-white px-4 py-2 text-sm font-semibold">
           Show schedule
         </button>
        </form>

        <RosterLensNavigation active={selectedDay ? "day" : "week"} week={week}
          venue={workspace.venue.id} business={workspace.business.id}
          department={filterDepartment} collapsed={collapsed} query={search ?? ""}
          day={selectedDay} planningDate={selectedDay ?? week} />
      </div>

      <details id="roster-tools" open={Boolean(params.q !== undefined || search || params.error || params.saved || params.deleted ||
        params.published || params.copied || params.ack_requirement ||
        params.offer || params.review)}
        className="mt-2 rounded-lg border border-line bg-white">
        <summary className="min-h-11 cursor-pointer px-3 py-2 text-sm font-semibold text-ocean focus-visible:outline-2 focus-visible:outline-ocean">
          More roster tools
        </summary>
        <div className="space-y-3 border-t border-line p-3">
          <p className="text-sm text-muted">
            This editing and publication roster uses Monday–Sunday operational weeks.{" "}
            <Link href={rosterPlanningLensHref(
              week, filterDepartment, collapsed, workspace.venue.id, workspace.business.id,
              selectedDay ?? week, search ?? "", selectedDay,
            )} className="font-semibold text-ocean underline">
              Open venue planning view
            </Link>
          </p>
          <div className="flex flex-wrap gap-x-5">
            <Link href={helpHref(workspace.membership.role === "employee" ? "employee" : "rosters", workspace.business.id, workspace.venue.id)}
              className="inline-flex min-h-11 items-center text-sm font-semibold text-ocean underline">
              Help with rosters
            </Link>
            <Link href={`/shift-swaps?${new URLSearchParams({ business: workspace.business.id, venue: workspace.venue.id })}`}
              className="inline-flex min-h-11 items-center text-sm font-semibold text-ocean underline">
              Review shift swaps
            </Link>
            <Link href={shiftConversationHref(workspace.business.id, workspace.venue.id)}
              className="inline-flex min-h-11 items-center text-sm font-semibold text-ocean underline">
              Conversation history
            </Link>
          </div>
      <form action="/roster" aria-label="Search team members" className="mt-4 flex flex-wrap items-end gap-3 rounded-lg border border-line bg-white p-4">
        <input type="hidden" name="business" value={workspace.business.id} />
        <input type="hidden" name="venue" value={workspace.venue.id} />
        <input type="hidden" name="week" value={week} />
        {filterDepartment && <input type="hidden" name="department" value={filterDepartment} />}
        <CollapsedFields departments={collapsed} />
        <div className="min-w-0 flex-1 text-sm font-medium">
          <label htmlFor="roster-search">Find team member</label>
          <input key={search === null ? "invalid:" : `valid:${search}`} id="roster-search" type="search"
            name="q" maxLength={100} defaultValue={search ?? ""}
            className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-line p-2" />
        </div>
        <button type="submit" className="min-h-11 rounded-lg bg-ocean px-4 py-2 text-sm font-semibold text-white">Search roster</button>
        <Link href={buildRosterViewHref(week, filterDepartment, collapsed, workspace.venue.id, "", workspace.business.id)}
          className="inline-flex min-h-11 items-center text-sm font-semibold text-ocean underline">Clear roster search</Link>
        <p className="w-full text-xs text-muted">Display filter only. Totals, open shifts, conflict checks, copies and publication still cover the full selected scope.</p>
      </form>
        </div>
      </details>
      {search === null ? <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-900">
        Enter one team-member search of up to 100 characters.
      </p> : search && matchingGroups.length === 0 && <p role="status" className="mt-3 text-sm text-muted">No team members match this search.</p>}
      <RosterKeyboardControls />

      {(errorMessage || params.saved || params.deleted || params.published || params.ack_requirement || copiedCount !== undefined ||
        (params.offer && offerMessages[params.offer]) || (params.review && reviewMessages[params.review])) && (
        <p
          role={errorMessage ? "alert" : "status"}
          className={`mt-4 rounded-xl px-4 py-3 text-sm ${
            errorMessage
              ? "bg-red-50 text-red-800"
              : "bg-soft-sea text-ocean"
          }`}
        >
          {errorMessage ??
            (copiedCount !== undefined
              ? copiedCount === 0 ? "No shifts were found in the selected source week."
                : `${copiedCount} ${copiedCount === 1 ? "shift was" : "shifts were"} copied into this week's draft roster.`
              : params.offer && offerMessages[params.offer]
              ? offerMessages[params.offer]
              : params.review && reviewMessages[params.review]
              ? reviewMessages[params.review]
              : params.ack_requirement
              ? "Acknowledgement requirement updated."
              : params.saved
              ? params.saved === "edited" ? "Draft shift updated." : "Shift saved to the draft roster."
              : params.deleted
                ? "Draft shift removed."
                : params.published === "none"
                  ? "There are no draft shifts to publish."
                : `${selectedDepartment ? departments.find((item) => item.id === selectedDepartment)?.name : "Roster"} roster published.`)}
        </p>
      )}

      {params.edit && !editingShift && (
        <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">
          This draft shift is unavailable or you cannot edit it.
        </p>
      )}

      {!acknowledgementStatuses && (
        <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">
          We couldn&apos;t load acknowledgement status. Reload the roster before following up with employees.
        </p>
      )}

      {canManage && selectedDepartment && !canManageSelectedDepartment && (
        <p role="note" className="mt-5 rounded-xl border border-line bg-white p-4 text-sm text-muted">
          You can view your published shifts in this department, but you cannot change its roster.
        </p>
      )}

      {canManageSelectedDepartment && selectedDepartment && !selectedDepartmentActive && (
        <p role="note" className="mt-5 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
          This department is inactive. Existing shifts are kept, but new shifts can&apos;t be added.
        </p>
      )}

      {canManageSelectedDepartment && selectedDepartment && selectedDepartmentActive && (
        <section className="order-1 mt-5 rounded-2xl border border-line bg-white p-5 sm:p-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-soft-sea text-ocean">
                <Plus size={19} aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-semibold">{editingShift ? "Edit draft shift" : "Add a shift"}</h2>
                <p className="mt-0.5 text-xs text-muted">
                  {workspace.venue.name} · {departments.find((department) => department.id === selectedDepartment)?.name}.
                  {" "}Times use {workspace.venue.timezone.replaceAll("_", " ")} local time.
                </p>
              </div>
            </div>
            <form action={rosterMode === "approval" ? submitRosterReviewAction : publishRosterAction}>
              <input name="business_id" type="hidden" value={workspace.business.id} />
              <input name="week" type="hidden" value={week} />
              <input name="venue_id" type="hidden" value={workspace.venue.id} />
              <CollapsedFields departments={collapsed} />
              <input
                name="department_id"
                type="hidden"
                value={selectedDepartment}
              />
              {rosterMode === "approval" && <input name="request_id" type="hidden" value={randomUUID()} />}
              <button
                className="inline-flex items-center gap-2 rounded-xl border border-sea-glass/50 px-4 py-2.5 text-sm font-semibold text-ocean transition hover:bg-soft-sea disabled:cursor-not-allowed disabled:opacity-50"
                type="submit"
                disabled={rosterMode === "approval" && (reviewLoadError || reviews?.some((review) => review.decision === null))}
              >
                <Send size={16} aria-hidden="true" />
                {rosterMode === "approval" ? "Submit for review" : "Publish this department"}
              </button>
            </form>
          </div>
          <details className="mt-4 rounded-xl border border-line bg-cloud p-4">
            <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-ocean focus-visible:outline-2 focus-visible:outline-ocean">
              {editingShift ? "Edit draft shift" : createStart ? "Shift details" : "Add shift manually"}
            </summary>
            {!createStart && !editingShift && (
              <ShiftEditor
                key={`${workspace.venue.id}:${selectedDepartment}:${week}:new:${params.created ?? ""}`}
                {...shiftEditorProps}
              />
            )}
          </details>
        </section>
      )}

      {canManageSelectedDepartment && selectedDepartment && (
        <div className="order-1">
        <RosterReviewPanel
          context={{ businessId: workspace.business.id, venueId: workspace.venue.id,
            departmentId: selectedDepartment, week, collapsed }}
          mode={rosterMode} reviews={reviewLoadError ? null : reviews}
          userId={workspace.user.id}
          canDecide={["owner", "admin", "general_manager"].includes(workspace.membership.role)}
          timezone={workspace.venue.timezone}
        />
        </div>
      )}

      {canManage && !selectedDepartment && departments.length > 1 && (
        <p className="mt-5 rounded-lg border border-line bg-white px-4 py-3 text-sm text-muted">
          Choose a department to add shifts or publish its roster.
        </p>
      )}

      {!canManage && (
        <p className="mt-5 rounded-xl border border-line bg-white p-4 text-sm text-muted">
          This roster is view-only. Contact your manager if you need a change.
        </p>
      )}

      {canManageSelectedDepartment && publicationHistory && (
        <section aria-labelledby="publication-history-heading"
          className="order-1 mt-5 rounded-2xl border border-line bg-white p-5 sm:p-6">
          <h2 id="publication-history-heading" className="font-semibold">Publication history</h2>
          {publicationHistory.error ? (
            <p role="alert" className="mt-2 text-sm text-red-800">
              We couldn&apos;t load publication history. Reload the roster to try again.
            </p>
          ) : publicationHistory.data?.length === 0 ? (
            <p className="mt-2 text-sm text-muted">No recorded publications for this department and week.</p>
          ) : (
            <ol className="mt-3 space-y-2">
              {publicationHistory.data?.map((publication) => {
                const inaccessible = reachabilityByPublication.get(publication.id);
                return (
                  <li key={publication.id} className="rounded-lg border border-line px-3 py-2 text-sm">
                    <p>
                      <span className="font-semibold">Version {publication.version}</span>
                      {" · "}
                      {new Intl.DateTimeFormat("en-AU", {
                        timeZone: publication.venue_timezone, day: "numeric", month: "short", year: "numeric",
                        hour: "numeric", minute: "2-digit",
                      }).format(new Date(publication.published_at))}
                      {" · "}
                      {publication.new_shift_count} newly published, {publication.shift_count} total shifts
                    </p>
                    {!publication.notifications_recorded ? (
                      <p className="mt-1 text-xs text-muted">
                        In-app updates were not recorded for this earlier publication.
                      </p>
                    ) : !reachabilityError && inaccessible !== undefined && inaccessible > 0 ? (
                      <p className="mt-1 text-xs font-medium text-amber-900">
                        {inaccessible} affected employee {inaccessible === 1 ? "profile cannot" : "profiles cannot"}
                        {" "}currently see this update. They will see it after accepting a staff invitation or
                        {" "}having their account linked; check their venue and department access.{" "}
                        <Link className="underline"
                          href={`/people?venue=${workspace.venue.id}&department=${selectedDepartment}&business=${workspace.business.id}`}>
                          Invite staff from People
                        </Link>
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          )}
          {reachabilityError && (
            <p role="alert" className="mt-3 text-sm text-red-800">
              We couldn&apos;t verify who can access these updates. Reload the roster to try again.
            </p>
          )}
          <p className="mt-3 text-xs text-muted">
            Versions are recorded when drafts are published. Rosters published before history was introduced
            may not appear.
          </p>
        </section>
      )}

      <RosterQuickChangeProvider key={`${workspace.business.id}:${workspace.venue.id}:${week}`}
        businessId={workspace.business.id} venueId={workspace.venue.id} week={week}
        timezone={workspace.venue.timezone} days={days} workers={quickWorkers}>
      <section className="mt-6 overflow-hidden rounded-lg border border-line bg-white shadow-[0_4px_18px_rgba(18,63,74,0.04)] max-sm:-order-1 max-sm:mt-4">
        <div className="flex items-center justify-between border-b border-line bg-white px-5 py-4 max-sm:py-2">
          <div>
            <h2 className="text-base font-semibold">Weekly schedule</h2>
            <p className="mt-1 text-xs text-muted max-sm:hidden">
              People × days × time · {workspace.venue.timezone.replaceAll("_", " ")} venue time
            </p>
            <details className="mt-2 text-xs text-muted">
              <summary className="min-h-11 cursor-pointer py-2 font-semibold text-ocean">Scheduling rules and move help</summary>
              <p className="pb-2">
              {!currentVenue.block_manual_unavailability && !currentVenue.block_publish_unavailability
                ? "Availability warnings do not block manual assignment or publication."
                : `Manual assignment ${currentVenue.block_manual_unavailability ? "blocks" : "warns about"} unavailable workers; publication ${currentVenue.block_publish_unavailability ? "blocks" : "warns about"} unavailable workers.`}
              {" "}Automatic selection checks submitted availability, date blocks and approved leave.
              New overlaps for the same profile at this venue are rejected. Linked profiles at other venues
              are checked for automatic assignment and displayed as overlap warnings.
              {" "}Publication {currentVenue.block_publish_overlap ? "blocks" : "warns about"} overlapping shifts and
              {" "}{currentVenue.block_publish_long_shift ? "blocks" : "warns about"} shifts longer than 24 hours.
              {currentVenue.block_publish_unavailability && " Assigned shifts longer than 24 hours cannot be verified for availability."}
              {" "}Managers can require acknowledgement for an assigned draft before publishing.
              </p>
              {canManage && <p className="pb-2">Drag a shift&apos;s Move or duplicate control onto a team member and day, or activate it to choose a destination. Preview and confirm before applying.</p>}
            </details>
          </div>
          <CalendarDays size={18} className="text-muted" aria-hidden="true" />
        </div>
        <div role="region" aria-label="Roster agenda" className="divide-y divide-line sm:hidden">
          {scheduleDays.map((date) => {
            const dayTimeline = rosterDayTimeline(date, workspace.venue.timezone);
            const dayShifts = dayTimeline
              ? agendaShifts.filter((shift) =>
                  Date.parse(shift.starts_at) < dayTimeline.endsAt &&
                  Date.parse(shift.ends_at) > dayTimeline.startsAt,
                )
              : agendaShifts.filter((shift) =>
                  getVenueDate(shift.starts_at, workspace.venue.timezone) === date,
                );
            return (
              <section key={date} aria-labelledby={`roster-agenda-${date}`} className="min-w-0 px-4 py-3">
                <h3 id={`roster-agenda-${date}`} className="text-sm font-semibold text-ink">
                  {formatDay(date)}
                </h3>
                {dayShifts.length ? (
                  <ul className="mt-2 space-y-2">
                    {dayShifts.map((shift) => {
                      const employeeName = shift.employee_id
                        ? employeeNames.get(shift.employee_id) ?? "Former team member"
                        : "Open shift";
                      const shiftDate = getVenueDate(shift.starts_at, workspace.venue.timezone);
                      return (
                        <li key={`${date}:${shift.id}`} id={`roster-agenda-shift-${shift.id}-${date}`} tabIndex={-1}
                          className="min-w-0 rounded-lg border border-line bg-white p-3 focus:outline-2 focus:outline-ocean">
                          <p className="break-words text-sm font-semibold">
                            {shift.role_title} · {employeeName}
                          </p>
                          <p className="mt-1 break-words text-xs text-muted">
                            {shiftDate < date && "Continues from previous day · "}
                            {departments.find((department) => department.id === shift.department_id)?.name}
                            {" · "}{formatTime(shift.starts_at, workspace.venue.timezone)}–{formatTime(shift.ends_at, workspace.venue.timezone)}
                            {" · "}{shift.is_published ? "Published" : "Draft"}
                          </p>
                          <ConflictNotice
                            label={`Scheduling conflict for ${employeeName}, ${shift.role_title}, ${date}`}
                            conflicts={conflictsByShift.get(shift.id) ?? []}
                            open={!shift.employee_id}
                          />
                          {shift.requires_acknowledgement && (
                            <p className="mt-1 text-xs font-semibold text-ocean">
                              {!shift.is_published ? "Acknowledgement required"
                                : !acknowledgementStatuses ? "Acknowledgement status unavailable"
                                  : acknowledgementStatuses.get(shift.id) === null
                                    ? "Awaiting acknowledgement" : "Acknowledged"}
                            </p>
                          )}
                          {canManageDepartment(shift.department_id) &&
                            departments.find((department) => department.id === shift.department_id)?.active && (
                            <QuickShiftActionMenu source={{
                              id: shift.id, departmentId: shift.department_id, employeeId: shift.employee_id,
                              date: shiftDate, updatedAt: shift.updated_at, isPublished: shift.is_published,
                              label: `${employeeName}, ${shift.role_title}, ${shiftDate} ${formatTime(shift.starts_at, workspace.venue.timezone)}`,
                            }} resizeHref={shift.is_published ? undefined
                              : `${shiftEditHref(shift.id, shift.department_id)}&agenda_date=${date}`} />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="mt-1 text-sm text-muted">No shifts scheduled.</p>
                )}
              </section>
            );
          })}
        </div>
        <div className="overflow-x-auto">
          <table className={`w-full ${selectedDay ? "min-w-[360px]" : "min-w-[980px]"} border-collapse text-left`}>
            <thead>
              <tr className="bg-[#eff7f6]">
                <th className={`sticky left-0 z-10 ${selectedDay ? "min-w-32" : "min-w-48"} border-b border-r border-line bg-[#eff7f6] px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ocean/75`}>
                  Team member
                </th>
                {scheduleDays.map((date) => {
                  const dayShifts = visibleShifts.filter(
                    (shift) => getVenueDate(shift.starts_at, workspace.venue.timezone) === date,
                  );
                  return (
                    <th key={date} className={`${selectedDay ? "min-w-56" : "min-w-28"} border-b border-line px-3 py-3 align-top`}>
                      <span className="block text-xs font-semibold text-ink">{formatDay(date)}</span>
                      <span className="mt-1 block text-[11px] font-normal text-muted">
                        {dayShifts.length} {dayShifts.length === 1 ? "shift" : "shifts"}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            {matchingGroups.map(({ department, employees: groupEmployees }) => (
              <tbody key={department.id} aria-label={`Department ${department.name}`}>
                <tr className="bg-cloud">
                  <th colSpan={scheduleDays.length + 1} scope="rowgroup" className="border-b border-line px-4 py-2 text-sm font-semibold text-ocean">
                    <form action="/roster">
                      <input type="hidden" name="business" value={workspace.business.id} />
                      {search && <input type="hidden" name="q" value={search} />}
                      <input type="hidden" name="week" value={week} />
                      <input type="hidden" name="venue" value={workspace.venue.id} />
                      {filterDepartment && <input type="hidden" name="department" value={filterDepartment} />}
                      <CollapsedFields departments={toggleRosterDepartment(collapsed, department.id)} />
                      <button type="submit"
                        aria-label={`${collapsed.includes(department.id) ? "Expand" : "Collapse"} ${department.name}`}
                        aria-expanded={!collapsed.includes(department.id)}
                        aria-controls={groupEmployees.map((employee) => `roster-row-${department.id}-${employee.id}`).join(" ")}
                        className="inline-flex items-center gap-2 rounded py-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ocean">
                        <ChevronDown size={16} aria-hidden="true"
                          className={collapsed.includes(department.id) ? "-rotate-90" : ""} />
                        {department.name}{department.active ? "" : " (inactive)"}
                      </button>
                    </form>
                  </th>
                </tr>
                {groupEmployees.map((employee) => (
                <tr key={employee.id} id={`roster-row-${department.id}-${employee.id}`}
                  hidden={collapsed.includes(department.id)} className="border-b border-line/70 last:border-0">
                  <th className={`sticky left-0 z-10 ${selectedDay ? "min-w-32" : "min-w-48"} border-r border-line bg-white px-4 py-3 align-top`}>
                    <span className="block truncate text-sm font-semibold text-ink">
                      {employee.name}{!employee.active && !employee.profileUnavailable ? " (Archived)" : ""}
                    </span>
                    <span className="mt-1 block truncate text-xs font-normal text-muted">
                      {employee.role_title}
                    </span>
                  </th>
                  {scheduleDays.map((date) => {
                    const employeeShifts = visibleShifts.filter(
                      (shift) =>
                        shift.employee_id === employee.id &&
                        shift.department_id === department.id &&
                        getVenueDate(shift.starts_at, workspace.venue.timezone) === date,
                    );
                    const dayTimeline = rosterDayTimeline(date, workspace.venue.timezone);
                    const timelineShifts = dayTimeline ? visibleShifts.filter((shift) =>
                      shift.employee_id === employee.id && shift.department_id === department.id &&
                      Date.parse(shift.starts_at) < dayTimeline.endsAt &&
                      Date.parse(shift.ends_at) > dayTimeline.startsAt,
                    ) : employeeShifts;
                    const availability = availabilityForDate(
                      date,
                      availabilityIntervals(employee.id),
                      employeeExceptions.get(employee.id) ?? [],
                    );
                    const unavailable = availability.unavailable;
                    const canCreateForEmployee = canManageDepartment(department.id) && department.active &&
                      employee.active && !employee.profileUnavailable;
                    return (
                      <td key={date} className={`${selectedDay ? "min-w-56" : "min-w-40"} border-r border-line/60 px-2 py-2 align-top last:border-r-0`}>
                        <QuickShiftDropTarget departmentId={department.id} employeeId={employee.id} date={date}
                          enabled={canCreateForEmployee}>
                          <RosterTimelineCell date={date} timezone={workspace.venue.timezone}
                            shifts={timelineShifts.map((shift) => ({
                              id: shift.id, roleTitle: shift.role_title, startsAt: shift.starts_at,
                              endsAt: shift.ends_at, isPublished: shift.is_published,
                            }))}
                            createSlots={canCreateForEmployee ? createSlotsFor(date, department.id, employee.id) : []} />
                          {availability.pendingLeave && (
                            <span aria-label={`Pending leave ${employee.name} ${date} in ${department.name}`}
                              className="block rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-900">
                              Leave pending
                            </span>
                          )}
                          {availability.approvedLeave && (
                            <span aria-label={`Approved leave ${employee.name} ${date} in ${department.name}`}
                              className="block rounded-md border border-teal-200 bg-teal-50 px-2 py-1 text-[10px] font-semibold text-teal-900">
                              Approved leave
                            </span>
                          )}
                          {availability.blocked && (
                            <span aria-label={`Date blocked ${employee.name} ${date} in ${department.name}`}
                              className="block rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-semibold text-rose-900">
                              Date blocked
                            </span>
                          )}
                          {unavailable === null ? (
                            <span className="block rounded-md bg-slate-50 px-2 py-1 text-[10px] text-muted">
                              {employee.profileUnavailable ? "Availability unavailable" : "Availability not submitted"}
                            </span>
                          ) : unavailable.length > 0 && (
                            <div aria-label={`Unavailable ${employee.name} ${date} in ${department.name}`}
                              className="rounded-md border border-rose-100 bg-rose-50 px-2 py-1 text-[10px] text-rose-800">
                              {unavailable.map((period) => (
                                <span key={`${period.start}-${period.end}`} className="block">
                                  {period.start === 0 && period.end === 1440
                                    ? "Unavailable all day"
                                    : `Unavailable ${formatWallTime(period.start)}–${formatWallTime(period.end)}`}
                                </span>
                              ))}
                            </div>
                          )}
                          {employeeShifts.map((shift) => (
                            <article
                              key={shift.id}
                              id={`roster-shift-${shift.id}`}
                              tabIndex={-1}
                              className={`rounded-md border px-2 py-2 ${shift.is_published ? "border-teal-200 bg-[#eaf7f4]" : "border-sky-200 bg-[#eef6fb]"}`}
                            >
                              <p className="text-[11px] font-semibold leading-4 text-ink">
                                {formatTime(shift.starts_at, workspace.venue.timezone)} –{" "}
                                {formatTime(shift.ends_at, workspace.venue.timezone)}
                              </p>
                              <p className="mt-1 truncate text-[10px] text-muted">
                                {shift.role_title}
                              </p>
                              {!selectedDepartment && (
                                <p className="truncate text-[10px] font-medium text-ocean">
                                  {departments.find((department) => department.id === shift.department_id)?.name}
                                </p>
                              )}
                              <ConflictNotice
                                label={`Scheduling conflict for ${employee.name}, ${shift.role_title}, ${date} ${formatTime(shift.starts_at, workspace.venue.timezone)}`}
                                conflicts={conflictsByShift.get(shift.id) ?? []} />
                              {shift.requires_acknowledgement && (
                                <p className="mt-1 text-[10px] font-semibold text-ocean">
                                  {!shift.is_published ? "Acknowledgement required"
                                    : !acknowledgementStatuses ? "Acknowledgement status unavailable"
                                      : acknowledgementStatuses.get(shift.id) === null
                                        ? "Awaiting acknowledgement" : "Acknowledged"}
                                </p>
                              )}
                              {shift.is_published && canManageDepartment(shift.department_id) && (
                                <Link href={shiftConversationHref(workspace.business.id, workspace.venue.id, { shiftId: shift.id })}
                                  aria-label={`Discuss shift for ${employee.name}: ${shift.role_title} on ${formatDay(date)}`}
                                  className="inline-flex min-h-11 items-center text-[11px] font-semibold text-ocean underline">
                                  Discuss shift
                                </Link>
                              )}
                              {canManageDepartment(shift.department_id) &&
                                departments.find((item) => item.id === shift.department_id)?.active && (
                                <div>
                                  <QuickShiftHandle source={{
                                    id: shift.id, departmentId: shift.department_id, employeeId: shift.employee_id,
                                    date, updatedAt: shift.updated_at, isPublished: shift.is_published,
                                    label: `${employee.name}, ${shift.role_title}, ${date} ${formatTime(shift.starts_at, workspace.venue.timezone)}${shift.is_published ? " (published)" : ""}`,
                                  }} />
                                  <QuickShiftActionMenu source={{
                                    id: shift.id, departmentId: shift.department_id, employeeId: shift.employee_id,
                                    date, updatedAt: shift.updated_at, isPublished: shift.is_published,
                                    label: `${employee.name}, ${shift.role_title}, ${date} ${formatTime(shift.starts_at, workspace.venue.timezone)}${shift.is_published ? " (published)" : ""}`,
                                  }} resizeHref={shift.is_published ? undefined : shiftEditHref(shift.id, shift.department_id)} />
                                </div>
                              )}
                              {canManageDepartment(shift.department_id) && !shift.is_published &&
                                departments.find((item) => item.id === shift.department_id)?.active && (
                                <AcknowledgementRequirementControl shiftId={shift.id} departmentId={shift.department_id}
                                  required={shift.requires_acknowledgement}
                                  label={`${employee.name}, ${shift.role_title}, ${date} ${formatTime(shift.starts_at, workspace.venue.timezone)}`}
                                  week={week} venueId={workspace.venue.id} filterDepartment={filterDepartment}
                                  collapsed={collapsed} />
                              )}
                              <div className="mt-1 flex items-center justify-between gap-1">
                                <span className={`text-[9px] font-semibold ${shift.is_published ? "text-teal-800" : "text-sky-800"}`}>
                                  {shift.is_published ? "Published" : "Draft"}
                                </span>
                                {canManageDepartment(shift.department_id) && !shift.is_published &&
                                  departments.find((item) => item.id === shift.department_id)?.active && (
                                  <Link
                                    href={shiftEditHref(shift.id, shift.department_id)}
                                    scroll={false}
                                    aria-label={`Edit ${employee.name} shift`} title="Edit draft shift"
                                    className="rounded p-1 text-muted/70 hover:bg-white hover:text-ocean">
                                    <Pencil size={12} aria-hidden="true" />
                                  </Link>
                                )}
                                {canManageDepartment(shift.department_id) && !shift.is_published && (
                                  <ConfirmedRosterDelete action={deleteShiftAction} label={`Delete ${employee.name} shift`}
                                    details={`${employee.name}, ${shift.role_title}, ${formatDay(date)}, ${formatTime(shift.starts_at, workspace.venue.timezone)} – ${formatTime(shift.ends_at, workspace.venue.timezone)}`}>
                                    <input name="business_id" type="hidden" value={workspace.business.id} />
                                    <input name="shift_id" type="hidden" value={shift.id} />
                                    <input name="expected_updated_at" type="hidden" value={shift.updated_at} />
                                    <input name="week" type="hidden" value={week} />
                                    <input name="venue_id" type="hidden" value={workspace.venue.id} />
                                    {filterDepartment && <input name="filter_department" type="hidden" value={filterDepartment} />}
                                    <CollapsedFields departments={collapsed} />
                                  </ConfirmedRosterDelete>
                                )}
                              </div>
                            </article>
                          ))}
                          {employeeShifts.length === 0 && unavailable?.length === 0 && (
                            <span className="sr-only">No assigned shift</span>
                          )}
                        </QuickShiftDropTarget>
                      </td>
                    );
                  })}
                </tr>
                ))}
                <tr hidden={collapsed.includes(department.id)} className="border-b border-line/70 bg-amber-50/50">
                  <th scope="row" className="sticky left-0 z-10 border-r border-line bg-amber-50 px-4 py-3 align-top">
                    <span className="block text-sm font-semibold text-amber-900">Open shifts</span>
                    <span className="mt-1 block text-xs font-normal text-muted">Unassigned coverage</span>
                  </th>
                  {scheduleDays.map((date) => {
                    const openShifts = visibleShifts.filter((shift) =>
                      shift.department_id === department.id && !shift.employee_id &&
                      getVenueDate(shift.starts_at, workspace.venue.timezone) === date,
                    );
                    const dayTimeline = rosterDayTimeline(date, workspace.venue.timezone);
                    const timelineOpenShifts = dayTimeline ? visibleShifts.filter((shift) =>
                      shift.department_id === department.id && !shift.employee_id &&
                      Date.parse(shift.starts_at) < dayTimeline.endsAt &&
                      Date.parse(shift.ends_at) > dayTimeline.startsAt,
                    ) : openShifts;
                    const canCreate = canManageDepartment(department.id) && department.active;
                    return (
                      <td key={date} className={`${selectedDay ? "min-w-56" : "min-w-40"} border-r border-line/60 px-2 py-2 align-top last:border-r-0`}>
                        <RosterTimelineCell date={date} timezone={workspace.venue.timezone}
                          shifts={timelineOpenShifts.map((shift) => ({
                            id: shift.id, roleTitle: shift.role_title, startsAt: shift.starts_at,
                            endsAt: shift.ends_at, isPublished: shift.is_published,
                          }))}
                          createSlots={canCreate ? createSlotsFor(date, department.id) : []} />
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            ))}
            {rosterGroups.length === 0 && (
              <tbody>
                <tr>
                  <td colSpan={scheduleDays.length + 1} className="px-5 py-10 text-center text-sm text-muted">
                    Add active team members to build a weekly roster.
                  </td>
                </tr>
              </tbody>
            )}
          </table>
        </div>
      </section>

      <section className="mt-6 overflow-hidden rounded-lg border border-amber-200 bg-[#fffaf0] shadow-[0_4px_18px_rgba(18,63,74,0.035)]" id="open-shifts">
        <div className="flex items-center justify-between border-b border-amber-100 bg-[#fff7e8] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold">Open shifts</h2>
            <p className="mt-1 text-xs text-muted">
              Unassigned coverage for this week
            </p>
          </div>
          <span className="rounded-md bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
            {visibleShifts.filter((shift) => !shift.employee_id).length} to fill
          </span>
        </div>
        {visibleShifts.some((shift) => !shift.employee_id) ? (
          <div className="divide-y divide-line/70">
            {visibleShifts
              .filter((shift) => !shift.employee_id)
              .map((shift) => (
                <div key={shift.id} id={`roster-shift-${shift.id}`} tabIndex={-1}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                  <div>
                    <p className="text-sm font-semibold">{shift.role_title}</p>
                    <p className="mt-1 text-xs text-muted">
                      {departments.find((department) => department.id === shift.department_id)?.name ?? "Team"}
                      {" · "}{formatDay(getVenueDate(shift.starts_at, workspace.venue.timezone))}
                      {" · "}{formatTime(shift.starts_at, workspace.venue.timezone)} –{" "}
                      {formatTime(shift.ends_at, workspace.venue.timezone)}
                    </p>
                    <ConflictNotice open
                      label={`Scheduling conflict for open shift ${shift.role_title}, ${getVenueDate(shift.starts_at, workspace.venue.timezone)}`}
                      conflicts={conflictsByShift.get(shift.id) ?? []} />
                    {shift.requires_acknowledgement && (
                      <p className="mt-1 text-xs font-semibold text-amber-900">
                        Acknowledgement required. Assign a worker or remove the requirement before publishing.
                      </p>
                    )}
                    {offerableShiftIds.includes(shift.id) && (rosterOffers ? (
                      <ShiftOfferPanel shiftId={shift.id}
                        label={`open shift ${shift.role_title}, ${getVenueDate(shift.starts_at, workspace.venue.timezone)}`}
                        startsAt={shift.starts_at} timezone={workspace.venue.timezone}
                        offer={rosterOffers.offers.get(shift.id)} candidates={rosterOffers.candidates.get(shift.id)}
                        suggestions={suggestionsByShift.get(shift.id) ?? null}
                        employeeNames={employeeNames}
                        context={{ week, businessId: workspace.business.id, venueId: workspace.venue.id, filterDepartment, collapsed }} />
                    ) : (
                      <p role="alert" className="mt-1 text-xs font-semibold text-red-800">Shift offer status unavailable.</p>
                    ))}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-medium text-amber-800">Needs cover</span>
                    {canManageDepartment(shift.department_id) &&
                      departments.find((item) => item.id === shift.department_id)?.active && (
                      <>
                        <QuickShiftHandle source={{
                          id: shift.id, departmentId: shift.department_id, employeeId: null,
                          date: getVenueDate(shift.starts_at, workspace.venue.timezone),
                          updatedAt: shift.updated_at, isPublished: shift.is_published,
                          label: `open shift ${shift.role_title}, ${getVenueDate(shift.starts_at, workspace.venue.timezone)} ${formatTime(shift.starts_at, workspace.venue.timezone)}${shift.is_published ? " (published)" : ""}`,
                        }} />
                        <QuickShiftActionMenu source={{
                          id: shift.id, departmentId: shift.department_id, employeeId: null,
                          date: getVenueDate(shift.starts_at, workspace.venue.timezone),
                          updatedAt: shift.updated_at, isPublished: shift.is_published,
                          label: `open shift ${shift.role_title}, ${getVenueDate(shift.starts_at, workspace.venue.timezone)} ${formatTime(shift.starts_at, workspace.venue.timezone)}`,
                        }} resizeHref={shift.is_published ? undefined : shiftEditHref(shift.id, shift.department_id)} />
                      </>
                    )}
                    {shift.requires_acknowledgement && canManageDepartment(shift.department_id) && !shift.is_published &&
                      departments.find((item) => item.id === shift.department_id)?.active && (
                      <AcknowledgementRequirementControl shiftId={shift.id} departmentId={shift.department_id}
                        required label={`open shift ${shift.role_title}, ${getVenueDate(shift.starts_at, workspace.venue.timezone)}`}
                        week={week} venueId={workspace.venue.id} filterDepartment={filterDepartment}
                        collapsed={collapsed} />
                    )}
                    {canManageDepartment(shift.department_id) && !shift.is_published &&
                      departments.find((item) => item.id === shift.department_id)?.active && (
                      <Link
                        href={withRosterReturnContext(
                          `${rosterViewHref(week, shift.department_id, collapsed, workspace.venue.id,
                            selectedDay)}&edit=${shift.id}`,
                          returnDepartment ?? filterDepartment ?? shift.department_id, selectedDay, search,
                        )}
                        scroll={false}
                        className="rounded-lg border border-amber-200 px-3 py-2 text-xs font-semibold text-amber-900">
                        Edit open shift
                      </Link>
                    )}
                  </div>
                </div>
              ))}
          </div>
        ) : (
          <p className="px-5 py-5 text-sm text-muted">No unassigned shifts this week.</p>
        )}
      </section>
      </RosterQuickChangeProvider>
      </div>

      {canManageSelectedDepartment && selectedDepartment && selectedDepartmentActive && (
        <section aria-labelledby="copy-roster-heading" className="mt-5 rounded-2xl border border-line bg-white p-5 sm:p-6">
          <h2 id="copy-roster-heading" className="font-semibold">Copy a previous week</h2>
          <p className="mt-2 text-sm text-muted">
            Copy this department&apos;s scheduled shifts into {weekLabel} as editable private drafts.
            Existing shifts are not replaced. Availability, approved leave, qualifications and overlaps
            are rechecked and block the whole copy if any assigned shift conflicts, even when manual
            assignments normally warn. In-app updates are recorded only when you publish; unlinked
            employees see them once they accept a staff invitation or their accounts are linked.
          </p>
          <CopyRosterForm key={`${workspace.venue.id}:${selectedDepartment}:${week}`}
            week={week} previousWeek={previousWeek} venueId={workspace.venue.id}
            departmentId={selectedDepartment} collapsed={collapsed} requestId={randomUUID()} />
        </section>
      )}
      {editorDepartmentId && canManageDepartment(editorDepartmentId) &&
        departments.find((department) => department.id === editorDepartmentId)?.active &&
        (editingShift || createStart) && (
        <ShiftEditorDrawer
          key={`${workspace.venue.id}:${selectedDepartment}:${week}:${editingShift ? `edit:${editingShift.id}:${editingShift.updated_at}` : `new:${createStart}:${createEmployee?.id ?? ""}`}`}
          {...shiftEditorProps}
          title={editingShift ? "Edit draft shift" : "Add draft shift"}
        />
      )}
    </AppShell>
  );
}
