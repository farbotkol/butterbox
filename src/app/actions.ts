"use server";

import { createClient as createAuthClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { parseBreakClassification, parseClockOptionValue, parseClockReceipt } from "@/lib/attendance";
import {
  correctionInstant, correctionLocalWithMicroseconds, isCorrectionTimestamp,
} from "@/lib/attendance-corrections";
import { parseLocationCapture, parseLocationClockReceipt } from "@/lib/attendance-location";
import { isKioskCredential, singleFormString } from "@/lib/attendance-kiosk";
import { authCallbackUrl, invitationEmailUrl } from "@/lib/auth-urls";
import { validExceptionDates } from "@/lib/availability";
import { parseConflictPolicy } from "@/lib/conflict-policy";
import { getWeekStart } from "@/lib/dates";
import { demoDataProjectRef } from "@/lib/demo-data-environment";
import { workspaceDemoDataApproved } from "@/lib/demo-data";
import { departmentHref, parseDepartmentFilterContext } from "@/lib/department-directory";
import { parseEmployeePreferences } from "@/lib/employee-preferences";
import { normalizeEmployeeMobile } from "@/lib/employee-mobile";
import { employmentMetadataFailure, isEmploymentBasis, parseEmploymentMetadataInput } from "@/lib/employment-rule-metadata";
import { isPayrollUuid } from "@/lib/generic-payroll-exports";
import {
  DEFAULT_PAYROLL_FILTERS, parsePayrollDirectoryContext, payrollDirectoryHref,
  payrollEmployeeHref, payrollNewDestinationHref,
} from "@/lib/payroll-directory";
import {
  isPayrollProvider, payrollMappingFailure, payrollMappingRevision, payrollMappingText,
} from "@/lib/payroll-mapping";
import { parsePeopleFilterContext, parseProfileRevision, peopleHref } from "@/lib/people-directory";
import { parsePermissionsFilterContext, permissionsHref } from "@/lib/permissions-directory";
import { isInvitationId, parsePendingStaffInvitation } from "@/lib/invitations";
import {
  attendanceClaimTimezoneChangedMessage, parseOfflineClaimReceipt, parseOfflineMatchOption,
} from "@/lib/offline-attendance";
import { isRosterWeek, rosterCopyError, type RosterCopyState } from "@/lib/roster-copy";
import { parseRosterWeekInput, parseRosterWeekSettings } from "@/lib/roster-planning";
import { isRosterTimestamp } from "@/lib/roster-quick-changes";
import { matchesRosterSearch } from "@/lib/roster-view";
import { parseRosterPublicationMode, rosterReviewFailureCode } from "@/lib/roster-review";
import { validateShiftForm, type ShiftFormState } from "@/lib/shift-form";
import { localDateTimeAsUtc, offerFailureCode, responseFailureCode } from "@/lib/shift-offers";
import { isSwapUuid, swapFailureCode } from "@/lib/shift-swaps";
import { parseTimesheetDecisionInput } from "@/lib/timesheet-approvals";
import { parsePayrollPeriodInput, payrollFailureReason, payrollFinalisedMessage } from "@/lib/payroll-periods";
import { isPublicShowcase } from "@/lib/showcase";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { parseVenueGeofence } from "@/lib/venue-geofence";
import {
  parseVenueSettingsForm,
  runVenueSettingsOperations,
  validateVenueSettings,
  venueSettingsSaveOrder,
  type VenueSettingsSaveState,
  type VenueSettingsSection,
  type VenueSettingsValues,
} from "@/lib/venue-settings";
import {
  parseBulkLockReceipt, parseBulkLockSelections, parseTimesheetEmployeeFilter, timesheetWeek,
} from "@/lib/weekly-timesheet";
import { BUSINESS_PREFERENCE_COOKIE, parseBusinessId, withBusiness } from "@/lib/business-selection";
import { getWorkspace, listBusinessMemberships } from "@/lib/workspace";

function text(formData: FormData, key: string, maxLength: number) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function secret(formData: FormData, key: string, maxLength: number) {
  const value = formData.get(key);
  return typeof value === "string" ? value.slice(0, maxLength) : "";
}

function uuidList(formData: FormData, key: string, maxCount: number) {
  const values = formData.getAll(key);
  if (values.length > maxCount) return null;
  const result: string[] = [];
  for (const value of values) {
    if (typeof value !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
      return null;
    }
    result.push(value);
  }
  return result;
}

function formProfileRevision(formData: FormData) {
  const revisions = formData.getAll("profile_revision");
  return revisions.length === 1 ? parseProfileRevision(revisions[0]) : null;
}

function businessContext(formData: FormData) {
  const values = formData.getAll("business_id");
  return { businessId: values.length > 1 ? "invalid" : values[0] };
}

function contextVenue(formData: FormData) {
  const values = formData.getAll("venue_id");
  if (values.length === 0 || (values.length === 1 && values[0] === "")) return undefined;
  return values.length === 1 && typeof values[0] === "string" ? values[0] : "invalid";
}

function peopleDestination(formData: FormData, businessId: string, venueId: string, createdId?: string) {
  const origins = formData.getAll("people_origin");
  if (origins.length === 0) return `/people?venue=${encodeURIComponent(venueId)}`;
  const contexts = formData.getAll("people_filters");
  const filters = contexts.length === 1 ? parsePeopleFilterContext(contexts[0]) : null;
  const employeeIds = uuidList(formData, "employee_id", 1);
  const employeeId = createdId ?? (employeeIds?.length === 1 ? employeeIds[0] : undefined);
  if (origins.length !== 1 || !["profile", "new"].includes(String(origins[0])) || !filters ||
    (origins[0] === "profile" && (!employeeId || !isPayrollUuid(employeeId))) ||
    (createdId !== undefined && !isPayrollUuid(createdId))) {
    console.error("Invalid People return context.");
    redirect(withBusiness(`/people?venue=${encodeURIComponent(venueId)}&error=filter`, businessId));
  }
  const href = peopleHref(businessId, venueId, filters, origins[0] === "profile" || createdId ? employeeId : undefined);
  return origins[0] === "new" && !createdId ? href.replace("/people?", "/people/new?") : href;
}

function departmentDestination(formData: FormData, businessId: string, venueId: string, createdId?: string) {
  const origins = formData.getAll("department_origin");
  if (origins.length === 0) return withBusiness(`/settings/organisation?venue=${encodeURIComponent(venueId)}`, businessId);
  const contexts = formData.getAll("department_filters");
  const filters = contexts.length === 1 ? parseDepartmentFilterContext(contexts[0]) : null;
  const departmentIds = uuidList(formData, "department_id", 1);
  const roleIds = uuidList(formData, "job_role_id", 1);
  const departmentId = createdId ?? departmentIds?.[0];
  if (origins.length !== 1 || !["list", "department", "role"].includes(String(origins[0])) || !filters ||
    !departmentIds || !roleIds || (origins[0] !== "list" && !departmentId) ||
    (origins[0] === "list" && (departmentIds.length !== 0 || roleIds.length !== 0)) ||
    (origins[0] === "department" && roleIds.length !== 0) ||
    (origins[0] === "role" && roleIds.length !== 1) ||
    (createdId !== undefined && !isPayrollUuid(createdId))) {
    console.error("Invalid department return context.");
    redirect(withBusiness(`/settings/departments?venue=${encodeURIComponent(venueId)}&error=filter`, businessId));
  }
  return departmentHref(businessId, venueId, filters,
    origins[0] !== "list" || createdId ? departmentId : undefined,
    origins[0] === "role" ? roleIds[0] : undefined);
}

function formBoolean(formData: FormData, key: string) {
  const value = singleFormString(formData, key);
  return value === "true" ? true : value === "false" ? false : null;
}

function organisationName(formData: FormData, key: string) {
  const value = singleFormString(formData, key);
  if (value === null) return null;
  const name = value.trim();
  return name.length >= 1 && name.length <= 80 ? name : null;
}

async function departmentActionWorkspace(formData: FormData) {
  const workspace = await getWorkspace(contextVenue(formData), businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not verify the department action workspace.", { message: workspace.message });
    redirect("reason" in workspace && workspace.reason === "business_unavailable" ? "/?error=permission" : "/?error=workspace");
  }
  return workspace;
}

function departmentFailureDestination(
  formData: FormData, businessId: string, venueId: string, destination: string, code: string,
) {
  if (code !== "permission" || !formData.has("department_origin")) return destination;
  const filters = parseDepartmentFilterContext(singleFormString(formData, "department_filters"));
  return filters ? departmentHref(businessId, venueId, filters) : destination;
}

async function requireDepartmentActionScope(
  workspace: Awaited<ReturnType<typeof departmentActionWorkspace>>, formData: FormData,
  venueId: string, departmentId: string, destination: string,
) {
  const { data, error } = await workspace.supabase.from("departments").select("id")
    .eq("business_id", workspace.business.id).eq("venue_id", venueId).eq("id", departmentId).maybeSingle();
  if (error) {
    console.error("Could not verify the department action scope.", { code: error.code, message: error.message });
    redirect(`${destination}&error=save`);
  }
  if (!data) {
    console.error("The submitted department is outside the selected venue or permitted scope.");
    redirect(`${departmentFailureDestination(formData, workspace.business.id, venueId, destination, "permission")}&error=permission`);
  }
}

function revalidatePeople(formData: FormData) {
  revalidatePath("/people");
  const employeeIds = uuidList(formData, "employee_id", 1);
  if (employeeIds?.length === 1) revalidatePath(`/people/${employeeIds[0]}`);
}

function collapsedRosterQuery(formData: FormData) {
  const departments = uuidList(formData, "collapsed", 1000);
  if (!departments) {
    console.error("Invalid collapsed roster department state.");
    return "";
  }
  const params = new URLSearchParams();
  for (const department of departments) params.append("collapsed", department);
  const query = params.toString();
  return query ? `&${query}` : "";
}

export async function signInAction(formData: FormData) {
  if (!isSupabaseConfigured()) redirect("/login?error=setup");

  const email = text(formData, "email", 254).toLowerCase();
  const password = secret(formData, "password", 128);
  if (!email || !password) redirect("/login?error=credentials");

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) redirect("/login?error=credentials");
  redirect("/");
}

export async function signUpAction(formData: FormData) {
  if (isPublicShowcase()) {
    console.error("Public showcase sign-up is unavailable.");
    redirect("/login");
  }
  if (!isSupabaseConfigured()) redirect("/signup?error=setup");

  const email = text(formData, "email", 254).toLowerCase();
  const password = secret(formData, "password", 128);
  if (!email || password.length < 10) redirect("/signup?error=signup");

  const emailRedirectTo = authCallbackUrl(process.env.NEXT_PUBLIC_SITE_URL, "/setup");
  if (!emailRedirectTo) redirect("/signup?error=setup");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo },
  });
  if (error) redirect("/signup?error=signup");
  if (!data.session) redirect("/login?message=confirm");
  redirect("/setup");
}

export async function resetPasswordAction(formData: FormData) {
  if (isPublicShowcase()) {
    console.error("Public showcase password recovery is unavailable.");
    redirect("/login");
  }
  if (!isSupabaseConfigured()) redirect("/forgot-password?error=setup");

  const email = text(formData, "email", 254).toLowerCase();
  if (!email) redirect("/forgot-password?error=reset");

  const redirectTo = authCallbackUrl(
    process.env.NEXT_PUBLIC_SITE_URL,
    "/reset-password",
  );
  if (!redirectTo) redirect("/forgot-password?error=setup");

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo,
  });
  if (error) redirect("/forgot-password?error=reset");
  redirect("/forgot-password?message=sent");
}

export async function updatePasswordAction(formData: FormData) {
  if (isPublicShowcase()) {
    console.error("Public showcase password changes are unavailable.");
    redirect("/login");
  }
  if (!isSupabaseConfigured()) redirect("/login?error=setup");

  const password = secret(formData, "password", 128);
  if (password.length < 10) redirect("/reset-password?error=password");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/forgot-password?error=link");

  const { error } = await supabase.auth.updateUser({ password });
  if (error) redirect("/reset-password?error=update");

  const { error: signOutError } = await supabase.auth.signOut();
  if (signOutError) redirect("/reset-password?error=signout");
  redirect("/login?message=password-updated");
}

export async function signOutAction() {
  if (!isSupabaseConfigured()) redirect("/login?error=setup");
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut();
  (await cookies()).delete(BUSINESS_PREFERENCE_COOKIE);
  if (error) redirect("/login?error=signout");
  redirect("/login?message=signed-out");
}

export async function switchBusinessAction(formData: FormData) {
  const values = formData.getAll("business_id");
  const businessId = values.length === 1 ? parseBusinessId(values[0]) : null;
  if (!businessId) {
    console.error("Invalid business selection submitted.");
    redirect("/choose-business?error=business");
  }
  const result = await listBusinessMemberships();
  if (result.status === "anonymous") redirect("/login?message=session-ended");
  if (result.status !== "ready") redirect("/choose-business?error=load");
  // The preference is only a page default; every later request re-validates membership.
  if (!result.businesses.some((business) => business.id === businessId)) {
    console.error("Business selection is not an active membership.");
    redirect("/choose-business?error=business");
  }
  (await cookies()).set(BUSINESS_PREFERENCE_COOKIE, businessId, {
    httpOnly: true, sameSite: "lax", secure: (process.env.NEXT_PUBLIC_SITE_URL ?? "").startsWith("https://"),
    path: "/", maxAge: 60 * 60 * 24 * 30,
  });
  redirect(withBusiness("/", businessId));
}

async function sendInvitationEmail(email: string, invitationId: string): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const emailRedirectTo = invitationEmailUrl(process.env.NEXT_PUBLIC_SITE_URL, invitationId);
  if (!url || !anonKey || !emailRedirectTo) {
    console.error("Invitation email configuration is incomplete or invalid.");
    return false;
  }
  const auth = createAuthClient(url, anonKey, {
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await auth.auth.signInWithOtp({
    email, options: { emailRedirectTo, shouldCreateUser: true },
  });
  if (error) {
    console.error("Could not request an invitation email.", { code: error.code, status: error.status });
    return false;
  }
  return true;
}

export async function createStaffInvitationAction(formData: FormData) {
  if (isPublicShowcase()) {
    console.error("Public showcase email invitations are unavailable.");
    redirect("/people?error=invite-disabled");
  }
  const venueIds = uuidList(formData, "venue_id", 1);
  const departmentIds = uuidList(formData, "department_id", 1);
  const employeeIds = uuidList(formData, "employee_id", 1);
  if (venueIds?.length !== 1 || departmentIds?.length !== 1 || employeeIds?.length !== 1) {
    console.error("Invalid invitation scope.");
    redirect("/people?error=invite");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status !== "ready") redirect("/");
  const destination = peopleDestination(formData, workspace.business.id, workspace.venue.id);
  const rawEmail = formData.get("email");
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  if (!email || email.length > 254) redirect(`${destination}&error=invite-email`);

  const { data, error } = await workspace.supabase.rpc("create_staff_invitation", {
    p_business_id: workspace.business.id, p_venue_id: venueIds[0],
    p_department_id: departmentIds[0], p_employee_id: employeeIds[0], p_email: email,
  });
  if (error || typeof data !== "string" || !isInvitationId(data)) {
    console.error("Could not create an invitation.", { code: error?.code, message: error?.message });
    const reason = error?.message === "An active invitation already exists" ? "invite-duplicate"
      : error?.message === "Invalid invitation email" ? "invite-email" : "invite";
    redirect(`${destination}&error=${reason}`);
  }
  const sent = await sendInvitationEmail(email, data);
  revalidatePeople(formData);
  redirect(`${destination}&${sent ? "saved=invite-sent" : "error=invite-send"}`);
}

async function findManageableInvitation(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  const invitationIds = uuidList(formData, "invitation_id", 1);
  if (venueIds?.length !== 1 || invitationIds?.length !== 1) {
    console.error("Invalid invitation selection.");
    redirect("/people?error=invite");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status !== "ready") redirect("/");
  const destination = peopleDestination(formData, workspace.business.id, workspace.venue.id);
  const { data, error } = await workspace.supabase.rpc("list_pending_staff_invitations", {
    p_business_id: workspace.business.id, p_venue_id: venueIds[0],
  }).eq("id", invitationIds[0]).maybeSingle();
  const invitation = parsePendingStaffInvitation(data);
  if (error || !invitation) {
    console.error("Could not load the selected invitation.", { code: error?.code, message: error?.message });
    redirect(`${destination}&error=invite`);
  }
  const employeeIds = uuidList(formData, "employee_id", 1);
  if (formData.get("people_origin") === "profile" &&
    (employeeIds?.length !== 1 || employeeIds[0] !== invitation.employee_id)) {
    console.error("Invitation does not match the selected profile.");
    redirect(`${destination}&error=invite`);
  }
  return { workspace, invitation, destination };
}

export async function resendStaffInvitationAction(formData: FormData) {
  if (isPublicShowcase()) {
    console.error("Public showcase email invitations are unavailable.");
    redirect("/people?error=invite-disabled");
  }
  const { invitation, destination } = await findManageableInvitation(formData);
  if (invitation.status !== "pending") {
    redirect(`${destination}&error=invite-expired`);
  }
  const sent = await sendInvitationEmail(invitation.email, invitation.id);
  redirect(`${destination}&${sent ? "saved=invite-sent" : "error=invite-send"}`);
}

export async function revokeStaffInvitationAction(formData: FormData) {
  const { workspace, invitation, destination } = await findManageableInvitation(formData);
  const { error } = await workspace.supabase.rpc("revoke_staff_invitation", { p_invitation_id: invitation.id });
  if (error) {
    console.error("Could not revoke an invitation.", { code: error.code, message: error.message });
    redirect(`${destination}&error=invite`);
  }
  revalidatePeople(formData);
  redirect(`${destination}&saved=invite-revoked`);
}

export async function acceptStaffInvitationAction(formData: FormData) {
  const rawId = formData.get("invitation_id");
  const invitationId = typeof rawId === "string" ? rawId.trim() : "";
  if (!isInvitationId(invitationId)) {
    console.error("Invalid invitation identifier.");
    redirect("/");
  }
  const destination = `/invitations/${invitationId}`;
  if (!isSupabaseConfigured()) redirect(`${destination}?error=setup`);
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect(`${destination}?error=authentication`);
  const { data, error } = await supabase.rpc("accept_staff_invitation", { p_invitation_id: invitationId });
  if (error) {
    console.error("Could not accept an invitation.", { code: error.code, message: error.message });
    const reason = error.message === "Your existing membership cannot access this department" ? "scope"
      : "unavailable";
    redirect(`${destination}?error=${reason}`);
  }
  revalidatePath("/");
  const businessId = parseBusinessId(typeof data === "string" ? data : undefined);
  redirect(businessId ? `${destination}?accepted=1&business=${businessId}` : `${destination}?accepted=1`);
}

export async function assignMemberRoleAction(formData: FormData) {
  const workspace = await getWorkspace(undefined, businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status !== "ready") redirect("/?error=workspace");
  if (workspace.membership.role !== "owner") redirect(withBusiness("/?error=permission", workspace.business.id));

  const businessId = workspace.business.id;
  const userIds = uuidList(formData, "user_id", 1);
  const context = singleFormString(formData, "directory_filters");
  const filters = parsePermissionsFilterContext(context);
  const origin = singleFormString(formData, "permissions_origin");
  const contextVenues = uuidList(formData, "context_venue_id", 1);
  if (origin !== "detail" || !filters || userIds?.length !== 1 || !contextVenues) {
    console.error("Invalid permission return context.");
    redirect(withBusiness("/settings/permissions?error=filter", businessId));
  }
  const userId = userIds[0].toLowerCase();
  const destination = permissionsHref(businessId, filters, userId, contextVenues[0]?.toLowerCase());
  const role = singleFormString(formData, "role");
  const expectedRole = singleFormString(formData, "expected_role");
  const venue = singleFormString(formData, "venue_id");
  const department = singleFormString(formData, "department_id");
  const expectedVenue = singleFormString(formData, "expected_venue_id");
  const expectedDepartment = singleFormString(formData, "expected_department_id");
  const parseOptionalUuid = (value: string | null) =>
    value === "" ? null : value === null ? undefined : parseBusinessId(value) ?? undefined;
  const venueId = parseOptionalUuid(venue);
  const departmentId = parseOptionalUuid(department);
  const expectedVenueId = parseOptionalUuid(expectedVenue);
  const expectedDepartmentId = parseOptionalUuid(expectedDepartment);
  if (!role || !["owner", "general_manager", "foh_manager", "boh_manager", "employee"].includes(role) ||
    !expectedRole || !/^[a-z][a-z0-9_]{0,31}$/.test(expectedRole) ||
    venueId === undefined || departmentId === undefined || expectedVenueId === undefined || expectedDepartmentId === undefined) {
    console.error("Invalid permission role, scope or snapshot submitted.");
    redirect(`${destination}&error=scope`);
  }
  if (singleFormString(formData, "confirmed") !== "yes") {
    console.error("Permission change submitted without confirmation.");
    redirect(`${destination}&error=confirm`);
  }

  const { error } = await workspace.supabase.rpc("assign_business_member_role_checked", {
    p_business_id: workspace.business.id,
    p_user_id: userId,
    p_role: role,
    p_venue_id: venueId,
    p_department_id: departmentId,
    p_expected_role: expectedRole,
    p_expected_venue_id: expectedVenueId,
    p_expected_department_id: expectedDepartmentId,
    p_confirmed: true,
  });
  if (error) {
    console.error("Role assignment failed.", { code: error.code, message: error.message });
    if (error.message === "Permission denied") redirect(withBusiness("/?error=permission", businessId));
    const code = error.message === "A business must retain an owner" ? "last-owner"
      : error.message === "Permissions changed; refresh before saving" ? "stale"
        : error.message === "Membership not found" ? "missing"
          : error.message === "Confirm permission change" ? "confirm"
            : error.message.startsWith("Invalid ") || error.message.includes("scope") ? "scope" : "save";
    if (code === "missing") redirect(withBusiness(`/settings/permissions?error=${code}`, businessId));
    redirect(`${destination}&error=${code}`);
  }
  revalidatePath("/settings/permissions");
  revalidatePath(`/settings/permissions/${userId}`);
  revalidatePath("/");
  if (userId === workspace.user.id && role !== "owner") {
    redirect(withBusiness("/?saved=permissions-self-change", businessId));
  }
  redirect(`${destination}&saved=1`);
}

export async function saveEmployeeAction(formData: FormData) {
  const workspace = await getWorkspace(contextVenue(formData), businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status !== "ready") redirect("/");
  const venueId = text(formData, "venue_id", 36);
  const destination = peopleDestination(formData, workspace.business.id, venueId || workspace.venue.id);

  const active = singleFormString(formData, "active");
  const revisions = formData.getAll("employment_revision");
  const employmentRevision = revisions.length === 1 ? payrollMappingRevision(revisions[0]) : null;
  const employeeIds = uuidList(formData, "employee_id", 1);
  const departmentIds = uuidList(formData, "department_id", 1);
  const requestIds = uuidList(formData, "request_id", 1);
  const name = singleFormString(formData, "name");
  const email = singleFormString(formData, "email");
  const mobilePhone = singleFormString(formData, "mobile_phone");
  const normalizedMobilePhone = normalizeEmployeeMobile(mobilePhone);
  const roleTitle = singleFormString(formData, "role_title");
  const employmentType = singleFormString(formData, "employment_type");
  const profileRevisions = formData.getAll("profile_revision");
  const profileRevision = profileRevisions.length === 1 ? parseProfileRevision(profileRevisions[0]) : null;
  const confirmation = formData.getAll("confirmed");
  if (!normalizedMobilePhone.valid) redirect(`${destination}&error=mobile`);
  if ((active !== "true" && active !== "false") || employmentRevision === null || !employeeIds || !requestIds ||
    departmentIds?.length !== 1 || name === null || !name.trim() || name.trim().length > 100 ||
    email === null || email.trim().length > 254 || roleTitle === null || !roleTitle.trim() ||
    roleTitle.trim().length > 80 || !isEmploymentBasis(employmentType) ||
    (employeeIds.length === 1 && profileRevision === null) ||
    (employeeIds.length === 0 && profileRevisions.length !== 0) ||
    (employeeIds.length === 0 && (employmentRevision !== 0 || confirmation.length !== 0)) ||
    (employeeIds.length === 0 && requestIds.length !== 1) ||
    (employeeIds.length === 1 && requestIds.length !== 0) ||
    confirmation.length > 1 || (confirmation.length === 1 && confirmation[0] !== "yes")) {
    console.error("Invalid employee status, profile or employment revision submitted.");
    redirect(`${destination}&error=save`);
  }
  const profile = {
    p_business_id: workspace.business.id,
    p_department_id: departmentIds[0],
    p_name: name.trim(),
    p_email: email.trim(),
    p_mobile_phone: normalizedMobilePhone.value,
    p_role_title: roleTitle.trim(),
    p_employment_type: employmentType,
    p_active: active === "true",
  };
  const { data, error } = employeeIds.length === 0
    ? await workspace.supabase.rpc("create_employee_profile_idempotent", {
      ...profile, p_request_id: requestIds[0],
    })
    : await workspace.supabase.rpc("save_employee_profile_mobile_checked_v3", {
      ...profile, p_employee_id: employeeIds[0], p_expected_employment_revision: employmentRevision,
      p_expected_profile_revision: profileRevision, p_lifecycle_confirmed: confirmation[0] === "yes",
    });
  if (error || !isPayrollUuid(data)) {
    console.error("Employee profile save failed.", { code: error?.code, message: error?.message });
    const code = error?.message === "Employment metadata changed; refresh before saving" ? "employment-stale"
      : error?.message === "Employee profile changed; refresh before saving" ? "profile-stale"
      : error?.message === "Confirm the employee status change" ? "lifecycle-confirm"
      : error?.message === "Permission denied" ? "permission"
        : error?.message === "Invalid mobile number" ? "mobile" : "save";
    redirect(`${destination}&error=${code}`);
  }
  revalidatePath("/people");
  revalidatePath(`/people/${data}`);
  const result = peopleDestination(formData, workspace.business.id, venueId || workspace.venue.id, data);
  const saved = confirmation[0] === "yes" ? (active === "true" ? "reactivated" : "archived")
    : employeeIds.length === 0 ? "created" : "1";
  redirect(`${result}&saved=${saved}`);
}

export async function saveEmployeeEmploymentMetadataAction(formData: FormData) {
  const venues = uuidList(formData, "venue_id", 1);
  if (venues?.length !== 1) {
    console.error("Invalid employment metadata venue.");
    redirect("/people?error=employment-invalid");
  }
  const workspace = await getWorkspace(venues[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load employment metadata workspace.", { message: workspace.message });
    redirect("/people?error=permission");
  }
  const one = (key: string) => {
    const values = formData.getAll(key);
    return values.length === 1 ? values[0] : null;
  };
  const input = parseEmploymentMetadataInput({
    employeeId: one("employee_id"), effectiveOn: one("effective_on"), employmentBasis: one("employment_basis"),
    classification: one("classification"), awardReference: one("award_reference"),
    contractReference: one("contract_reference"), revision: one("revision"), requestId: one("request_id"),
  });
  if (!input) {
    console.error("Invalid employment metadata submitted.");
    redirect(withBusiness(`/people?venue=${encodeURIComponent(workspace.venue.id)}&error=employment-invalid`,
      workspace.business.id));
  }
  const profileDestination = formData.has("people_origin")
    ? peopleDestination(formData, workspace.business.id, workspace.venue.id) : null;
  const [profilePath, profileQuery] = profileDestination?.split("?", 2) ?? [];
  const destination = profilePath && profileQuery
    ? `${profilePath}/employment?${profileQuery}`
    : withBusiness(
      `/people/${encodeURIComponent(input.employeeId)}/employment?venue=${encodeURIComponent(workspace.venue.id)}`,
      workspace.business.id,
    );
  if (!["owner", "admin", "general_manager", "foh_manager", "boh_manager", "department_manager"]
    .includes(workspace.membership.role)) {
    console.error("Employment metadata management denied.");
    redirect(`${destination}&error=permission`);
  }
  const { data, error } = await workspace.supabase.rpc("save_employee_employment_metadata", {
    p_business_id: workspace.business.id, p_employee_id: input.employeeId,
    p_effective_on: input.effectiveOn, p_employment_basis: input.employmentBasis,
    p_classification: input.classification, p_award_reference: input.awardReference,
    p_contract_reference: input.contractReference, p_expected_revision: input.revision,
    p_request_id: input.requestId,
  });
  if (error || !isPayrollUuid(data)) {
    console.error("Employment metadata save failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid employment metadata receipt.",
    });
    redirect(`${destination}&error=${employmentMetadataFailure(error?.message)}`);
  }
  revalidatePath("/people");
  revalidatePath(`/people/${input.employeeId}`);
  revalidatePath(`/people/${input.employeeId}/employment`);
  redirect(`${destination}&saved=metadata`);
}

const organisationErrors: Record<string, string> = {
  "Permission denied": "permission",
  "Department name already exists": "duplicate",
  "Job role name already exists": "duplicate",
  "Department is inactive": "inactive",
  "Department changed; refresh before saving": "stale",
  "Job role changed; refresh before saving": "stale",
  "Role restrictions changed; refresh before saving": "stale",
  "Confirm department status change": "confirm",
  "Confirm job role status change": "confirm",
};

const venueSettingsSectionLabels: Record<VenueSettingsSection, string> = {
  planningWeek: "roster planning week",
  publicationMode: "roster publication setting",
  conflictPolicy: "roster conflict rules",
  venueLocation: "venue location",
  clockVerification: "clock location verification",
};

function venueSettingsFailure(section: VenueSettingsSection, error: string) {
  if (error === "Permission denied") {
    return { message: "Your permission to change venue settings is no longer available. Reload and review access.", errors: {} };
  }
  if (section === "planningWeek") {
    if (error === "Planning transition has started; wait for it to take effect") {
      return {
        message: "The planning transition has already started. Wait until its scheduled start before changing it.",
        errors: { weekday: "Wait until the scheduled start date before changing the planning week." },
      };
    }
    if (error === "Roster week setting changed; refresh before saving") {
      return {
        message: "The planning week setting changed. Reload and review it before saving again.",
        errors: { weekday: "This setting changed elsewhere. Reload before trying again." },
      };
    }
  }
  if (section === "venueLocation" &&
    error === "Configure a venue geofence before enabling location verification") {
    return {
      message: "Disable clock location verification before removing the venue location.",
      errors: { latitude: "Disable clock location verification before clearing the venue location." },
    };
  }
  if (section === "clockVerification" &&
    error === "Configure a venue geofence before enabling location verification") {
    return {
      message: "Configure a venue location before enabling clock location verification.",
      errors: { enabled: "Configure a venue location before enabling verification." },
    };
  }
  if (section === "conflictPolicy" && error === "Invalid conflict policy") {
    return {
      message: "Choose a valid option for each roster conflict rule and try again.",
      errors: { form: "Review each roster conflict rule and choose Warn only or Block." },
    };
  }
  return {
    message: `We couldn't save the ${venueSettingsSectionLabels[section]}. Review its value and try again.`,
    errors: { form: `The ${venueSettingsSectionLabels[section]} was not saved.` },
  };
}

export async function saveVenueSettingsAction(
  _previousState: VenueSettingsSaveState,
  formData: FormData,
): Promise<VenueSettingsSaveState> {
  const values = parseVenueSettingsForm(formData);
  if (!values) {
    return {
      status: "error",
      message: "The venue settings form was incomplete. Reload the page before trying again.",
      errors: { form: "Reload the page and review the current settings." },
    };
  }
  const errors = validateVenueSettings(values);
  if (Object.keys(errors).length) {
    return {
      status: "error",
      message: "Review the highlighted venue settings and try again.",
      errors,
    };
  }

  const venueIds = uuidList(formData, "venue_id", 1);
  if (!venueIds || venueIds.length !== 1) {
    return {
      status: "error",
      message: "The selected venue is invalid. Reload before saving.",
      errors: { form: "Reload the page and select a valid venue." },
    };
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the venue settings workspace.", { message: workspace.message });
    redirect("/settings/organisation?error=filter");
  }
  if (workspace.membership.role !== "owner") {
    return {
      status: "error",
      message: "Only the business owner can change these venue settings.",
      errors: { form: "Your role does not allow changes to venue settings." },
    };
  }

  const venueResult = await workspace.supabase.from("venues")
    .select("id, business_id, geofence_latitude, geofence_longitude, geofence_radius_meters, clock_geofence_enabled, block_manual_unavailability, block_publish_unavailability, block_publish_overlap, block_publish_long_shift, roster_publication_mode")
    .eq("id", workspace.venue.id).eq("business_id", workspace.business.id).maybeSingle();
  const rosterWeekResult = await workspace.supabase.rpc("get_venue_roster_week_settings", {
    p_business_id: workspace.business.id, p_venue_id: workspace.venue.id,
  });
  const rosterWeek = parseRosterWeekSettings(rosterWeekResult.data);
  if (venueResult.error || !venueResult.data || rosterWeekResult.error || !rosterWeek) {
    console.error("Could not verify the current venue settings before saving.", {
      venueCode: venueResult.error?.code,
      rosterWeekCode: rosterWeekResult.error?.code,
    });
    return {
      status: "error",
      message: "We couldn't verify the current settings. Nothing was saved; reload and try again.",
      errors: { form: "The current settings could not be verified. Reload before saving." },
    };
  }
  const venue = venueResult.data;
  const current: VenueSettingsValues = {
    weekday: String(rosterWeek.pending_weekday ?? rosterWeek.current_weekday),
    mode: venue.roster_publication_mode,
    manual_unavailability: String(venue.block_manual_unavailability),
    publish_unavailability: String(venue.block_publish_unavailability),
    publish_overlap: String(venue.block_publish_overlap),
    publish_long_shift: String(venue.block_publish_long_shift),
    latitude: venue.geofence_latitude === null ? "" : String(venue.geofence_latitude),
    longitude: venue.geofence_longitude === null ? "" : String(venue.geofence_longitude),
    radius_meters: venue.geofence_radius_meters === null ? "" : String(venue.geofence_radius_meters),
    enabled: String(venue.clock_geofence_enabled),
  };
  const order = venueSettingsSaveOrder(current, values);
  if (order.length === 0) return { status: "unchanged" };

  const result = await runVenueSettingsOperations(order, async (section) => {
    switch (section) {
      case "planningWeek": {
        const input = parseRosterWeekInput(formData);
        if (!input) return "Invalid roster planning week request";
        const response = await workspace.supabase.rpc("save_venue_roster_week", {
          p_business_id: workspace.business.id,
          p_venue_id: workspace.venue.id,
          p_weekday: input.weekday,
          p_expected_revision: input.revision,
          p_expected_pending_id: input.pendingId,
          p_request_id: input.requestId,
        });
        if (response.error) return response.error.message;
        if (response.data !== null && !parseBusinessId(response.data)) return "Invalid roster planning week receipt";
        return null;
      }
      case "publicationMode": {
        const response = await workspace.supabase.rpc("save_roster_publication_mode", {
          p_business_id: workspace.business.id,
          p_venue_id: workspace.venue.id,
          p_mode: values.mode,
        });
        return response.error?.message ?? null;
      }
      case "conflictPolicy": {
        const policy = parseConflictPolicy(formData);
        if (!policy) return "Invalid conflict policy";
        const response = await workspace.supabase.rpc("save_venue_conflict_policy", {
          p_business_id: workspace.business.id,
          p_venue_id: workspace.venue.id,
          p_block_manual_unavailability: policy.manual_unavailability,
          p_block_publish_unavailability: policy.publish_unavailability,
          p_block_publish_overlap: policy.publish_overlap,
          p_block_publish_long_shift: policy.publish_long_shift,
        });
        return response.error?.message ?? null;
      }
      case "venueLocation": {
        const geofence = parseVenueGeofence({
          latitude: values.latitude, longitude: values.longitude, radiusMeters: values.radius_meters,
        });
        if (!geofence.valid) return "Invalid venue geofence";
        const response = await workspace.supabase.rpc("save_venue_geofence", {
          p_business_id: workspace.business.id,
          p_venue_id: workspace.venue.id,
          p_latitude: geofence.latitude,
          p_longitude: geofence.longitude,
          p_radius_meters: geofence.radiusMeters,
        });
        return response.error?.message ?? null;
      }
      case "clockVerification": {
        const response = await workspace.supabase.rpc("set_venue_clock_geofence", {
          p_business_id: workspace.business.id,
          p_venue_id: workspace.venue.id,
          p_enabled: values.enabled === "true",
        });
        return response.error?.message ?? null;
      }
    }
  });

  for (const section of result.savedSections) {
    if (section === "planningWeek") {
      revalidatePath("/roster/planning");
    }
    if (section === "publicationMode" || section === "conflictPolicy") {
      revalidatePath("/roster");
    }
    if (section === "clockVerification") {
      revalidatePath("/attendance");
    }
  }
  if (result.savedSections.length) revalidatePath("/settings/organisation");

  if (result.failedSection) {
    const failure = venueSettingsFailure(result.failedSection, result.error ?? "save");
    const sectionNames = result.savedSections.map((section) => venueSettingsSectionLabels[section]);
    const detail = result.savedSections.length
      ? `Saved ${sectionNames.join(", ")}, but ${failure.message} Nothing after that setting was saved. Your remaining edits are still on this page; retry Save changes to reconcile them.`
      : `${failure.message} Nothing was saved. Correct the highlighted setting and retry.`;
    return {
      status: result.savedSections.length ? "partial" : "error",
      message: detail,
      errors: failure.errors,
      savedSections: result.savedSections,
    };
  }
  return {
    status: "saved",
    savedSections: result.savedSections,
  };
}

function activeFlag(formData: FormData) {
  const active = formData.get("active");
  return active === "true" ? true : active === "false" ? false : null;
}

export async function saveVenueGeofenceAction(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  if (!venueIds || venueIds.length !== 1) {
    console.error("Invalid venue submitted for geofence configuration.");
    redirect("/settings/organisation?error=geofence");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the geofence workspace.", { message: workspace.message });
    redirect("/settings/organisation?error=filter");
  }
  const destination = `/settings/organisation?venue=${encodeURIComponent(workspace.venue.id)}`;
  if (workspace.membership.role !== "owner") redirect(`${destination}&error=permission`);

  const latitude = formData.getAll("latitude");
  const longitude = formData.getAll("longitude");
  const radiusMeters = formData.getAll("radius_meters");
  if (latitude.length !== 1 || typeof latitude[0] !== "string" ||
    longitude.length !== 1 || typeof longitude[0] !== "string" ||
    radiusMeters.length !== 1 || typeof radiusMeters[0] !== "string") {
    console.error("Invalid venue geofence submitted.");
    redirect(`${destination}&error=geofence`);
  }
  const geofence = parseVenueGeofence({
    latitude: latitude[0], longitude: longitude[0], radiusMeters: radiusMeters[0],
  });
  if (!geofence.valid) {
    console.error("Invalid venue geofence submitted.");
    redirect(`${destination}&error=geofence`);
  }
  const { error } = await workspace.supabase.rpc("save_venue_geofence", {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_latitude: geofence.latitude,
    p_longitude: geofence.longitude,
    p_radius_meters: geofence.radiusMeters,
  });
  if (error) {
    console.error("Venue geofence save failed.", { code: error.code, message: error.message });
    const code = error.message === "Permission denied" ? "permission"
      : error.message === "Invalid venue geofence" ? "geofence"
        : error.message === "Configure a venue geofence before enabling location verification" ? "location-required" : "save";
    redirect(`${destination}&error=${code}`);
  }
  revalidatePath("/settings/organisation");
  redirect(`${destination}&saved=geofence`);
}

export async function setVenueClockGeofenceAction(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  const enabled = formData.getAll("enabled");
  if (!venueIds || venueIds.length !== 1 || enabled.length !== 1 ||
    (enabled[0] !== "true" && enabled[0] !== "false")) {
    console.error("Invalid clock location policy submitted.");
    redirect("/settings/organisation?error=location-policy");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the clock location workspace.", { message: workspace.message });
    redirect("/settings/organisation?error=filter");
  }
  const destination = `/settings/organisation?venue=${encodeURIComponent(workspace.venue.id)}`;
  if (workspace.membership.role !== "owner") redirect(`${destination}&error=permission`);
  const { error } = await workspace.supabase.rpc("set_venue_clock_geofence", {
    p_business_id: workspace.business.id, p_venue_id: workspace.venue.id,
    p_enabled: enabled[0] === "true",
  });
  if (error) {
    console.error("Clock location policy save failed.", { code: error.code, message: error.message });
    const code = error.message === "Permission denied" ? "permission"
      : error.message === "Configure a venue geofence before enabling location verification" ? "location-required"
        : error.message === "Invalid clock location policy" ? "location-policy" : "save";
    redirect(`${destination}&error=${code}`);
  }
  revalidatePath("/settings/organisation");
  revalidatePath("/attendance");
  redirect(`${destination}&saved=location-policy`);
}

export async function saveVenueConflictPolicyAction(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  if (!venueIds || venueIds.length !== 1) {
    console.error("Invalid venue submitted for conflict policy.");
    redirect("/settings/organisation?error=conflict-policy");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the conflict policy workspace.", { message: workspace.message });
    redirect("/settings/organisation?error=filter");
  }
  const destination = `/settings/organisation?venue=${encodeURIComponent(workspace.venue.id)}`;
  if (workspace.membership.role !== "owner") redirect(`${destination}&error=permission`);
  const policy = parseConflictPolicy(formData);
  if (!policy) {
    console.error("Invalid venue conflict policy submitted.");
    redirect(`${destination}&error=conflict-policy`);
  }
  const { error } = await workspace.supabase.rpc("save_venue_conflict_policy", {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_block_manual_unavailability: policy.manual_unavailability,
    p_block_publish_unavailability: policy.publish_unavailability,
    p_block_publish_overlap: policy.publish_overlap,
    p_block_publish_long_shift: policy.publish_long_shift,
  });
  if (error) {
    console.error("Venue conflict policy save failed.", { code: error.code, message: error.message });
    const code = error.message === "Permission denied" ? "permission"
      : error.message === "Invalid conflict policy" ? "conflict-policy" : "save";
    redirect(`${destination}&error=${code}`);
  }
  revalidatePath("/settings/organisation");
  revalidatePath("/roster");
  redirect(`${destination}&saved=conflict-policy`);
}

export async function saveRosterPublicationModeAction(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  const modes = formData.getAll("mode");
  const mode = modes.length === 1 ? parseRosterPublicationMode(modes[0]) : null;
  if (!venueIds || venueIds.length !== 1) {
    console.error("Invalid venue for the roster publication setting.");
    redirect("/settings/organisation?error=roster-mode");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the roster settings workspace.", { message: workspace.message });
    redirect("/settings/organisation?error=filter");
  }
  const destination = withBusiness(
    `/settings/organisation?venue=${encodeURIComponent(workspace.venue.id)}`, workspace.business.id,
  );
  if (workspace.membership.role !== "owner") redirect(`${destination}&error=permission`);
  if (!mode) {
    console.error("Invalid roster publication mode request.");
    redirect(`${destination}&error=roster-mode`);
  }
  const { error } = await workspace.supabase.rpc("save_roster_publication_mode", {
    p_business_id: workspace.business.id, p_venue_id: workspace.venue.id, p_mode: mode,
  });
  if (error) {
    console.error("Roster publication mode save failed.", { code: error.code, message: error.message });
    redirect(`${destination}&error=${error.message === "Permission denied" ? "permission" : "roster-mode"}`);
  }
  revalidatePath("/settings/organisation");
  revalidatePath("/roster");
  redirect(`${destination}&saved=roster-mode`);
}

export async function saveVenueRosterWeekAction(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  const input = parseRosterWeekInput(formData);
  if (!venueIds || venueIds.length !== 1) {
    console.error("Invalid venue for the roster planning week.");
    redirect("/settings/organisation?error=roster-week");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the roster planning settings workspace.", { message: workspace.message });
    redirect("/settings/organisation?error=filter");
  }
  const destination = withBusiness(
    `/settings/organisation?venue=${encodeURIComponent(workspace.venue.id)}`, workspace.business.id,
  );
  if (workspace.membership.role !== "owner") redirect(`${destination}&error=permission`);
  if (!input) {
    console.error("Invalid roster planning week request.");
    redirect(`${destination}&error=roster-week`);
  }
  const { data, error } = await workspace.supabase.rpc("save_venue_roster_week", {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_weekday: input.weekday,
    p_expected_revision: input.revision,
    p_expected_pending_id: input.pendingId,
    p_request_id: input.requestId,
  });
  if (error) {
    console.error("Roster planning week save failed.", { code: error.code, message: error.message });
    const code = error.message === "Permission denied" ? "permission"
      : error.message === "Roster week setting changed; refresh before saving" ? "roster-week-stale"
        : error.message === "Planning transition has started; wait for it to take effect" ? "roster-week-transition"
        : "roster-week";
    redirect(`${destination}&error=${code}`);
  }
  if (data !== null && !parseBusinessId(data)) {
    console.error("Roster planning week save returned an invalid receipt.");
    redirect(`${destination}&error=roster-week`);
  }
  revalidatePath("/settings/organisation");
  revalidatePath("/roster/planning");
  redirect(`${destination}&saved=${data === null ? "roster-week-unchanged" : "roster-week"}`);
}

export async function saveDepartmentAction(formData: FormData) {
  const workspace = await departmentActionWorkspace(formData);
  const venueId = text(formData, "venue_id", 36) || workspace.venue.id;
  const destination = departmentDestination(formData, workspace.business.id, venueId);
  const checked = formData.has("department_origin");
  const active = checked ? formBoolean(formData, "active") : activeFlag(formData);
  const departmentIds = uuidList(formData, "department_id", 1);
  const name = checked ? organisationName(formData, "name") : text(formData, "name", 80);
  if (active === null || !departmentIds || !name) {
    console.error("Invalid department details submitted.");
    redirect(`${destination}&error=save`);
  }
  const departmentId = departmentIds[0] ?? null;
  const expectedName = checked && departmentId ? singleFormString(formData, "expected_name") : null;
  const expectedActive = checked && departmentId ? formBoolean(formData, "expected_active") : null;
  const args = {
    p_business_id: workspace.business.id,
    p_venue_id: venueId,
    p_department_id: departmentId,
    p_name: name,
    p_active: active,
  };
  const { data, error } = checked
    ? await workspace.supabase.rpc("save_department_checked", {
      ...args, p_expected_name: expectedName, p_expected_active: expectedActive,
      p_confirm_lifecycle: singleFormString(formData, "confirm_lifecycle") === "true",
    })
    : await workspace.supabase.rpc("save_department", args);
  if (error) {
    console.error("Department save failed.", { code: error.code, message: error.message });
    const code = error.code === "23505" ? "duplicate" : organisationErrors[error.message] ?? "save";
    redirect(`${departmentFailureDestination(formData, workspace.business.id, venueId, destination, code)}&error=${code}`);
  }
  if (checked && !departmentId && !isPayrollUuid(data)) {
    console.error("Department creation returned an invalid identifier.");
    redirect(`${destination}&error=save`);
  }
  const success = checked && !departmentId
    ? departmentDestination(formData, workspace.business.id, venueId, data) : destination;
  revalidatePath("/settings/departments");
  redirect(`${success}&saved=department`);
}

export async function saveJobRoleAction(formData: FormData) {
  const workspace = await departmentActionWorkspace(formData);
  const venueId = text(formData, "venue_id", 36) || workspace.venue.id;
  const destination = departmentDestination(formData, workspace.business.id, venueId);
  const checked = formData.has("department_origin");
  const active = checked ? formBoolean(formData, "active") : activeFlag(formData);
  const departmentIds = uuidList(formData, "department_id", 1);
  const roleIds = uuidList(formData, "job_role_id", 1);
  const name = checked ? organisationName(formData, "name") : text(formData, "name", 80);
  if (active === null || !departmentIds || departmentIds.length !== 1 || !roleIds || !name) {
    console.error("Invalid job role details submitted.");
    redirect(`${destination}&error=save`);
  }
  if (checked) await requireDepartmentActionScope(workspace, formData, venueId, departmentIds[0], destination);
  const roleId = roleIds[0] ?? null;
  const args = {
    p_business_id: workspace.business.id,
    p_department_id: departmentIds[0],
    p_job_role_id: roleId,
    p_name: name,
    p_active: active,
  };
  const { error } = checked
    ? await workspace.supabase.rpc("save_job_role_checked", {
      ...args,
      p_expected_name: roleId ? singleFormString(formData, "expected_name") : null,
      p_expected_active: roleId ? formBoolean(formData, "expected_active") : null,
      p_confirm_lifecycle: singleFormString(formData, "confirm_lifecycle") === "true",
    })
    : await workspace.supabase.rpc("save_job_role", args);
  if (error) {
    console.error("Job role save failed.", { code: error.code, message: error.message });
    const code = error.code === "23505" ? "duplicate" : organisationErrors[error.message] ?? "save";
    redirect(`${departmentFailureDestination(formData, workspace.business.id, venueId, destination, code)}&error=${code}`);
  }
  revalidatePath("/settings/departments");
  redirect(`${destination}&saved=role`);
}

async function setJobRoleRestriction(formData: FormData, mode: "automatic" | "manual") {
  const workspace = await departmentActionWorkspace(formData);
  const venueId = text(formData, "venue_id", 36) || workspace.venue.id;
  const destination = departmentDestination(formData, workspace.business.id, venueId);
  const checked = formData.has("department_origin");
  const restricted = formBoolean(formData, "restricted");
  const roleIds = uuidList(formData, "job_role_id", 1);
  const departmentIds = uuidList(formData, "department_id", 1);
  if (restricted === null || !roleIds || roleIds.length !== 1 || !departmentIds ||
    (checked && departmentIds.length !== 1)) {
    console.error("Invalid role restriction submitted.");
    redirect(`${destination}&error=save`);
  }
  if (checked) await requireDepartmentActionScope(workspace, formData, venueId, departmentIds[0], destination);
  const { error } = checked
    ? await workspace.supabase.rpc("set_job_role_restriction_checked", {
     p_business_id: workspace.business.id,
     p_department_id: departmentIds[0],
     p_job_role_id: roleIds[0],
     p_mode: mode,
     p_restricted: restricted,
     p_expected_name: singleFormString(formData, "expected_name"),
     p_expected_active: formBoolean(formData, "expected_active"),
     p_expected_auto: formBoolean(formData, "expected_auto"),
     p_expected_manual: formBoolean(formData, "expected_manual"),
    })
    : await workspace.supabase.rpc(
     mode === "automatic" ? "set_job_role_auto_restriction" : "set_job_role_manual_restriction", {
      p_business_id: workspace.business.id,
      p_job_role_id: roleIds[0],
      p_restricted: restricted,
    });
  if (error) {
    console.error("Role restriction save failed.", { code: error.code, message: error.message });
    const code = organisationErrors[error.message] ?? "save";
    redirect(`${departmentFailureDestination(formData, workspace.business.id, venueId, destination, code)}&error=${code}`);
  }
  revalidatePath("/settings/departments");
  redirect(`${destination}&saved=${mode === "automatic" ? "restriction" : "manual-restriction"}`);
}

export async function setJobRoleAutoRestrictionAction(formData: FormData) {
  await setJobRoleRestriction(formData, "automatic");
}

export async function setJobRoleManualRestrictionAction(formData: FormData) {
  await setJobRoleRestriction(formData, "manual");
}

export async function setEmployeeDepartmentsAction(formData: FormData) {
  const workspace = await getWorkspace(contextVenue(formData), businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status !== "ready") redirect("/");
  const venueId = text(formData, "venue_id", 36) || workspace.venue.id;
  const destination = peopleDestination(formData, workspace.business.id, venueId);
  const departmentIds = uuidList(formData, "department_ids", 200);
  const expectedIds = uuidList(formData, "expected_department_ids", 200);
  const employeeIds = uuidList(formData, "employee_id", 1);
  if (!departmentIds || !expectedIds || !employeeIds || employeeIds.length !== 1) {
    console.error("Invalid employee department list submitted.");
    redirect(`${destination}&error=save`);
  }

  const { error } = await workspace.supabase.rpc("set_employee_departments_checked", {
    p_business_id: workspace.business.id,
    p_employee_id: employeeIds[0],
    p_department_ids: departmentIds,
    p_expected_department_ids: expectedIds,
  });
  if (error) {
    console.error("Department membership save failed.", { code: error.code, message: error.message });
    const code = error.message === "Permission denied" ? "permission"
      : error.message === "Employee departments changed; refresh before saving" ? "section-stale"
      : error.message === "Choose another primary role before removing its department" ? "primary-department"
      : error.message === "Department is inactive" ? "inactive" : "save";
    redirect(`${destination}&error=${code}`);
  }
  revalidatePeople(formData);
  redirect(`${destination}&saved=departments`);
}

export async function setEmployeeEligibleRolesAction(formData: FormData) {
  const workspace = await getWorkspace(contextVenue(formData), businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status !== "ready") redirect("/");
  const venueId = text(formData, "venue_id", 36) || workspace.venue.id;
  const destination = peopleDestination(formData, workspace.business.id, venueId);
  const roleIds = uuidList(formData, "job_role_ids", 200);
  const expectedIds = uuidList(formData, "expected_job_role_ids", 200);
  const employeeIds = uuidList(formData, "employee_id", 1);
  const departmentIds = uuidList(formData, "department_id", 1);
  if (!roleIds || !expectedIds || !employeeIds || employeeIds.length !== 1 ||
    !departmentIds || departmentIds.length !== 1) {
    console.error("Invalid employee role list submitted.");
    redirect(`${destination}&error=roles`);
  }
  const { error } = await workspace.supabase.rpc("set_employee_eligible_roles_checked", {
    p_business_id: workspace.business.id,
    p_employee_id: employeeIds[0],
    p_department_id: departmentIds[0],
    p_job_role_ids: roleIds,
    p_expected_job_role_ids: expectedIds,
  });
  if (error) {
    console.error("Eligible roles save failed.", { code: error.code, message: error.message });
    const code = error.message === "Permission denied" ? "permission"
      : error.message === "Employee roles changed; refresh before saving" ? "section-stale"
      : error.message === "Choose another primary role before removing it" ? "primary" : "roles";
    redirect(`${destination}&error=${code}`);
  }
  revalidatePeople(formData);
  redirect(`${destination}&saved=roles`);
}

export async function setEmployeePrimaryRoleAction(formData: FormData) {
  const workspace = await getWorkspace(contextVenue(formData), businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status !== "ready") redirect("/");
  const venueId = text(formData, "venue_id", 36) || workspace.venue.id;
  const destination = peopleDestination(formData, workspace.business.id, venueId);
  const employeeIds = uuidList(formData, "employee_id", 1);
  const roleIds = uuidList(formData, "job_role_id", 1);
  const revision = formProfileRevision(formData);
  if (!employeeIds || employeeIds.length !== 1 || !roleIds || roleIds.length !== 1 || revision === null) {
    console.error("Invalid primary-role change submitted.");
    redirect(`${destination}&error=roles`);
  }
  const { error } = await workspace.supabase.rpc("set_employee_primary_role_checked", {
    p_business_id: workspace.business.id,
    p_employee_id: employeeIds[0],
    p_job_role_id: roleIds[0],
    p_expected_profile_revision: revision,
  });
  if (error) {
    console.error("Primary role save failed.", { code: error.code, message: error.message });
    const code = error.message === "Permission denied" ? "permission"
      : error.message === "Employee profile changed; refresh before saving" ? "profile-stale" : "roles";
    redirect(`${destination}&error=${code}`);
  }
  revalidatePeople(formData);
  redirect(`${destination}&saved=primary`);
}

export async function setEmployeeAuthUserAction(formData: FormData) {
  const workspace = await getWorkspace(contextVenue(formData), businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status !== "ready") redirect("/");
  const venueId = text(formData, "venue_id", 36) || workspace.venue.id;
  const destination = peopleDestination(formData, workspace.business.id, venueId);
  const employeeIds = uuidList(formData, "employee_id", 1);
  const userValues = formData.getAll("user_id");
  const userId = userValues[0];
  const userIds = userValues.length === 1 && userId === ""
    ? [] : uuidList(formData, "user_id", 1);
  const revision = formProfileRevision(formData);
  if (!employeeIds || employeeIds.length !== 1 || !userIds ||
    (userId !== "" && userIds.length !== 1) || revision === null) {
    console.error("Invalid employee account link submitted.");
    redirect(`${destination}&error=account`);
  }

  const { error } = await workspace.supabase.rpc("set_employee_auth_user_checked", {
    p_business_id: workspace.business.id,
    p_employee_id: employeeIds[0],
    p_user_id: userIds[0] ?? null,
    p_expected_profile_revision: revision,
  });
  if (error) {
    console.error("Employee account link failed.", { code: error.code, message: error.message });
    const code = error.message === "Permission denied" ? "permission"
      : error.message === "Employee profile changed; refresh before saving" ? "profile-stale" : "account";
    redirect(`${destination}&error=${code}`);
  }
  revalidatePeople(formData);
  redirect(`${destination}&saved=account`);
}

async function sharedWorkerActionContext(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  if (!venueIds || venueIds.length !== 1) {
    console.error("Invalid shared-worker venue submitted.");
    redirect("/people?error=shared");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the shared-worker workspace.", { message: workspace.message });
    redirect("/people?error=filter");
  }
  const destination = peopleDestination(formData, workspace.business.id, workspace.venue.id);
  if (workspace.membership.role !== "owner") redirect(`${destination}&error=permission`);
  const employeeIds = uuidList(formData, "employee_id", 1);
  const expectedIds = uuidList(formData, "expected_linked_ids", 1000);
  const confirmation = formData.getAll("confirmed");
  if (!employeeIds || employeeIds.length !== 1 || !expectedIds ||
    confirmation.length !== 1 || confirmation[0] !== "yes") {
    console.error("Invalid or unconfirmed shared-worker change.");
    redirect(`${destination}&error=shared-confirm`);
  }
  return { workspace, destination, employeeId: employeeIds[0], expectedIds };
}

export async function linkSharedWorkerAction(formData: FormData) {
  const { workspace, destination, employeeId, expectedIds } = await sharedWorkerActionContext(formData);
  const otherIds = uuidList(formData, "other_employee_id", 1);
  if (!otherIds || otherIds.length !== 1) {
    console.error("Invalid shared-worker profile submitted.");
    redirect(`${destination}&error=shared`);
  }
  const { error } = await workspace.supabase.rpc("link_shared_worker_profiles_checked", {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_employee_id: employeeId,
    p_other_employee_id: otherIds[0],
    p_expected_linked_ids: expectedIds,
  });
  if (error) {
    console.error("Shared-worker link failed.", { code: error.code, message: error.message });
    const code = error.message === "Permission denied" ? "permission"
      : error.message === "Shared-worker links changed; refresh before saving" ? "section-stale"
      : error.message === "A profile from this venue is already linked" ? "shared-venue"
        : error.message === "Profiles belong to different shared workers" ? "shared-groups"
          : error.message === "Cannot link profiles while more than one has an open clock session" ? "shared-clock" : "shared";
    redirect(`${destination}&error=${code}`);
  }
  revalidatePath("/roster");
  revalidatePeople(formData);
  redirect(`${destination}&saved=shared-link`);
}

export async function unlinkSharedWorkerAction(formData: FormData) {
  const { workspace, destination, employeeId, expectedIds } = await sharedWorkerActionContext(formData);
  const { error } = await workspace.supabase.rpc("unlink_shared_worker_profile_checked", {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_employee_id: employeeId,
    p_expected_linked_ids: expectedIds,
  });
  if (error) {
    console.error("Shared-worker unlink failed.", { code: error.code, message: error.message });
    const code = error.message === "Permission denied" ? "permission"
      : error.message === "Shared-worker links changed; refresh before saving" ? "section-stale" : "shared";
    redirect(`${destination}&error=${code}`);
  }
  revalidatePath("/roster");
  revalidatePeople(formData);
  redirect(`${destination}&saved=shared-unlink`);
}

async function attendanceActionContext(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  const requestIds = uuidList(formData, "request_id", 1);
  if (!venueIds || venueIds.length !== 1 || !requestIds || requestIds.length !== 1) {
    console.error("Invalid attendance request.");
    redirect("/attendance?error=invalid");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the attendance workspace.", { message: workspace.message });
    redirect("/attendance?error=venue");
  }
  return {
    workspace,
    requestId: requestIds[0],
    destination: `/attendance?venue=${encodeURIComponent(workspace.venue.id)}`,
  };
}

async function attendanceSessionActionContext(formData: FormData) {
  const context = await attendanceActionContext(formData);
  const sessions = uuidList(formData, "session_id", 1);
  if (!sessions || sessions.length !== 1) {
    console.error("Invalid attendance session.");
    redirect(`${context.destination}&error=invalid`);
  }
  return { ...context, sessionId: sessions[0] };
}

function attendanceFailureReason(message: string | undefined) {
  if (message?.toLowerCase().includes("permission denied")) return "permission";
  switch (message) {
    case "Already clocked in": return "already-in";
    case "Already clocked out":
    case "Attendance session is not open": return "already-out";
    case "Employee or department is unavailable": return "unavailable";
    case "Request identifier already used": return "reused";
    case "Already on a break": return "already-break";
    case "Break already ended": return "break-ended";
    case "End the open break before clocking out": return "break-open";
    case "Invalid break request":
    case "Invalid clock request": return "invalid";
    case payrollFinalisedMessage: return "period-finalised";
    default: return "save";
  }
}

export async function clockInAction(formData: FormData) {
  const { workspace, requestId, destination } = await attendanceActionContext(formData);
  const values = formData.getAll("clock_option");
  const selection = values.length === 1 ? parseClockOptionValue(values[0]) : null;
  if (!selection) {
    console.error("Invalid attendance employee or department.");
    redirect(`${destination}&error=invalid`);
  }
  const location = parseLocationCapture(formData);
  if (location.status === "invalid") console.warn("Invalid clock location data will be flagged for review.");
  const { data, error } = await workspace.supabase.rpc("clock_in_attendance_with_location", {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_department_id: selection.departmentId,
    p_employee_id: selection.employeeId,
    p_request_id: requestId,
    p_location_status: location.status,
    p_latitude: location.latitude,
    p_longitude: location.longitude,
    p_accuracy_meters: location.accuracyMeters,
  });
  const receipt = parseLocationClockReceipt(data);
  if (error || !receipt) {
    console.error("Clock-in failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid clock receipt.",
    });
    redirect(`${destination}&error=${attendanceFailureReason(error?.message)}`);
  }
  revalidatePath("/attendance");
  const saved = receipt.locationStatus === "review" ? "location-review"
    : receipt.locationStatus === "historical_unverified" ? "location-historical" : "recorded";
  redirect(`${destination}&saved=${saved}`);
}

export async function clockOutAction(formData: FormData) {
  const { workspace, requestId, destination, sessionId } = await attendanceSessionActionContext(formData);
  const location = parseLocationCapture(formData);
  if (location.status === "invalid") console.warn("Invalid clock location data will be flagged for review.");
  const { data, error } = await workspace.supabase.rpc("clock_out_attendance_with_location", {
    p_business_id: workspace.business.id,
    p_session_id: sessionId,
    p_request_id: requestId,
    p_location_status: location.status,
    p_latitude: location.latitude,
    p_longitude: location.longitude,
    p_accuracy_meters: location.accuracyMeters,
  });
  const receipt = parseLocationClockReceipt(data);
  if (error || !receipt || receipt.sessionId.toLowerCase() !== sessionId.toLowerCase()) {
    console.error("Clock-out failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid clock receipt.",
    });
    redirect(`${destination}&error=${attendanceFailureReason(error?.message)}`);
  }
  revalidatePath("/attendance");
  const saved = receipt.locationStatus === "review" ? "location-review"
    : receipt.locationStatus === "historical_unverified" ? "location-historical" : "recorded";
  redirect(`${destination}&saved=${saved}`);
}

export async function clockWithKioskAction(formData: FormData) {
  const { workspace, requestId } = await attendanceActionContext(formData);
  const query = new URLSearchParams({ business: workspace.business.id, venue: workspace.venue.id });
  const destination = `/attendance/qr?${query}`;
  const qrCode = singleFormString(formData, "qr_code");
  const eventType = singleFormString(formData, "event_type");
  const option = eventType === "clock_in" ? parseClockOptionValue(singleFormString(formData, "clock_option")) : null;
  const sessions = eventType === "clock_out" ? uuidList(formData, "session_id", 1) : null;
  if (!isKioskCredential(qrCode) || (eventType !== "clock_in" && eventType !== "clock_out") ||
    (eventType === "clock_in" && !option) ||
    (eventType === "clock_out" && (!sessions || sessions.length !== 1))) {
    console.error("Invalid QR clock request.");
    redirect(`${destination}&error=invalid`);
  }
  const location = parseLocationCapture(formData);
  if (location.status === "invalid") console.warn("Invalid QR clock location data will be flagged for review.");
  const { data, error } = await workspace.supabase.rpc("clock_attendance_with_kiosk_code", {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_qr_code: qrCode,
    p_event_type: eventType,
    p_employee_id: option?.employeeId ?? null,
    p_department_id: option?.departmentId ?? null,
    p_session_id: sessions?.[0] ?? null,
    p_request_id: requestId,
    p_location_status: location.status,
    p_latitude: location.latitude,
    p_longitude: location.longitude,
    p_accuracy_meters: location.accuracyMeters,
  });
  const receipt = parseLocationClockReceipt(data);
  if (error || !receipt || (sessions && receipt.sessionId.toLowerCase() !== sessions[0].toLowerCase())) {
    console.error("QR clock failed.", { code: error?.code, message: error?.message });
    const reason = error?.message === "Kiosk code was already used" ? "qr-used"
      : error?.message === "Kiosk code is invalid or expired" ? "qr-expired"
        : attendanceFailureReason(error?.message);
    redirect(`${destination}&error=${reason}`);
  }
  revalidatePath("/attendance");
  const saved = receipt.locationStatus === "review" ? "qr-location-review"
    : receipt.locationStatus === "historical_unverified" ? "location-historical" : "qr-recorded";
  redirect(withBusiness(`/attendance?venue=${encodeURIComponent(workspace.venue.id)}&saved=${saved}`, workspace.business.id));
}

export async function reviewAttendanceLocationAction(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  const checkIds = uuidList(formData, "check_id", 1);
  if (!venueIds || venueIds.length !== 1 || !checkIds || checkIds.length !== 1) {
    console.error("Invalid attendance location review.");
    redirect("/attendance?error=review-invalid");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the attendance review workspace.", { message: workspace.message });
    redirect("/attendance?error=venue");
  }
  const destination = `/attendance?venue=${encodeURIComponent(workspace.venue.id)}`;
  const { data, error } = await workspace.supabase.rpc("review_attendance_location_exception", {
    p_business_id: workspace.business.id, p_check_id: checkIds[0],
  });
  if (error || typeof data !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data)) {
    console.error("Attendance location review failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid review receipt.",
    });
    redirect(`${destination}&error=review-save`);
  }
  revalidatePath("/attendance");
  redirect(`${destination}&saved=location-reviewed`);
}

export async function submitAttendanceCorrectionRequestAction(formData: FormData) {
  const venues = uuidList(formData, "venue_id", 1);
  const requests = uuidList(formData, "request_id", 1);
  const options = formData.getAll("clock_option");
  const eventTypes = formData.getAll("event_type");
  const local = formData.getAll("proposed_local");
  const microseconds = formData.getAll("additional_microseconds");
  const occurrences = formData.getAll("occurrence");
  const reasons = formData.getAll("reason");
  const option = options.length === 1 ? parseClockOptionValue(options[0]) : null;
  if (venues?.length !== 1 || requests?.length !== 1 || !option || eventTypes.length !== 1 ||
    (eventTypes[0] !== "clock_in" && eventTypes[0] !== "clock_out") || local.length !== 1 ||
    microseconds.length !== 1 || occurrences.length !== 1 || reasons.length !== 1 ||
    typeof reasons[0] !== "string" || !reasons[0].trim() || reasons[0].trim().length > 500) {
    console.error("Invalid employee attendance correction request.");
    redirect("/attendance?error=request-invalid");
  }
  const workspace = await getWorkspace(venues[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the correction request workspace.", { message: workspace.message });
    redirect("/attendance?error=venue");
  }
  const destination = `/attendance?venue=${encodeURIComponent(workspace.venue.id)}`;
  const target = correctionInstant(
    correctionLocalWithMicroseconds(local[0], microseconds[0]), workspace.venue.timezone, occurrences[0],
  );
  if (target.status !== "ok") redirect(`${destination}&error=request-${target.status}`);
  const { data, error } = await workspace.supabase.rpc("submit_attendance_correction_request", {
    p_business_id: workspace.business.id, p_venue_id: workspace.venue.id,
    p_department_id: option.departmentId, p_employee_id: option.employeeId,
    p_actor_id: workspace.user.id, p_request_id: requests[0], p_event_type: eventTypes[0],
    p_proposed_at: target.value, p_reason: reasons[0].trim(),
  });
  if (error || !parseOfflineClaimReceipt(data)) {
    console.error("Submitting an attendance correction request failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid request receipt.",
    });
    const failureReasons: Record<string, string> = {
      "Invalid attendance correction request": "request-time",
      "Request identifier already used": "reused",
      "Employee not found or permission denied": "permission",
      "Employee or department is unavailable": "unavailable",
      "Permission denied": "permission",
      [attendanceClaimTimezoneChangedMessage]: "claim-timezone",
    };
    redirect(`${destination}&error=${error?.message && Object.hasOwn(failureReasons, error.message)
      ? failureReasons[error.message] : "request-save"}`);
  }
  revalidatePath("/attendance");
  redirect(`${destination}&saved=request-submitted`);
}

export async function reviewOfflineAttendanceClaimAction(formData: FormData) {
  const venues = uuidList(formData, "venue_id", 1);
  const claims = uuidList(formData, "claim_id", 1);
  const requests = uuidList(formData, "request_id", 1);
  const decisions = formData.getAll("decision");
  const reasons = formData.getAll("reason");
  const options = formData.getAll("event_option");
  if (venues?.length !== 1 || claims?.length !== 1 || requests?.length !== 1 ||
    decisions.length !== 1 || typeof decisions[0] !== "string" ||
    !["matched", "corrected", "rejected", "reopened"].includes(decisions[0]) ||
    reasons.length !== 1 || typeof reasons[0] !== "string" ||
    !reasons[0].trim() || reasons[0].trim().length > 500) {
    console.error("Invalid offline attendance review.");
    redirect("/attendance?error=claim-invalid");
  }
  const workspace = await getWorkspace(venues[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the offline claim review workspace.", { message: workspace.message });
    redirect("/attendance?error=venue");
  }
  const destination = `/attendance?venue=${encodeURIComponent(workspace.venue.id)}`;
  const needsEvent = decisions[0] === "matched" || decisions[0] === "corrected";
  const option = needsEvent && options.length === 1 ? parseOfflineMatchOption(options[0]) : null;
  if ((needsEvent && !option) || (!needsEvent && options.length !== 0)) {
    console.error("Invalid offline attendance review event.");
    redirect(`${destination}&error=claim-invalid`);
  }
  const { data, error } = await workspace.supabase.rpc("review_attendance_offline_claim", {
    p_business_id: workspace.business.id, p_venue_id: workspace.venue.id, p_claim_id: claims[0],
    p_request_id: requests[0], p_decision: decisions[0], p_event_id: option?.eventId ?? null,
    p_expected_at: option?.expectedAt ?? null, p_reason: reasons[0].trim(),
  });
  if (error || typeof data !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data)) {
    console.error("Offline attendance review failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid review receipt.",
    });
    const failureReasons: Record<string, string> = {
      "Claim has already been reviewed": "claim-reviewed",
      "Claim is already awaiting review": "claim-pending",
      "Only an owner or general manager can reopen a claim": "claim-permission",
      "Matching attendance event not found": "claim-match",
      "Only finished sessions can be reconciled": "claim-match",
      "Attendance changed; refresh before reconciling": "claim-stale",
      "Attendance changed; refresh before correcting": "claim-stale",
      "Attendance edits are locked": "claim-locked",
      [payrollFinalisedMessage]: "period-finalised",
      "Corrected attendance overlaps another session": "claim-overlap",
      "Invalid attendance correction time": "claim-time",
      "The event does not match the requested time": "request-mismatch",
      [attendanceClaimTimezoneChangedMessage]: "claim-timezone",
    };
    redirect(`${destination}&error=${error?.message && Object.hasOwn(failureReasons, error.message)
      ? failureReasons[error.message] : "claim-save"}`);
  }
  revalidatePath("/attendance");
  revalidatePath("/work-time");
  redirect(`${destination}&saved=claim-reviewed`);
}

export async function createAttendanceFromOfflineClaimsAction(formData: FormData) {
  const venues = uuidList(formData, "venue_id", 1);
  const starts = uuidList(formData, "clock_in_claim_id", 1);
  const ends = uuidList(formData, "clock_out_claim_id", 1);
  const requests = uuidList(formData, "request_id", 1);
  const reasons = formData.getAll("reason");
  const confirmations = formData.getAll("acknowledge_unverified");
  if (venues?.length !== 1 || starts?.length !== 1 || ends?.length !== 1 ||
    starts[0] === ends[0] || requests?.length !== 1 || reasons.length !== 1 ||
    typeof reasons[0] !== "string" || !reasons[0].trim() || reasons[0].trim().length > 500 ||
    confirmations.length !== 1 || confirmations[0] !== "yes") {
    console.error("Invalid offline attendance creation request.");
    redirect("/attendance?error=claim-pair-invalid");
  }
  const workspace = await getWorkspace(venues[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the offline attendance workspace.", { message: workspace.message });
    redirect("/attendance?error=venue");
  }
  const destination = `/attendance?venue=${encodeURIComponent(workspace.venue.id)}`;
  const { data, error } = await workspace.supabase.rpc("create_attendance_from_offline_claims", {
    p_business_id: workspace.business.id, p_venue_id: workspace.venue.id,
    p_clock_in_claim_id: starts[0], p_clock_out_claim_id: ends[0], p_request_id: requests[0],
    p_reason: reasons[0].trim(), p_acknowledge_unverified: true,
  });
  if (error || typeof data !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data)) {
    console.error("Creating attendance from offline claims failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid session receipt.",
    });
    const failureReasons: Record<string, string> = {
      "Claims must belong to the same worker and department": "claim-pair-invalid",
      "Invalid offline attendance pair": "claim-pair-invalid",
      "Claimed clock times are invalid": "claim-pair-time",
      "A claim already created attendance": "claim-pair-used",
      "A claim has already been reviewed": "claim-pair-used",
      "A claim was already linked to attendance": "claim-pair-used",
      "Claimed attendance overlaps another session": "claim-overlap",
      [payrollFinalisedMessage]: "period-finalised",
      [attendanceClaimTimezoneChangedMessage]: "claim-timezone",
    };
    redirect(`${destination}&error=${error?.message && Object.hasOwn(failureReasons, error.message)
      ? failureReasons[error.message] : "claim-save"}`);
  }
  revalidatePath("/attendance");
  revalidatePath("/work-time");
  redirect(`${destination}&saved=claim-created`);
}

export async function completeAttendanceFromOfflineClaimAction(formData: FormData) {
  const venues = uuidList(formData, "venue_id", 1);
  const claims = uuidList(formData, "claim_id", 1);
  const sessions = uuidList(formData, "session_id", 1);
  const requests = uuidList(formData, "request_id", 1);
  const reasons = formData.getAll("reason");
  const confirmations = formData.getAll("acknowledge_unverified");
  if (venues?.length !== 1 || claims?.length !== 1 || sessions?.length !== 1 || requests?.length !== 1 ||
    reasons.length !== 1 || typeof reasons[0] !== "string" || !reasons[0].trim() ||
    reasons[0].trim().length > 500 || confirmations.length !== 1 || confirmations[0] !== "yes") {
    console.error("Invalid offline clock-out completion request.");
    redirect("/attendance?error=claim-open-invalid");
  }
  const workspace = await getWorkspace(venues[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the offline clock-out workspace.", { message: workspace.message });
    redirect("/attendance?error=venue");
  }
  const destination = `/attendance?venue=${encodeURIComponent(workspace.venue.id)}`;
  const { data, error } = await workspace.supabase.rpc("complete_attendance_from_offline_claim", {
    p_business_id: workspace.business.id, p_venue_id: workspace.venue.id, p_claim_id: claims[0],
    p_session_id: sessions[0], p_request_id: requests[0], p_reason: reasons[0].trim(),
    p_acknowledge_unverified: true,
  });
  if (error || typeof data !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data)) {
    console.error("Completing attendance from an offline claim failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid review receipt.",
    });
    const failureReasons: Record<string, string> = {
      "Invalid offline clock-out review": "claim-open-invalid",
      "Matching open attendance session not found": "claim-open-stale",
      "Claimed clock-out time is invalid": "claim-pair-time",
      "End the open break before clocking out": "claim-open-break",
      "Server clock is earlier than the previous attendance event": "claim-open-order",
      "Attendance edits are locked": "claim-locked",
      [payrollFinalisedMessage]: "period-finalised",
      "Claimed attendance overlaps another session": "claim-overlap",
      "Claim has already been reviewed": "claim-reviewed",
      "A claim was already linked to attendance": "claim-pair-used",
      [attendanceClaimTimezoneChangedMessage]: "claim-timezone",
    };
    redirect(`${destination}&error=${error?.message && Object.hasOwn(failureReasons, error.message)
      ? failureReasons[error.message] : "claim-save"}`);
  }
  revalidatePath("/attendance");
  revalidatePath("/work-time");
  redirect(`${destination}&saved=claim-completed`);
}

export async function completeAttendanceWithOfflineBreakAction(formData: FormData) {
  const venues = uuidList(formData, "venue_id", 1);
  const claims = uuidList(formData, "claim_id", 1);
  const sessions = uuidList(formData, "session_id", 1);
  const breaks = uuidList(formData, "break_id", 1);
  const requests = uuidList(formData, "request_id", 1);
  const local = formData.getAll("break_end_local");
  const microseconds = formData.getAll("additional_microseconds");
  const occurrences = formData.getAll("occurrence");
  const reasons = formData.getAll("reason");
  const confirmations = formData.getAll("acknowledge_unverified");
  if (venues?.length !== 1 || claims?.length !== 1 || sessions?.length !== 1 ||
    breaks?.length !== 1 || requests?.length !== 1 || local.length !== 1 || microseconds.length !== 1 ||
    occurrences.length !== 1 || reasons.length !== 1 || typeof reasons[0] !== "string" ||
    !reasons[0].trim() || reasons[0].trim().length > 500 ||
    confirmations.length !== 1 || confirmations[0] !== "yes") {
    console.error("Invalid offline break resolution request.");
    redirect("/attendance?error=claim-break-invalid");
  }
  const workspace = await getWorkspace(venues[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the offline break workspace.", { message: workspace.message });
    redirect("/attendance?error=venue");
  }
  const destination = `/attendance?venue=${encodeURIComponent(workspace.venue.id)}`;
  const target = correctionInstant(
    correctionLocalWithMicroseconds(local[0], microseconds[0]), workspace.venue.timezone, occurrences[0],
  );
  if (target.status !== "ok") redirect(`${destination}&error=claim-break-${target.status}`);
  const { data, error } = await workspace.supabase.rpc("complete_attendance_with_offline_break", {
    p_business_id: workspace.business.id, p_venue_id: workspace.venue.id, p_claim_id: claims[0],
    p_session_id: sessions[0], p_break_id: breaks[0], p_request_id: requests[0],
    p_break_ended_at: target.value, p_reason: reasons[0].trim(), p_acknowledge_unverified: true,
  });
  if (error || typeof data !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data)) {
    console.error("Resolving an offline attendance break failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid review receipt.",
    });
    const failureReasons: Record<string, string> = {
      "Invalid offline break resolution": "claim-break-invalid",
      "Matching open attendance session not found": "claim-open-stale",
      "Matching open break not found": "claim-break-stale",
      "Reported break time is invalid": "claim-break-time",
      "Another break is open or overlaps": "claim-break-overlap",
      "Claimed clock-out time is invalid": "claim-pair-time",
      "Server clock is earlier than the previous attendance event": "claim-open-order",
      "Attendance edits are locked": "claim-locked",
      [payrollFinalisedMessage]: "period-finalised",
      "Claimed attendance overlaps another session": "claim-overlap",
      "Claim has already been reviewed": "claim-reviewed",
      "A claim was already linked to attendance": "claim-pair-used",
      [attendanceClaimTimezoneChangedMessage]: "claim-timezone",
    };
    redirect(`${destination}&error=${error?.message && Object.hasOwn(failureReasons, error.message)
      ? failureReasons[error.message] : "claim-save"}`);
  }
  revalidatePath("/attendance");
  revalidatePath("/work-time");
  redirect(`${destination}&saved=claim-break-resolved`);
}

async function correctionActionContext(formData: FormData) {
  const venues = uuidList(formData, "venue_id", 1);
  const sessions = uuidList(formData, "session_id", 1);
  const requests = uuidList(formData, "request_id", 1);
  if (venues?.length !== 1 || sessions?.length !== 1 || requests?.length !== 1) {
    console.error("Invalid attendance correction scope.");
    redirect("/work-time?error=correction-invalid");
  }
  const workspace = await getWorkspace(venues[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the correction workspace.", { message: workspace.message });
    redirect("/work-time?error=correction-venue");
  }
  return {
    workspace, sessionId: sessions[0], requestId: requests[0],
    destination: `/work-time?venue=${encodeURIComponent(workspace.venue.id)}`,
  };
}

function correctionFailureReason(message: string | undefined) {
  switch (message) {
    case "Attendance edits are locked": return "correction-locked";
    case "Attendance changed; refresh before correcting": return "correction-stale";
    case "Corrected attendance overlaps another session": return "correction-overlap";
    case "Only finished sessions can be corrected": return "correction-unfinished";
    case "Invalid attendance correction time": return "correction-time";
    case "Only an owner or general manager can unlock attendance edits": return "unlock-permission";
    case "Incomplete or invalid attendance cannot be locked": return "lock-invalid";
    case "Attendance edit lock is already in that state": return "lock-stale";
    case payrollFinalisedMessage: return "period-finalised";
    default: return "correction-save";
  }
}

export async function correctAttendanceEventAction(formData: FormData) {
  const { workspace, sessionId, requestId, destination } = await correctionActionContext(formData);
  const events = uuidList(formData, "event_id", 1);
  const expected = formData.getAll("expected_at");
  const local = formData.getAll("new_local_time");
  const microseconds = formData.getAll("additional_microseconds");
  const occurrences = formData.getAll("occurrence");
  const reasons = formData.getAll("reason");
  if (events?.length !== 1 || expected.length !== 1 || !isCorrectionTimestamp(expected[0]) ||
    local.length !== 1 || microseconds.length !== 1 || occurrences.length !== 1 || reasons.length !== 1 ||
    typeof reasons[0] !== "string" || !reasons[0].trim() || reasons[0].trim().length > 500) {
    console.error("Invalid attendance correction.");
    redirect(`${destination}&error=correction-invalid`);
  }
  const target = correctionInstant(
    correctionLocalWithMicroseconds(local[0], microseconds[0]), workspace.venue.timezone, occurrences[0],
  );
  if (target.status !== "ok") {
    redirect(`${destination}&error=correction-${target.status}`);
  }
  const { data, error } = await workspace.supabase.rpc("correct_attendance_event", {
    p_business_id: workspace.business.id, p_venue_id: workspace.venue.id, p_session_id: sessionId,
    p_event_id: events[0], p_request_id: requestId, p_expected_at: expected[0],
    p_new_at: target.value, p_reason: reasons[0].trim(),
  });
  if (error || typeof data !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data)) {
    console.error("Attendance correction failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid correction receipt.",
    });
    redirect(`${destination}&error=${correctionFailureReason(error?.message)}`);
  }
  revalidatePath("/work-time");
  revalidatePath("/attendance");
  redirect(`${destination}&saved=correction`);
}

export async function setAttendanceEditLockAction(formData: FormData) {
  const { workspace, sessionId, requestId, destination } = await correctionActionContext(formData);
  const states = formData.getAll("locked");
  const reasons = formData.getAll("reason");
  if (states.length !== 1 || (states[0] !== "true" && states[0] !== "false") ||
    reasons.length !== 1 || typeof reasons[0] !== "string" ||
    !reasons[0].trim() || reasons[0].trim().length > 500) {
    console.error("Invalid attendance lock request.");
    redirect(`${destination}&error=correction-invalid`);
  }
  const { data, error } = await workspace.supabase.rpc("set_attendance_edit_lock", {
    p_business_id: workspace.business.id, p_venue_id: workspace.venue.id, p_session_id: sessionId,
    p_request_id: requestId, p_locked: states[0] === "true", p_reason: reasons[0].trim(),
  });
  if (error || typeof data !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data)) {
    console.error("Attendance edit lock failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid lock receipt.",
    });
    redirect(`${destination}&error=${correctionFailureReason(error?.message)}`);
  }
  revalidatePath("/work-time");
  revalidatePath("/attendance");
  redirect(`${destination}&saved=${states[0] === "true" ? "locked" : "unlocked"}`);
}

export async function bulkLockWeeklyAttendanceAction(formData: FormData) {
  const venues = uuidList(formData, "venue_id", 1);
  const requests = uuidList(formData, "request_id", 1);
  if (venues?.length !== 1 || requests?.length !== 1) {
    console.error("Invalid weekly attendance lock scope.");
    redirect("/timesheets?error=bulk-invalid");
  }
  const workspace = await getWorkspace(venues[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the weekly attendance lock workspace.", { message: workspace.message });
    redirect("/timesheets?error=bulk-venue");
  }

  const weeks = formData.getAll("week");
  const employees = formData.getAll("employee_id");
  const reasons = formData.getAll("reason");
  const selections = parseBulkLockSelections(formData.getAll("selection"));
  const week = weeks.length === 1 ? timesheetWeek(weeks[0], workspace.venue.timezone) : null;
  const employee = employees.length === 1 ? parseTimesheetEmployeeFilter(employees[0]) : undefined;
  const query = new URLSearchParams({ venue: workspace.venue.id });
  if (week && weeks[0] === week) query.set("week", week);
  if (employee) query.set("employee", employee);
  const destination = `/timesheets?${query}`;
  if (!week || weeks[0] !== week || employee === undefined || !selections ||
    reasons.length !== 1 || typeof reasons[0] !== "string" ||
    !reasons[0].trim() || reasons[0].trim().length > 500) {
    console.error("Invalid weekly attendance lock request.");
    redirect(`${destination}&error=bulk-invalid`);
  }

  const { data, error } = await workspace.supabase.rpc("bulk_lock_weekly_attendance", {
    p_business_id: workspace.business.id, p_venue_id: workspace.venue.id, p_week_start: week,
    p_employee_id: employee, p_request_id: requests[0], p_selections: selections, p_reason: reasons[0].trim(),
  });
  const receipt = parseBulkLockReceipt(data);
  if (error || !receipt ||
    receipt.lockedCount + receipt.invalidCount + receipt.alreadyLockedCount !== selections.length) {
    console.error("Weekly attendance lock failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid bulk lock receipt.",
    });
    const failureReasons: Record<string, string> = {
      "Invalid bulk attendance lock request": "bulk-invalid",
      "Attendance changed; review again": "bulk-stale",
      "Selected attendance changed week or is unavailable": "bulk-stale",
      "Selected attendance not found or permission denied": "bulk-scope",
      "Permission denied": "bulk-scope",
      "Request identifier already used": "bulk-retry",
      [payrollFinalisedMessage]: "period-finalised",
    };
    redirect(`${destination}&error=${error?.message && Object.hasOwn(failureReasons, error.message)
      ? failureReasons[error.message] : "bulk-save"}`);
  }
  revalidatePath("/timesheets");
  revalidatePath("/work-time");
  revalidatePath("/attendance");
  redirect(`${destination}&receipt=${encodeURIComponent(receipt.batchId)}`);
}

export async function decideTimesheetAction(formData: FormData) {
  const venues = uuidList(formData, "venue_id", 1);
  const requests = uuidList(formData, "request_id", 1);
  const sessions = uuidList(formData, "session_id", 1);
  if (venues?.length !== 1 || requests?.length !== 1 || sessions?.length !== 1) {
    console.error("Invalid timesheet decision scope.");
    redirect("/timesheets?error=decision-invalid");
  }
  const workspace = await getWorkspace(venues[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the timesheet decision workspace.", { message: workspace.message });
    redirect("/timesheets?error=bulk-venue");
  }

  const weeks = formData.getAll("week");
  const employees = formData.getAll("employee_id");
  const revisions = formData.getAll("revision");
  const decisions = formData.getAll("decision");
  const reasons = formData.getAll("reason");
  const week = weeks.length === 1 ? timesheetWeek(weeks[0], workspace.venue.timezone) : null;
  const employee = employees.length === 1 ? parseTimesheetEmployeeFilter(employees[0]) : undefined;
  const query = new URLSearchParams({ venue: workspace.venue.id });
  if (week && weeks[0] === week) query.set("week", week);
  if (employee) query.set("employee", employee);
  const destination = `/timesheets?${query}`;
  const input = decisions.length === 1 && reasons.length <= 1
    ? parseTimesheetDecisionInput(decisions[0], reasons.length === 1 ? reasons[0] : null) : null;
  const revision = revisions.length === 1 && typeof revisions[0] === "string" &&
    /^[0-9a-f]{64}$/.test(revisions[0]) ? revisions[0] : null;
  if (!week || weeks[0] !== week || employee === undefined || !input || !revision) {
    console.error("Invalid timesheet decision request.");
    redirect(`${destination}&error=${decisions[0] === "rejected" ? "return-invalid" : "decision-invalid"}`);
  }

  const { data, error } = await workspace.supabase.rpc("decide_attendance_timesheet", {
    p_business_id: workspace.business.id, p_venue_id: workspace.venue.id, p_session_id: sessions[0],
    p_request_id: requests[0], p_expected_revision: revision, p_decision: input.decision, p_reason: input.reason,
  });
  if (error || typeof data !== "string") {
    console.error("Timesheet decision failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid decision.",
    });
    const failureReasons: Record<string, string> = {
      "Invalid timesheet decision": "decision-invalid",
      "Attendance changed; review again": "decision-stale",
      "Session not found or permission denied": "decision-scope",
      "Permission denied": "decision-scope",
      "Request identifier already used": "decision-retry",
      "You cannot approve or return your own attendance": "decision-self",
      "Timesheet entry is already approved": "decision-stale",
      "Timesheet entry is already returned for correction": "decision-stale",
      "Incomplete or invalid attendance cannot be approved": "decision-incomplete",
      "Unlock attendance before returning it for correction": "decision-locked",
      [payrollFinalisedMessage]: "period-finalised",
    };
    redirect(`${destination}&error=${error?.message && Object.hasOwn(failureReasons, error.message)
      ? failureReasons[error.message] : "decision-save"}#timesheet-session-${sessions[0]}`);
  }
  revalidatePath("/timesheets");
  revalidatePath("/work-time");
  revalidatePath("/attendance");
  redirect(`${destination}&decided=${input.decision}#timesheet-session-${sessions[0]}`);
}

export async function decidePayrollPeriodAction(formData: FormData) {
  const venues = uuidList(formData, "venue_id", 1);
  const requests = uuidList(formData, "request_id", 1);
  if (venues?.length !== 1 || requests?.length !== 1) {
    console.error("Invalid payroll period scope.");
    redirect("/timesheets?error=period-invalid");
  }
  const workspace = await getWorkspace(venues[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the payroll period workspace.", { message: workspace.message });
    redirect("/timesheets?error=bulk-venue");
  }

  const weeks = formData.getAll("week");
  const employees = formData.getAll("employee_id");
  const actions = formData.getAll("period_action");
  const reasons = formData.getAll("reason");
  const week = weeks.length === 1 ? timesheetWeek(weeks[0], workspace.venue.timezone) : null;
  const employee = employees.length === 1 ? parseTimesheetEmployeeFilter(employees[0]) : undefined;
  const query = new URLSearchParams({ venue: workspace.venue.id });
  if (week && weeks[0] === week) query.set("week", week);
  if (employee) query.set("employee", employee);
  const destination = `/timesheets?${query}`;
  const input = actions.length === 1 && reasons.length <= 1
    ? parsePayrollPeriodInput(actions[0], reasons.length === 1 ? reasons[0] : null) : null;
  if (!week || weeks[0] !== week || employee === undefined || !input) {
    console.error("Invalid payroll period request.");
    redirect(`${destination}&error=${actions[0] === "reopened" ? "period-reason" : "period-invalid"}#payroll-period`);
  }

  const { data, error } = input.action === "finalised"
    ? await workspace.supabase.rpc("finalise_payroll_period", {
      p_business_id: workspace.business.id, p_venue_id: workspace.venue.id, p_week_start: week,
      p_request_id: requests[0], p_note: input.reason,
    })
    : await workspace.supabase.rpc("reopen_payroll_period", {
      p_business_id: workspace.business.id, p_venue_id: workspace.venue.id, p_week_start: week,
      p_request_id: requests[0], p_reason: input.reason,
    });
  if (error || typeof data !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data)) {
    console.error("Payroll period decision failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid payroll period receipt.",
    });
    redirect(`${destination}&error=${payrollFailureReason(error?.message)}#payroll-period`);
  }
  revalidatePath("/timesheets");
  revalidatePath("/work-time");
  revalidatePath("/attendance");
  redirect(`${destination}&period=${input.action}#payroll-period`);
}

async function payrollExportActionContext(formData: FormData) {
  const venues = uuidList(formData, "venue_id", 1);
  const requests = uuidList(formData, "request_id", 1);
  const finalisations = uuidList(formData, "finalisation_id", 1);
  if (venues?.length !== 1 || requests?.length !== 1 || finalisations?.length !== 1) {
    console.error("Invalid payroll export scope.");
    redirect("/timesheets?error=export-invalid");
  }
  const workspace = await getWorkspace(venues[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the payroll export workspace.", { message: workspace.message });
    redirect("/timesheets?error=bulk-venue");
  }
  const weeks = formData.getAll("week");
  const employees = formData.getAll("employee_id");
  const week = weeks.length === 1 ? timesheetWeek(weeks[0], workspace.venue.timezone) : null;
  const employee = employees.length === 1 ? parseTimesheetEmployeeFilter(employees[0]) : undefined;
  const query = new URLSearchParams({ venue: workspace.venue.id });
  if (week && weeks[0] === week) query.set("week", week);
  if (employee) query.set("employee", employee);
  const destination = `/timesheets?${query}`;
  if (!week || weeks[0] !== week || employee === undefined) {
    console.error("Invalid payroll export filters.");
    redirect(`${destination}&error=export-invalid#payroll-period`);
  }
  return {
    workspace, week, destination, requestId: requests[0], finalisationId: finalisations[0],
  };
}

function payrollExportFailureReason(message: string | undefined): string {
  const reasons: Record<string, string> = {
    "Permission denied": "export-permission",
    "Payroll period changed; refresh before exporting": "export-stale",
    "Venue timezone changed; reopen and review payroll before exporting": "export-stale",
    "Resolve outstanding payroll exceptions before exporting": "export-exceptions",
    "Previously exported time requires reconciliation": "export-reconciliation",
    "Payroll reconciliation changed; refresh and review again": "export-stale",
    "No payroll reconciliation is required": "export-stale",
    "No new approved sessions are available for export": "export-empty",
    "Employee name is too long or blank; correct the employee profile before preparing payroll": "export-name",
    "Request identifier already used": "export-retry",
    "Invalid payroll reconciliation request": "export-reconcile-invalid",
  };
  return message && Object.hasOwn(reasons, message) ? reasons[message] : "export-save";
}

export async function prepareGenericPayrollExportAction(formData: FormData) {
  const { workspace, week, destination, requestId, finalisationId } = await payrollExportActionContext(formData);
  const { data, error } = await workspace.supabase.rpc("create_generic_payroll_export", {
    p_business_id: workspace.business.id, p_venue_id: workspace.venue.id, p_week_start: week,
    p_finalisation_id: finalisationId, p_request_id: requestId,
  });
  if (error || !isPayrollUuid(data)) {
    console.error("Preparing the payroll export failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid batch receipt.",
    });
    redirect(`${destination}&error=${payrollExportFailureReason(error?.message)}#payroll-period`);
  }
  revalidatePath("/timesheets");
  redirect(`${destination}&export_batch=${data}#payroll-period`);
}

export async function reconcileGenericPayrollExportAction(formData: FormData) {
  const { workspace, week, destination, requestId, finalisationId } = await payrollExportActionContext(formData);
  const hashes = formData.getAll("review_hash");
  const reasons = formData.getAll("reason");
  const confirmations = formData.getAll("confirmed");
  const hash = hashes.length === 1 ? hashes[0] : null;
  const reason = reasons.length === 1 && typeof reasons[0] === "string" ? reasons[0].trim() : "";
  if (typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash) || reason.length === 0 || reason.length > 500 ||
    confirmations.length !== 1 || confirmations[0] !== "yes") {
    console.error("Invalid payroll reconciliation details.");
    redirect(`${destination}&error=export-reconcile-invalid#payroll-period`);
  }
  const { data, error } = await workspace.supabase.rpc("reconcile_generic_payroll_export", {
    p_business_id: workspace.business.id, p_venue_id: workspace.venue.id, p_week_start: week,
    p_finalisation_id: finalisationId, p_request_id: requestId, p_review_hash: hash,
    p_reason: reason, p_confirmed: true,
  });
  if (error || !isPayrollUuid(data)) {
    console.error("Payroll reconciliation failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid reconciliation receipt.",
    });
    redirect(`${destination}&error=${payrollExportFailureReason(error?.message)}#payroll-period`);
  }
  revalidatePath("/timesheets");
  redirect(`${destination}&export_reconciliation=${data}#payroll-period`);
}

export async function savePayrollMappingAction(formData: FormData) {
  const venues = uuidList(formData, "venue_id", 1);
  const connections = uuidList(formData, "connection_id", 1);
  const requests = uuidList(formData, "request_id", 1);
  if (venues?.length !== 1 || connections?.length !== 1 || requests?.length !== 1) {
    console.error("Invalid payroll mapping scope.");
    redirect("/settings/payroll?error=invalid");
  }
  const workspace = await getWorkspace(venues[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load payroll mapping workspace.", { message: workspace.message });
    redirect("/settings/payroll?error=venue");
  }
  if (!["owner", "admin"].includes(workspace.membership.role)) {
    console.error("Payroll mapping management denied.");
    redirect(withBusiness("/?error=permission", workspace.business.id));
  }
  const businessId = workspace.business.id;
  const venueId = workspace.venue.id;
  const connectionId = connections[0].toLowerCase();
  const one = (key: string) => singleFormString(formData, key);
  const filters = parsePayrollDirectoryContext(one("directory_filters"));
  if (!filters) {
    console.error("Invalid payroll directory return context.");
    redirect(`${payrollDirectoryHref(businessId, venueId, undefined, DEFAULT_PAYROLL_FILTERS)}&error=filter`);
  }
  const operation = one("operation");
  if (operation === "connection") {
    const previous = uuidList(formData, "return_connection_id", 1);
    if (!previous) {
      console.error("Invalid payroll destination return context.");
      redirect(`${payrollDirectoryHref(businessId, venueId, undefined, DEFAULT_PAYROLL_FILTERS)}&error=filter`);
    }
    const destination = payrollNewDestinationHref(businessId, venueId, previous[0]?.toLowerCase(), filters);
    const provider = one("provider");
    const accountId = payrollMappingText(one("account_id"), 255);
    const name = payrollMappingText(one("name"), 100);
    if (!isPayrollProvider(provider) || !accountId || !name) {
      console.error("Invalid payroll mapping connection.");
      redirect(`${destination}&error=invalid`);
    }
    const result = await workspace.supabase.rpc("create_payroll_mapping_connection", {
      p_business_id: businessId, p_connection_id: connectionId,
      p_provider: provider, p_account_id: accountId, p_name: name,
    });
    if (result.error || !isPayrollUuid(result.data)) {
      console.error("Payroll destination save failed.", {
        code: result.error?.code, message: result.error?.message ?? "Invalid destination receipt.",
      });
      redirect(`${destination}&error=${payrollMappingFailure(result.error?.message)}`);
    }
    revalidatePath("/settings/payroll");
    redirect(`${payrollDirectoryHref(businessId, venueId, result.data, { ...filters, page: 1 })}&saved=connection`);
  }
  const employees = uuidList(formData, "employee_id", 1);
  const employeeId = employees?.length === 1 ? employees[0].toLowerCase() : undefined;
  const destination = employeeId
    ? payrollEmployeeHref(businessId, venueId, connectionId, filters, employeeId)
    : payrollDirectoryHref(businessId, venueId, connectionId, filters);
  const revision = payrollMappingRevision(one("revision"));
  const reason = payrollMappingText(one("reason"), 500);
  const external = one("external_employee_id");
  const externalId = typeof external === "string" && external.trim() === "" ? null
    : payrollMappingText(external, 255);
  if (operation !== "mapping" || !employeeId || revision === null || !reason ||
    typeof external !== "string" || (external.trim() !== "" && externalId === null)) {
    console.error("Invalid payroll employee mapping.");
    redirect(`${destination}&error=invalid`);
  }
  const destinationConfirmed = one("confirm_destination") === "yes";
  const removalConfirmed = one("confirm_removal") === "yes";
  if (!destinationConfirmed || (externalId === null && !removalConfirmed)) {
    console.error("Payroll mapping submitted without required confirmation.");
    redirect(`${destination}&error=confirm`);
  }
  const result = await workspace.supabase.rpc("set_payroll_employee_mapping_scoped", {
    p_business_id: businessId, p_venue_id: venueId, p_connection_id: connectionId, p_employee_id: employeeId,
    p_expected_revision: revision, p_external_employee_id: externalId, p_reason: reason, p_request_id: requests[0],
    p_destination_confirmed: destinationConfirmed, p_removal_confirmed: removalConfirmed,
  });
  if (result.error || !isPayrollUuid(result.data)) {
    console.error("Payroll mapping save failed.", {
      code: result.error?.code, message: result.error?.message ?? "Invalid mapping receipt.",
    });
    redirect(`${destination}&error=${payrollMappingFailure(result.error?.message)}`);
  }
  revalidatePath("/settings/payroll");
  revalidatePath(`/settings/payroll/${employeeId}`);
  revalidatePath("/timesheets");
  redirect(`${destination}&saved=${externalId === null ? "removed" : "mapping"}`);
}

export async function startAttendanceBreakAction(formData: FormData) {
  const { workspace, requestId, destination, sessionId } = await attendanceSessionActionContext(formData);
  const values = formData.getAll("classification");
  const classification = values.length === 1 ? parseBreakClassification(values[0]) : null;
  if (!classification) {
    console.error("Invalid attendance break classification.");
    redirect(`${destination}&error=invalid`);
  }
  const { data, error } = await workspace.supabase.rpc("start_attendance_break", {
    p_business_id: workspace.business.id,
    p_session_id: sessionId,
    p_classification: classification,
    p_request_id: requestId,
  });
  const receipt = parseClockReceipt(data);
  if (error || !receipt || receipt.sessionId.toLowerCase() !== sessionId.toLowerCase()) {
    console.error("Break start failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid break receipt.",
    });
    redirect(`${destination}&error=${attendanceFailureReason(error?.message)}`);
  }
  revalidatePath("/attendance");
  redirect(`${destination}&saved=break-recorded`);
}

export async function endAttendanceBreakAction(formData: FormData) {
  const { workspace, requestId, destination, sessionId } = await attendanceSessionActionContext(formData);
  const breaks = uuidList(formData, "break_id", 1);
  if (!breaks || breaks.length !== 1) {
    console.error("Invalid attendance break.");
    redirect(`${destination}&error=invalid`);
  }
  const { data, error } = await workspace.supabase.rpc("end_attendance_break", {
    p_business_id: workspace.business.id,
    p_session_id: sessionId,
    p_break_id: breaks[0],
    p_request_id: requestId,
  });
  const receipt = parseClockReceipt(data);
  if (error || !receipt || receipt.sessionId.toLowerCase() !== sessionId.toLowerCase()) {
    console.error("Break end failed.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid break receipt.",
    });
    redirect(`${destination}&error=${attendanceFailureReason(error?.message)}`);
  }
  revalidatePath("/attendance");
  redirect(`${destination}&saved=break-recorded`);
}

async function availabilityActionContext(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  if (!venueIds || venueIds.length !== 1) {
    console.error("Invalid availability venue submitted.");
    redirect("/availability?error=invalid");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the availability workspace.", { message: workspace.message });
    redirect("/availability?error=venue");
  }
  return {
    workspace,
    destination: `/availability?venue=${encodeURIComponent(workspace.venue.id)}`,
  };
}

export async function saveEmployeePreferencesAction(formData: FormData) {
  const { workspace, destination } = await availabilityActionContext(formData);
  const employeeIds = uuidList(formData, "employee_id", 1);
  const preferredWeeklyHours = formData.get("preferred_weekly_hours");
  const notifyScheduleEmail = formData.get("notify_schedule_email");
  const notifyLeaveEmail = formData.get("notify_leave_email");
  if (!employeeIds || employeeIds.length !== 1 ||
    typeof preferredWeeklyHours !== "string" ||
    typeof notifyScheduleEmail !== "string" || typeof notifyLeaveEmail !== "string") {
    console.error("Invalid employee preferences submitted.");
    redirect(`${destination}&error=preferences-invalid`);
  }
  const preferences = parseEmployeePreferences({
    preferredWeeklyHours, notifyScheduleEmail, notifyLeaveEmail,
  });
  if (!preferences.valid) {
    console.error("Invalid employee preferences submitted.");
    redirect(`${destination}&error=preferences-invalid`);
  }

  const { error } = await workspace.supabase.rpc("save_employee_preferences", {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_employee_id: employeeIds[0],
    p_preferred_weekly_hours: preferences.preferredWeeklyHours,
    p_notify_schedule_email: preferences.notifyScheduleEmail,
    p_notify_leave_email: preferences.notifyLeaveEmail,
  });
  if (error) {
    console.error("Employee preferences save failed.", { code: error.code, message: error.message });
    const code = error.message === "Permission denied" ? "permission"
      : error.message === "Invalid employee preferences" ? "preferences-invalid" : "save";
    redirect(`${destination}&error=${code}`);
  }
  revalidatePath("/people");
  redirect(`${destination}&saved=preferences`);
}

export async function saveRecurringAvailabilityAction(formData: FormData) {
  const { workspace, destination } = await availabilityActionContext(formData);

  const employeeIds = uuidList(formData, "employee_id", 1);
  const weekdays = formData.getAll("weekday");
  const starts = formData.getAll("start");
  const ends = formData.getAll("end");
  if (!employeeIds || employeeIds.length !== 1 || weekdays.length > 56 ||
    weekdays.length !== starts.length || weekdays.length !== ends.length ||
    (weekdays.length === 0 && formData.get("confirm_empty") !== "yes")) {
    console.error("Invalid availability form submitted.");
    redirect(`${destination}&error=invalid`);
  }

  const intervals: { weekday: number; start: string; end: string }[] = [];
  for (let index = 0; index < weekdays.length; index += 1) {
    const weekday = weekdays[index];
    const start = starts[index];
    const end = ends[index];
    if (typeof weekday !== "string" || !/^[1-7]$/.test(weekday) ||
      typeof start !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(start) ||
      typeof end !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end)) {
      console.error("Invalid availability interval submitted.");
      redirect(`${destination}&error=invalid`);
    }
    intervals.push({ weekday: Number(weekday), start, end });
  }

  const { error } = await workspace.supabase.rpc("set_employee_recurring_availability", {
    p_business_id: workspace.business.id,
    p_employee_id: employeeIds[0],
    p_intervals: intervals,
  });
  if (error) {
    console.error("Recurring availability save failed.", { code: error.code, message: error.message });
    const code = error.message === "Permission denied" ? "permission" : "save";
    redirect(`${destination}&error=${code}`);
  }
  revalidatePath("/roster");
  redirect(`${destination}&saved=recurring`);
}

export async function requestAvailabilityExceptionAction(formData: FormData) {
  const { workspace, destination } = await availabilityActionContext(formData);
  const employeeIds = uuidList(formData, "employee_id", 1);
  const startsOn = formData.get("starts_on");
  const endsOn = formData.get("ends_on");
  const exceptionType = formData.get("exception_type");
  if (!employeeIds || employeeIds.length !== 1 ||
    typeof startsOn !== "string" || typeof endsOn !== "string" ||
    !validExceptionDates(startsOn, endsOn) ||
    (exceptionType !== "unavailable" && exceptionType !== "leave")) {
    console.error("Invalid availability exception submitted.");
    redirect(`${destination}&error=exception-invalid`);
  }
  const { data, error } = await workspace.supabase.rpc("request_availability_exception", {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_employee_id: employeeIds[0],
    p_starts_on: startsOn,
    p_ends_on: endsOn,
    p_exception_type: exceptionType,
  });
  if (error) {
    console.error("Availability exception save failed.", { code: error.code, message: error.message });
    const code = error.message === "Permission denied" ? "permission"
      : error.message === "Invalid availability exception" ? "exception-invalid" : "save";
    redirect(`${destination}&error=${code}`);
  }
  if (typeof data !== "string") {
    console.error("Availability exception saved without a returned identifier.");
    redirect(`${destination}&error=refresh`);
  }
  revalidatePath("/roster");
  redirect(`${destination}&saved=${exceptionType === "leave" ? "requested" : "blocked"}`);
}

export async function cancelAvailabilityExceptionAction(formData: FormData) {
  const { workspace, destination } = await availabilityActionContext(formData);
  const ids = uuidList(formData, "exception_id", 1);
  if (!ids || ids.length !== 1) {
    console.error("Invalid availability exception identifier submitted.");
    redirect(`${destination}&error=exception-invalid`);
  }
  const { error } = await workspace.supabase.rpc("cancel_availability_exception", {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_exception_id: ids[0],
  });
  if (error) {
    console.error("Availability exception cancellation failed.", { code: error.code, message: error.message });
    const code = error.message === "Permission denied" ? "permission"
      : error.message === "Availability exception can no longer be cancelled" ? "resolved" : "save";
    redirect(`${destination}&error=${code}`);
  }
  revalidatePath("/roster");
  redirect(`${destination}&saved=cancelled`);
}

export async function reviewLeaveRequestAction(formData: FormData) {
  const { workspace, destination } = await availabilityActionContext(formData);
  const ids = uuidList(formData, "exception_id", 1);
  const status = formData.get("status");
  if (!ids || ids.length !== 1 ||
    (status !== "approved" && status !== "rejected" && status !== "cancelled")) {
    console.error("Invalid leave decision submitted.");
    redirect(`${destination}&error=exception-invalid`);
  }
  const { error } = await workspace.supabase.rpc("review_leave_request", {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_exception_id: ids[0],
    p_status: status,
  });
  if (error) {
    console.error("Leave review failed.", { code: error.code, message: error.message });
    const code = error.message === "Permission denied" ? "permission"
      : error.message === "Leave request can no longer be changed" ? "resolved" : "save";
    redirect(`${destination}&error=${code}`);
  }
  revalidatePath("/roster");
  redirect(`${destination}&saved=${status}`);
}

export async function saveBusinessDraftAction(formData: FormData) {
  const workspace = await getWorkspace(undefined, businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status !== "needs_setup") redirect("/");
  const includeSampleData = formData.get("sample_data") === "on";
  if (formData.has("sample_data") && (!includeSampleData ||
    !(await workspaceDemoDataApproved(workspace.supabase)))) {
    redirect("/setup?error=sample-disabled");
  }

  const timezone = text(formData, "timezone", 64);
  if (!timezone) redirect("/setup?error=draft");

  const { error } = await workspace.supabase.from("business_setup_drafts").upsert({
    user_id: workspace.user.id,
    business_name: text(formData, "business_name", 100),
    venue_name: text(formData, "venue_name", 100),
    venue_address: text(formData, "venue_address", 200),
    timezone,
    include_sample_data: includeSampleData,
  });
  if (error) redirect("/setup?error=draft");
  redirect("/setup?saved=1");
}

export async function createBusinessAction(formData: FormData) {
  const workspace = await getWorkspace(undefined, businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status !== "needs_setup") redirect("/");
  const includeSampleData = formData.get("sample_data") === "on";
  if (formData.has("sample_data") && (!includeSampleData ||
    !(await workspaceDemoDataApproved(workspace.supabase)))) {
    redirect("/setup?error=sample-disabled");
  }

  const businessName = text(formData, "business_name", 100);
  const venueName = text(formData, "venue_name", 100);
  const venueAddress = text(formData, "venue_address", 200);
  const timezone = text(formData, "timezone", 64);
  if (!businessName || !venueName || !venueAddress || !timezone) {
    redirect("/setup?error=required");
  }

  const { error } = await workspace.supabase.rpc("complete_initial_setup", {
    p_business_name: businessName,
    p_venue_name: venueName,
    p_venue_address: venueAddress,
    p_timezone: timezone,
    p_include_sample_data: includeSampleData,
  });
  if (error) {
    console.error("Workspace setup failed.", { code: error.code, message: error.message });
    redirect(error.message === "Sample data is not enabled in this environment"
      ? "/setup?error=sample-disabled" : "/setup?error=create");
  }
  redirect("/");
}

export async function loadWorkspaceDemoDataAction(formData: FormData) {
  const businessIds = formData.getAll("business_id");
  const venueIds = uuidList(formData, "venue_id", 1);
  const confirmed = formData.getAll("confirm_demo_load");
  if (businessIds.length !== 1 || !venueIds || venueIds.length !== 1 ||
    confirmed.length !== 1 || confirmed[0] !== "yes") {
    redirect("/settings/demo-data?error=invalid");
  }

  const workspace = await getWorkspace(venueIds[0], { businessId: businessIds[0] });
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status !== "ready") redirect("/?error=workspace");
  const destination = withBusiness(
    `/settings/demo-data?venue=${encodeURIComponent(venueIds[0])}`,
    workspace.business.id,
  );
  if (workspace.membership.role !== "owner") redirect(`${destination}&error=permission`);

  const projectRef = demoDataProjectRef(process.env);
  if (!projectRef || !(await workspaceDemoDataApproved(workspace.supabase))) {
    redirect(`${destination}&error=disabled`);
  }

  const { error } = await workspace.supabase.rpc("load_workspace_demo_data", {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_project_ref: projectRef,
  });
  if (error) {
    console.error("Workspace demo-data load failed.", { code: error.code, message: error.message });
    const failure = error.message.includes("clean venue") ? "not-clean"
      : error.message.includes("direct roster publication") ? "publication-mode"
        : error.message.includes("Permission denied") ? "permission"
          : error.message.includes("not enabled") ? "disabled" : "load";
    redirect(`${destination}&error=${failure}`);
  }

  for (const route of ["/settings/demo-data", "/people", "/roster", "/attendance", "/timesheets"]) {
    revalidatePath(route);
  }
  redirect(destination);
}

export async function saveShiftAction(_previous: ShiftFormState, formData: FormData): Promise<ShiftFormState> {
  const week = text(formData, "week", 10);
  const venueIds = uuidList(formData, "venue_id", 1);
  const departmentIds = uuidList(formData, "department_id", 1);
  const shiftIds = uuidList(formData, "shift_id", 1);
  const expectedUpdatedAt = singleFormString(formData, "expected_updated_at");
  const editing = Boolean(shiftIds?.length);
  const values = {
    role: text(formData, "role_title", 1000),
    employee: text(formData, "employee_id", 100),
    start: text(formData, "start", 64),
    end: text(formData, "end", 64),
    break: text(formData, "break_minutes", 100),
  };
  const state = { ...validateShiftForm(values, editing), values };
  const workspace = await getWorkspace(venueIds?.[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the roster workspace.", { message: workspace.message });
    return { ...state, errors: { ...state.errors, form: "The selected venue is unavailable. Reload the roster and try again." } };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week) ||
    !venueIds || venueIds.length !== 1 || !departmentIds || departmentIds.length !== 1 || !shiftIds) {
    return { ...state, errors: { ...state.errors, form: "The roster context is invalid. Reload the page and try again." } };
  }
  if (Object.keys(state.errors).length > 0) return state;
  const departmentId = departmentIds[0];

  if (editing) {
    if (!expectedUpdatedAt || !isRosterTimestamp(expectedUpdatedAt)) {
      state.errors.form = "The draft version is missing. Reload the roster before saving.";
      return state;
    }
    const { data: currentShift, error: currentShiftError } = await workspace.supabase.from("shifts")
      .select("updated_at,is_published")
      .eq("business_id", workspace.business.id)
      .eq("venue_id", workspace.venue.id)
      .eq("department_id", departmentId)
      .eq("id", shiftIds[0])
      .maybeSingle();
    if (currentShiftError) {
      console.error("Could not verify the draft shift version.", {
        code: currentShiftError.code, message: currentShiftError.message,
      });
      state.errors.form = "We couldn't verify this draft. Reload the roster before saving.";
      return state;
    }
    if (!currentShift || currentShift.is_published || currentShift.updated_at !== expectedUpdatedAt) {
      state.errors.form = "This draft changed since you opened it. Reload the roster before saving.";
      return state;
    }
  }

  const shiftDetails = {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_department_id: departmentId,
    p_role_title: values.role.trim(),
    p_start_local: values.start.replace("T", " "),
    p_end_local: values.end.replace("T", " "),
    p_break_minutes: Number(values.break || 0),
  };
  const result = editing
    ? await workspace.supabase.rpc("update_draft_shift", {
        ...shiftDetails,
        p_shift_id: shiftIds[0],
        p_employee_id: values.employee || null,
      })
    : values.employee === "auto"
      ? await workspace.supabase.rpc("save_shift_auto_assign", shiftDetails)
      : await workspace.supabase.rpc("save_shift", { ...shiftDetails, p_employee_id: values.employee || null });

  if (result.error) {
    console.error("Shift save failed.", { code: result.error.code, message: result.error.message });
    const message = result.error.message.toLowerCase();
    if (message.includes("no eligible employee")) {
      state.errors.employee = "No eligible worker is available. Check availability, leave, qualifications and overlapping shifts.";
    } else if (message.includes("overlap")) {
      state.errors.employee = "That employee already has a shift during this time.";
    } else if (message.includes("employee is not eligible")) {
      state.errors.employee = "Choose an active team member linked to this department, or an open shift.";
    } else if (message.includes("employee is not qualified")) {
      state.errors.employee = "Choose a worker qualified for this role, or leave the shift open.";
    } else if (message.includes("employee is unavailable")) {
      state.errors.employee = "That worker is unavailable. Choose another team member or leave the shift open.";
    } else if (message.includes("start time does not exist")) {
      state.errors.start = "This local time does not exist because the clocks change. Choose another start time.";
    } else if (message.includes("end time does not exist")) {
      state.errors.end = "This local time does not exist because the clocks change. Choose another end time.";
    } else if (message.includes("end date cannot be before")) {
      state.errors.end = "The end date cannot be before the start date.";
    } else if (message.includes("duration")) {
      state.errors.end = "A shift must end after it starts and last no longer than 24 hours.";
    } else if (message.includes("published")) {
      state.errors.form = "Published shifts cannot be edited.";
    } else if (message.includes("roster changed while scheduling")) {
      state.errors.form = "The roster changed while you were scheduling. Please try again.";
    } else if (message.includes("inactive")) {
      state.errors.form = "That department or job role is inactive. Choose an active one for changes.";
    } else if (message.includes("permission") || message.includes("shift not found")) {
      state.errors.form = "You cannot edit this department's shift, or it is no longer available.";
    } else {
      state.errors.form = "We couldn't save that shift. Check the date, team member and role.";
    }
    return state;
  }
  if (!editing && typeof result.data !== "string") {
    console.error("Shift was saved but the server did not return its identifier.");
    state.errors.form = "Your shift was saved, but the roster could not refresh. Reload before trying again.";
    return state;
  }
  const savedWeek = getWeekStart(values.start.slice(0, 10), workspace.venue.timezone);
  const created = !editing && typeof result.data === "string"
    ? result.data : undefined;
  const returnDepartments = formData.getAll("return_department");
  const returnDepartment = returnDepartments.length === 1 && typeof returnDepartments[0] === "string" &&
    (returnDepartments[0] === "all" || Boolean(parseBusinessId(returnDepartments[0])))
    ? returnDepartments[0] : departmentId;
  const destination = new URLSearchParams({
    business: workspace.business.id,
    week: savedWeek,
    venue: workspace.venue.id,
    department: returnDepartment,
    saved: editing ? "edited" : "1",
  });
  if (created) destination.set("created", created);
  const dayValues = formData.getAll("day");
  const day = dayValues.length === 1 && typeof dayValues[0] === "string" ? dayValues[0] : "";
  const dayTimestamp = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : Number.NaN;
  if (Number.isFinite(dayTimestamp) && new Date(dayTimestamp).toISOString().slice(0, 10) === day &&
    day === values.start.slice(0, 10) && getWeekStart(day, workspace.venue.timezone) === savedWeek) {
    destination.set("day", day);
  }
  const searchValues = formData.getAll("q");
  const search = searchValues.length === 1 && typeof searchValues[0] === "string" ? searchValues[0] : "";
  const savedShiftId = shiftIds?.[0] ?? created;
  if (search.length > 0 && search.length <= 100 && savedShiftId) {
    let assignedEmployeeId = values.employee && values.employee !== "auto" ? values.employee : null;
    if (values.employee === "auto") {
      const { data: savedShift, error: savedShiftError } = await workspace.supabase.from("shifts")
        .select("employee_id")
        .eq("business_id", workspace.business.id)
        .eq("venue_id", workspace.venue.id)
        .eq("department_id", departmentId)
        .eq("id", savedShiftId)
        .maybeSingle();
      if (savedShiftError) {
        console.error("Could not verify the saved shift search context.", {
          code: savedShiftError.code, message: savedShiftError.message,
        });
      } else {
        assignedEmployeeId = savedShift?.employee_id ?? null;
      }
    }
    if (!assignedEmployeeId) {
      if (!values.employee) destination.set("q", search);
    } else {
      const { data: employee, error: employeeError } = await workspace.supabase.from("employees")
        .select("name")
        .eq("business_id", workspace.business.id)
        .eq("venue_id", workspace.venue.id)
        .eq("id", assignedEmployeeId)
        .maybeSingle();
      if (employeeError) {
        console.error("Could not verify the saved shift search context.", {
          code: employeeError.code, message: employeeError.message,
        });
      } else if (employee && matchesRosterSearch(employee.name, search)) {
        destination.set("q", search);
      }
    }
  }
  redirect(`/roster?${destination}${collapsedRosterQuery(formData)}#roster-shift-${encodeURIComponent(savedShiftId ?? "")}`);
}

export async function copyRosterWeekAction(_previous: RosterCopyState, formData: FormData): Promise<RosterCopyState> {
  const week = text(formData, "week", 11);
  const sourceWeek = text(formData, "source_week", 11);
  const venueIds = uuidList(formData, "venue_id", 1);
  const departmentIds = uuidList(formData, "department_id", 1);
  const requestIds = uuidList(formData, "request_id", 1);
  const state: RosterCopyState = {
    errors: {},
    values: { sourceWeek, requestId: requestIds?.[0] ?? "" },
  };
  if (!venueIds || venueIds.length !== 1 || !departmentIds || departmentIds.length !== 1 ||
    !requestIds || requestIds.length !== 1 || !isRosterWeek(week)) {
    console.error("Invalid roster copy context.");
    state.errors.form = "The roster context is invalid. Reload the page and try again.";
    return state;
  }
  if (!isRosterWeek(sourceWeek)) {
    state.errors.sourceWeek = "Choose a valid Monday for the source week.";
    return state;
  }
  if (sourceWeek === week) {
    state.errors.sourceWeek = "Choose a different source week.";
    return state;
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the roster workspace for copying.", { message: workspace.message });
    state.errors.form = "The selected venue is unavailable. Reload the roster and try again.";
    return state;
  }
  const { data, error } = await workspace.supabase.rpc("copy_roster_week", {
    p_business_id: workspace.business.id, p_venue_id: workspace.venue.id,
    p_department_id: departmentIds[0], p_source_week: sourceWeek,
    p_target_week: week, p_request_id: requestIds[0],
  });
  if (error) {
    console.error("Roster copy failed.", { code: error.code, message: error.message });
    state.errors.form = rosterCopyError(error.code, error.message);
    return state;
  }
  if (typeof data !== "number" || !Number.isSafeInteger(data) || data < 0) {
    console.error("Roster copy returned an invalid result.");
    state.errors.form = rosterCopyError("", "");
    return state;
  }
  redirect(`/roster?week=${encodeURIComponent(week)}&venue=${encodeURIComponent(workspace.venue.id)}&department=${encodeURIComponent(departmentIds[0])}${collapsedRosterQuery(formData)}&copied=${data}`);
}

export async function deleteShiftAction(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  const shiftIds = uuidList(formData, "shift_id", 1);
  const expectedUpdatedAt = singleFormString(formData, "expected_updated_at");
  const week = text(formData, "week", 10);
  if (!venueIds || venueIds.length !== 1 || !shiftIds || shiftIds.length !== 1 ||
    !isRosterTimestamp(expectedUpdatedAt) || !isRosterWeek(week)) {
    console.error("Invalid draft shift deletion request.");
    redirect("/roster?error=delete");
  }
  const workspace = await getWorkspace(venueIds?.[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the roster workspace for deletion.", { message: workspace.message });
    redirect("/roster?error=delete");
  }
  const filterDepartment = text(formData, "filter_department", 36);
  const destination = withBusiness(
    `/roster?week=${encodeURIComponent(week)}&venue=${encodeURIComponent(workspace.venue.id)}${filterDepartment ? `&department=${encodeURIComponent(filterDepartment)}` : ""}${collapsedRosterQuery(formData)}`,
    workspace.business.id,
  );
  const { error } = await workspace.supabase.rpc("delete_shift_if_unchanged", {
    p_shift_id: shiftIds[0], p_expected_updated_at: expectedUpdatedAt,
  });
  if (error) {
    console.error("Draft shift deletion failed.", { code: error.code, message: error.message });
    const code = error.message === "Shift changed; reload the roster" ? "delete-stale" : "delete";
    redirect(`${destination}&error=${code}`);
  }
  revalidatePath("/roster");
  redirect(`${destination}&deleted=1`);
}

export async function setShiftAcknowledgementRequirementAction(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  const departmentIds = uuidList(formData, "department_id", 1);
  const shiftIds = uuidList(formData, "shift_id", 1);
  const week = text(formData, "week", 10);
  const required = text(formData, "required", 5);
  const filterDepartment = text(formData, "filter_department", 36);
  if (!venueIds || venueIds.length !== 1 || !departmentIds || departmentIds.length !== 1 ||
    !shiftIds || shiftIds.length !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(week) ||
    !["true", "false"].includes(required)) {
    console.error("Invalid shift acknowledgement requirement request.");
    redirect("/roster?error=acknowledgement");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the roster workspace for acknowledgement requirements.", { message: workspace.message });
    redirect("/roster?error=acknowledgement");
  }
  const destination = `/roster?week=${encodeURIComponent(week)}&venue=${encodeURIComponent(workspace.venue.id)}${filterDepartment ? `&department=${encodeURIComponent(filterDepartment)}` : ""}${collapsedRosterQuery(formData)}`;
  if (getWeekStart(week, workspace.venue.timezone) !== week) {
    console.error("Invalid roster week for an acknowledgement requirement.");
    redirect(`${destination}&error=acknowledgement`);
  }
  const { error } = await workspace.supabase.rpc("set_shift_acknowledgement_requirement", {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_department_id: departmentIds[0],
    p_shift_id: shiftIds[0],
    p_required: required === "true",
  });
  if (error) {
    console.error("Could not update the shift acknowledgement requirement.", { code: error.code, message: error.message });
    redirect(`${destination}&error=acknowledgement`);
  }
  revalidatePath("/roster");
  redirect(`${destination}&ack_requirement=updated`);
}

export async function publishRosterAction(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  const workspace = await getWorkspace(venueIds?.[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the roster workspace for publication.", { message: workspace.message });
    redirect("/roster?error=publish");
  }
  if (!venueIds || venueIds.length !== 1) redirect("/roster?error=publish");

  const departmentId = text(formData, "department_id", 36);
  const week = text(formData, "week", 10);
  if (!departmentId || !/^\d{4}-\d{2}-\d{2}$/.test(week)) redirect("/roster");

  const { data, error } = await workspace.supabase.rpc("publish_roster", {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_department_id: departmentId,
    p_week_start: week,
  });
  const destination = `/roster?week=${encodeURIComponent(week)}&venue=${encodeURIComponent(workspace.venue.id)}&department=${encodeURIComponent(departmentId)}${collapsedRosterQuery(formData)}`;
  if (error) {
    console.error("Roster publication failed.", { code: error.code, message: error.message });
    const code = error.message === "Roster has unavailable employees" ? "publish-unavailable"
      : error.message === "Roster has overlapping shifts" ? "publish-overlap"
        : error.message === "Roster has shifts longer than 24 hours" ? "publish-duration"
          : error.message === "Roster changed while publishing; please try again" ? "publish-busy"
            : error.message === "Assign or remove the acknowledgement requirement before publication" ? "publish-acknowledgement"
            : error.message === "Roster approval is required" ? "review-settings"
            : "publish";
    redirect(`${destination}&error=${code}`);
  }
  if (typeof data !== "number" || !Number.isInteger(data) || data < 0) {
    console.error("Roster publication returned an invalid result.");
    redirect(`${destination}&error=publish-unknown`);
  }
  redirect(`${destination}&published=${data === 0 ? "none" : "1"}`);
}

function rosterReviewContext(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  const departmentIds = uuidList(formData, "department_id", 1);
  const requestIds = uuidList(formData, "request_id", 1);
  const weeks = formData.getAll("week");
  if (venueIds?.length !== 1 || departmentIds?.length !== 1 || requestIds?.length !== 1 ||
    weeks.length !== 1 || typeof weeks[0] !== "string" || !isRosterWeek(weeks[0])) return null;
  return { venueId: venueIds[0], departmentId: departmentIds[0], requestId: requestIds[0], week: weeks[0] };
}

export async function submitRosterReviewAction(formData: FormData) {
  const context = rosterReviewContext(formData);
  if (!context) {
    console.error("Invalid roster review submission.");
    redirect("/roster?error=review");
  }
  const workspace = await getWorkspace(context.venueId, businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the roster review workspace.", { message: workspace.message });
    redirect("/roster?error=review");
  }
  const query = new URLSearchParams({
    week: context.week, venue: workspace.venue.id, department: context.departmentId,
  });
  const destination = withBusiness(`/roster?${query}${collapsedRosterQuery(formData)}`, workspace.business.id);
  const { data, error } = await workspace.supabase.rpc("submit_roster_review", {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_department_id: context.departmentId,
    p_week_start: context.week,
    p_request_id: context.requestId,
  });
  if (error) {
    console.error("Roster review submission failed.", { code: error.code, message: error.message });
    redirect(`${destination}&error=${rosterReviewFailureCode(error.message)}`);
  }
  if (typeof data !== "string" || !parseBusinessId(data)) {
    console.error("Roster review submission returned an invalid result.");
    redirect(`${destination}&error=review-unknown`);
  }
  revalidatePath("/roster");
  redirect(`${destination}&review=submitted#review-${data}`);
}

export async function decideRosterReviewAction(formData: FormData) {
  const context = rosterReviewContext(formData);
  const reviewIds = uuidList(formData, "review_id", 1);
  const decisions = formData.getAll("decision");
  const reasons = formData.getAll("reason");
  const decision = decisions.length === 1 ? decisions[0] : null;
  const reason = reasons.length === 0 ? "" : reasons.length === 1 && typeof reasons[0] === "string"
    ? reasons[0].trim() : null;
  if (!context || reviewIds?.length !== 1 ||
    (decision !== "approved" && decision !== "rejected" && decision !== "withdrawn")) {
    console.error("Invalid roster review decision submitted.");
    redirect("/roster?error=review-reason");
  }
  const workspace = await getWorkspace(context.venueId, businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the roster review decision workspace.", { message: workspace.message });
    redirect("/roster?error=review");
  }
  const query = new URLSearchParams({
    week: context.week, venue: workspace.venue.id, department: context.departmentId,
  });
  const destination = withBusiness(`/roster?${query}${collapsedRosterQuery(formData)}`, workspace.business.id);
  if (reason === null || reason.length > 500 || (decision === "rejected" && !reason)) {
    console.error("Invalid roster review rejection reason.");
    redirect(`${destination}&error=review-reason#review-${reviewIds[0]}`);
  }
  const lookup = await workspace.supabase.from("roster_review_requests").select("id")
    .eq("id", reviewIds[0]).eq("business_id", workspace.business.id)
    .eq("venue_id", workspace.venue.id).eq("department_id", context.departmentId)
    .eq("week_start", context.week).maybeSingle();
  if (lookup.error || !lookup.data) {
    console.error("Could not find the roster review in the selected scope.", {
      code: lookup.error?.code, message: lookup.error?.message ?? "Review not visible in this scope.",
    });
    redirect(`${destination}&error=review-permission`);
  }
  const { data, error } = await workspace.supabase.rpc("decide_roster_review", {
    p_review_id: reviewIds[0], p_decision: decision, p_request_id: context.requestId,
    p_reason: reason || null,
  });
  if (error) {
    console.error("Roster review decision failed.", { code: error.code, message: error.message });
    redirect(`${destination}&error=${rosterReviewFailureCode(error.message)}#review-${reviewIds[0]}`);
  }
  if (typeof data !== "number" || !Number.isInteger(data) ||
    (decision === "approved" ? data <= 0 : data !== 0)) {
    console.error("Roster review decision returned an invalid result.");
    redirect(`${destination}&error=review-unknown#review-${reviewIds[0]}`);
  }
  revalidatePath("/roster");
  if (decision === "approved") {
    revalidatePath("/my-schedule");
    revalidatePath("/notifications");
  }
  redirect(`${destination}&review=${decision}#review-${reviewIds[0]}`);
}

export async function acknowledgeShiftAction(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  const shiftIds = uuidList(formData, "shift_id", 1);
  const week = text(formData, "week", 10);
  if (!venueIds || venueIds.length !== 1 || !shiftIds || shiftIds.length !== 1 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(week)) {
    console.error("Invalid shift acknowledgement request.");
    redirect("/my-schedule?error=acknowledgement");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the schedule workspace for acknowledgement.", { message: workspace.message });
    redirect("/my-schedule?error=acknowledgement");
  }
  const destination = `/my-schedule?${new URLSearchParams({ week, venue: workspace.venue.id })}`;
  if (getWeekStart(week, workspace.venue.timezone) !== week) {
    console.error("Invalid schedule week for acknowledgement.");
    redirect(`${destination}&error=acknowledgement`);
  }
  const { data, error } = await workspace.supabase.rpc("acknowledge_shift", {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_shift_id: shiftIds[0],
  });
  if (error || typeof data !== "string" || Number.isNaN(Date.parse(data))) {
    console.error("Could not confirm shift acknowledgement.", {
      code: error?.code,
      message: error?.message ?? "The server returned an invalid acknowledgement time.",
    });
    redirect(`${destination}&error=${error ? "acknowledgement" : "ack-unknown"}`);
  }
  revalidatePath("/my-schedule");
  revalidatePath("/roster");
  redirect(`${destination}&acknowledged=1`);
}

export async function markRosterNotificationReadAction(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  const publicationIds = uuidList(formData, "publication_id", 1);
  const operation = text(formData, "operation", 10);
  if (!venueIds || venueIds.length !== 1 || !publicationIds || publicationIds.length !== 1 ||
    !["read", "open"].includes(operation)) {
    console.error("Invalid notification read request.");
    redirect("/notifications?error=read");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the notifications workspace for reading.", { message: workspace.message });
    redirect("/notifications?error=read");
  }
  const destination = `/notifications?${new URLSearchParams({ venue: workspace.venue.id })}`;
  const { data, error } = await workspace.supabase.rpc("mark_roster_notification_read", {
    p_publication_id: publicationIds[0],
  });
  const result = Array.isArray(data) && data.length === 1 ? data[0] : null;
  if (error || !result || result.venue_id !== workspace.venue.id ||
    typeof result.week_start !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(result.week_start)) {
    console.error("Could not mark roster notification read.", {
      code: error?.code,
      message: error?.message ?? "The server returned an invalid notification target.",
    });
    redirect(`${destination}&error=read`);
  }
  revalidatePath("/notifications");
  revalidatePath("/my-schedule");
  revalidatePath("/");
  if (operation === "open") {
    redirect(`/my-schedule?${new URLSearchParams({ week: result.week_start, venue: result.venue_id })}`);
  }
  redirect(`${destination}&saved=read`);
}

export async function markShiftOfferNotificationReadAction(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  const notificationIds = uuidList(formData, "notification_id", 1);
  const operation = text(formData, "operation", 10);
  if (!venueIds || venueIds.length !== 1 || !notificationIds || notificationIds.length !== 1 ||
    !["read", "open"].includes(operation)) {
    console.error("Invalid shift-offer notification request.");
    redirect("/notifications?error=read");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the notifications workspace for a shift-offer notification.", {
      message: workspace.message,
    });
    redirect("/notifications?error=read");
  }
  const destination = `/notifications?${new URLSearchParams({
    business: workspace.business.id,
    venue: workspace.venue.id,
  })}`;
  const { data, error } = await workspace.supabase.rpc("mark_shift_offer_notification_read", {
    p_notification_id: notificationIds[0],
  });
  const result = Array.isArray(data) && data.length === 1 ? data[0] : null;
  if (error || !result || result.venue_id !== workspace.venue.id ||
    typeof result.week_start !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(result.week_start)) {
    console.error("Could not mark shift-offer notification read.", {
      code: error?.code,
      message: error?.message ?? "The server returned an invalid notification target.",
    });
    redirect(`${destination}&error=read`);
  }
  revalidatePath("/notifications");
  revalidatePath("/my-schedule");
  revalidatePath("/");
  if (operation === "open") {
    redirect(`/my-schedule?${new URLSearchParams({
      business: workspace.business.id,
      week: result.week_start,
      venue: result.venue_id,
    })}#shift-offers`);
  }
  redirect(`${destination}&saved=read`);
}

async function shiftOfferRosterContext(formData: FormData, operation: string) {
  const venueIds = uuidList(formData, "venue_id", 1);
  const week = text(formData, "week", 10);
  const filterDepartment = text(formData, "filter_department", 36);
  if (!venueIds || venueIds.length !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(week) ||
    (filterDepartment && filterDepartment !== "all" && !uuidList(formData, "filter_department", 1))) {
    console.error(`Invalid shift offer ${operation} request.`);
    redirect("/roster?error=offer");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error(`Could not load the roster workspace for a shift offer ${operation}.`, { message: workspace.message });
    redirect("/roster?error=offer");
  }
  const destination = `/roster?week=${encodeURIComponent(week)}&venue=${encodeURIComponent(workspace.venue.id)}${filterDepartment ? `&department=${encodeURIComponent(filterDepartment)}` : ""}${collapsedRosterQuery(formData)}`;
  if (getWeekStart(week, workspace.venue.timezone) !== week) {
    console.error(`Invalid roster week for a shift offer ${operation}.`);
    redirect(`${destination}&error=offer#open-shifts`);
  }
  return { workspace, destination };
}

export async function sendShiftOfferAction(formData: FormData) {
  const { workspace, destination } = await shiftOfferRosterContext(formData, "send");
  const shiftIds = uuidList(formData, "shift_id", 1);
  const employeeIds = uuidList(formData, "employee_id", 200);
  const expiresAt = localDateTimeAsUtc(text(formData, "expires_at", 16), workspace.venue.timezone);
  if (!shiftIds || shiftIds.length !== 1 || !employeeIds || employeeIds.length === 0) {
    redirect(`${destination}&error=offer-audience#open-shifts`);
  }
  if (!expiresAt) redirect(`${destination}&error=offer-expiry#open-shifts`);
  const { error } = await workspace.supabase.rpc("create_shift_offer", {
    p_business_id: workspace.business.id,
    p_venue_id: workspace.venue.id,
    p_shift_id: shiftIds[0],
    p_employee_ids: [...new Set(employeeIds)],
    p_expires_at: expiresAt,
  });
  if (error) {
    console.error("Could not send the shift offer.", { code: error.code, message: error.message });
    redirect(`${destination}&error=${offerFailureCode(error.message)}#open-shifts`);
  }
  revalidatePath("/roster");
  revalidatePath("/my-schedule");
  redirect(`${destination}&offer=sent#open-shifts`);
}

export async function withdrawShiftOfferAction(formData: FormData) {
  const { workspace, destination } = await shiftOfferRosterContext(formData, "withdrawal");
  const offerIds = uuidList(formData, "offer_id", 1);
  if (!offerIds || offerIds.length !== 1) redirect(`${destination}&error=offer#open-shifts`);
  const { error } = await workspace.supabase.rpc("withdraw_shift_offer", { p_offer_id: offerIds[0] });
  if (error) {
    console.error("Could not withdraw the shift offer.", { code: error.code, message: error.message });
    redirect(`${destination}&error=${offerFailureCode(error.message)}#open-shifts`);
  }
  revalidatePath("/roster");
  revalidatePath("/my-schedule");
  redirect(`${destination}&offer=withdrawn#open-shifts`);
}

export async function confirmShiftOfferClaimAction(formData: FormData) {
  const { workspace, destination } = await shiftOfferRosterContext(formData, "confirmation");
  const offerIds = uuidList(formData, "offer_id", 1);
  const employeeIds = uuidList(formData, "employee_id", 1);
  if (!offerIds || offerIds.length !== 1 || !employeeIds || employeeIds.length !== 1) {
    redirect(`${destination}&error=offer#open-shifts`);
  }
  const { data, error } = await workspace.supabase.rpc("confirm_shift_offer_claim", {
    p_offer_id: offerIds[0],
    p_employee_id: employeeIds[0],
  });
  if (error || (data !== "confirmed" && data !== "unavailable")) {
    console.error("Could not confirm the shift claim.", {
      code: error?.code,
      message: error?.message ?? "The server returned an invalid confirmation result.",
    });
    redirect(`${destination}&error=${error ? offerFailureCode(error.message) : "offer-unknown"}#open-shifts`);
  }
  revalidatePath("/roster");
  revalidatePath("/my-schedule");
  redirect(`${destination}&${data === "confirmed" ? "offer=confirmed" : "error=offer-claim-unavailable"}#open-shifts`);
}

export async function respondShiftOfferAction(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  const offerIds = uuidList(formData, "offer_id", 1);
  const week = text(formData, "week", 10);
  const response = text(formData, "response", 7);
  if (!venueIds || venueIds.length !== 1 || !offerIds || offerIds.length !== 1 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(week) || !["accept", "decline"].includes(response)) {
    console.error("Invalid shift offer response request.");
    redirect("/my-schedule?error=offer");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the schedule workspace for a shift offer response.", { message: workspace.message });
    redirect("/my-schedule?error=offer");
  }
  const destination = `/my-schedule?${new URLSearchParams({ week, venue: workspace.venue.id })}`;
  const { data, error } = await workspace.supabase.rpc("respond_shift_offer", {
    p_offer_id: offerIds[0],
    p_response: response,
  });
  if (error || typeof data !== "string" || Number.isNaN(Date.parse(data))) {
    console.error("Could not record the shift offer response.", {
      code: error?.code,
      message: error?.message ?? "The server returned an invalid response time.",
    });
    redirect(`${destination}&error=${error ? responseFailureCode(error.message) : "offer-unknown"}#shift-offers`);
  }
  revalidatePath("/my-schedule");
  revalidatePath("/roster");
  redirect(`${destination}&offer=${response === "accept" ? "accepted" : "declined"}#shift-offers`);
}

async function swapActionWorkspace(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  if (!venueIds || venueIds.length !== 1) {
    console.error("Invalid shift swap venue.");
    redirect("/shift-swaps?error=invalid");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the shift swap workspace.", { message: workspace.message });
    redirect("/shift-swaps?error=permission");
  }
  const destination = `/shift-swaps?${new URLSearchParams({
    business: workspace.business.id, venue: workspace.venue.id,
  })}`;
  return { workspace, destination };
}

function revalidateSwapPaths() {
  revalidatePath("/shift-swaps");
  revalidatePath("/my-schedule");
  revalidatePath("/roster");
  revalidatePath("/notifications");
  revalidatePath("/");
}

export async function submitShiftSwapAction(formData: FormData) {
  const { workspace, destination } = await swapActionWorkspace(formData);
  const operation = formData.get("operation");
  if (typeof operation !== "string" || ![
    "request", "propose", "decline-request", "confirm", "decline-proposal", "withdraw", "approve", "reject",
  ].includes(operation)) {
    console.error("Invalid shift swap operation.");
    redirect(`${destination}&error=invalid`);
  }

  if (operation === "request") {
    const shiftIds = uuidList(formData, "shift_id", 1);
    const employeeIds = uuidList(formData, "employee_id", 1);
    if (!shiftIds || shiftIds.length !== 1 || !employeeIds || employeeIds.length !== 1) {
      console.error("Invalid shift swap request selection.");
      redirect(`${destination}&error=selection#request-swap`);
    }
    const { data, error } = await workspace.supabase.rpc("request_shift_swap", {
      p_business_id: workspace.business.id, p_venue_id: workspace.venue.id,
      p_shift_id: shiftIds[0], p_recipient_employee_id: employeeIds[0],
    });
    if (error || !isSwapUuid(data)) {
      console.error("Could not request the shift swap.", {
        code: error?.code, message: error?.message ?? "The server returned an invalid swap identifier.",
      });
      redirect(`${destination}&error=${error ? swapFailureCode(error.message) : "unknown"}#request-swap`);
    }
    revalidateSwapPaths();
    redirect(`${destination}&saved=requested#swap-${data}`);
  }

  const swapIds = uuidList(formData, "swap_id", 1);
  if (!swapIds || swapIds.length !== 1) {
    console.error("Invalid shift swap identifier.");
    redirect(`${destination}&error=invalid`);
  }
  const swapId = swapIds[0];
  const { data: visibleSwap, error: lookupError } = await workspace.supabase.rpc("list_shift_swaps", {
    p_business_id: workspace.business.id, p_venue_id: workspace.venue.id,
  }).eq("swap_id", swapId).maybeSingle();
  if (lookupError || !visibleSwap) {
    console.error("Could not find the shift swap in the selected workspace.", {
      code: lookupError?.code, message: lookupError?.message ?? "Swap unavailable in this workspace.",
    });
    redirect(`${destination}&error=permission#swap-${swapId}`);
  }

  let result: { data: unknown; error: { code?: string; message: string } | null };
  switch (operation) {
    case "propose": {
      const shiftIds = uuidList(formData, "shift_id", 1);
      if (!shiftIds || shiftIds.length !== 1) {
        console.error("Invalid reciprocal shift selection.");
        redirect(`${destination}&error=selection#swap-${swapId}`);
      }
      result = await workspace.supabase.rpc("respond_shift_swap", {
        p_swap_id: swapId, p_response: "propose", p_recipient_shift_id: shiftIds[0],
      });
      break;
    }
    case "decline-request":
      result = await workspace.supabase.rpc("respond_shift_swap", {
        p_swap_id: swapId, p_response: "decline", p_recipient_shift_id: null,
      });
      break;
    case "confirm":
    case "decline-proposal":
      result = await workspace.supabase.rpc("confirm_shift_swap", {
        p_swap_id: swapId, p_response: operation === "confirm" ? "confirm" : "decline",
      });
      break;
    case "withdraw":
      result = await workspace.supabase.rpc("withdraw_shift_swap", { p_swap_id: swapId });
      break;
    case "approve":
    case "reject": {
      const reasons = formData.getAll("reason");
      const reason = reasons.length === 1 && typeof reasons[0] === "string" ? reasons[0].trim() : "";
      if (operation === "reject" && (reason.length < 1 || reason.length > 500)) {
        console.error("Invalid shift swap rejection reason.");
        redirect(`${destination}&error=reason#swap-${swapId}`);
      }
      result = await workspace.supabase.rpc("review_shift_swap", {
        p_swap_id: swapId, p_decision: operation, p_reason: operation === "reject" ? reason : null,
      });
      break;
    }
    default:
      console.error("Unsupported shift swap operation.");
      redirect(`${destination}&error=invalid`);
  }
  if (result.error) {
    console.error("Could not update the shift swap.", {
      code: result.error.code, message: result.error.message,
    });
    redirect(`${destination}&error=${swapFailureCode(result.error.message)}#swap-${swapId}`);
  }
  revalidateSwapPaths();
  const saved = operation === "decline-request" || operation === "decline-proposal" ? "declined"
    : operation === "propose" ? "proposed" : operation === "confirm" ? "confirmed"
      : operation === "approve" ? "approved" : operation === "reject" ? "rejected" : "withdrawn";
  redirect(`${destination}&saved=${saved}#swap-${swapId}`);
}

export async function markShiftSwapNotificationReadAction(formData: FormData) {
  const venueIds = uuidList(formData, "venue_id", 1);
  const notificationIds = uuidList(formData, "notification_id", 1);
  const operation = formData.get("operation");
  if (!venueIds || venueIds.length !== 1 || !notificationIds || notificationIds.length !== 1 ||
    (operation !== "read" && operation !== "open")) {
    console.error("Invalid shift swap notification request.");
    redirect("/notifications?error=read");
  }
  const workspace = await getWorkspace(venueIds[0], businessContext(formData));
  if (workspace.status === "anonymous") redirect("/login?message=session-ended");
  if (workspace.status === "needs_setup") redirect("/setup");
  if (workspace.status === "error") {
    console.error("Could not load the shift swap notification workspace.", { message: workspace.message });
    redirect("/notifications?error=read");
  }
  const destination = `/notifications?${new URLSearchParams({
    business: workspace.business.id, venue: workspace.venue.id,
  })}`;
  const { data: visibleNotice, error: lookupError } = await workspace.supabase.rpc("list_shift_swap_notifications", {
    p_business_id: workspace.business.id, p_venue_id: workspace.venue.id,
  }).eq("notification_id", notificationIds[0]).maybeSingle();
  if (lookupError || !visibleNotice) {
    console.error("Could not find the swap notification in the selected workspace.", {
      code: lookupError?.code, message: lookupError?.message ?? "Notification unavailable in this workspace.",
    });
    redirect(`${destination}&error=read`);
  }
  const { data, error } = await workspace.supabase.rpc("mark_shift_swap_notification_read", {
    p_notification_id: notificationIds[0],
  });
  const result = Array.isArray(data) && data.length === 1 ? data[0] : null;
  if (error || !result || result.business_id !== workspace.business.id ||
    result.venue_id !== workspace.venue.id || !isSwapUuid(result.swap_id)) {
    console.error("Could not mark the shift swap notification read.", {
      code: error?.code, message: error?.message ?? "The server returned an invalid notification target.",
    });
    redirect(`${destination}&error=read`);
  }
  revalidateSwapPaths();
  if (operation === "open") {
    redirect(`/shift-swaps?${new URLSearchParams({
      business: workspace.business.id, venue: workspace.venue.id,
    })}#swap-${result.swap_id}`);
  }
  redirect(`${destination}&saved=read`);
}
