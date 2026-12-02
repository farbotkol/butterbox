# Butterbox — User Guide

**Audience:** Australian café and restaurant owners, venue managers, employees and payroll administrators.  
**Status:** Living guide for functionality verified in the Main Roadmap branch; not a promise of production availability.  
**Product:** Butterbox Systems — *Less admin. More good days.*
**Guide version:** 1.17 — reviewed 2026-12-02 (shared roster views; other sections retain their earlier review dates).

> This guide is a functional overview, not a substitute for award interpretation, payroll/legal advice or a final production user acceptance walkthrough. Screen names and availability may change as the product evolves. Some features depend on role, venue and department permissions.

**Find a task:** [Accounts and business access](#accounts-and-business-access) |
[People and availability](#people-and-availability) |
[Rostering](#rostering) | [Open shifts and swaps](#open-shifts-and-swaps) |
[Attendance](#attendance) | [Timesheets and payroll](#timesheets-and-payroll-preparation) |
[Hours and labour](#hours-and-labour--owners) |
[Overtime and exceptions](#overtime-and-exceptions--managers) |
[Demo data in approved development workspaces](#demo-data-in-approved-development-workspaces) |
[Internal showcase](#internal-synthetic-showcase) | [Troubleshooting](#troubleshooting)

## Internal synthetic showcase

This is a **synthetic internal evaluation**, not a live customer workspace.
An authorized operator must prepare the separately verified showcase using the
[operator procedure](../README.md#isolated-local-synthetic-showcase). Do not
use this pre-provisioned showcase to create a sample business or enter real names,
contact details, attendance or payroll information. The local review app is
`http://127.0.0.1:3137`. The operator can also supply a separate temporary
HTTPS link to the internet-accessible preview.

- Use only the scoped review account supplied privately by the operator.
  The private account inventory is not a public user guide or shared attachment.
  Existing password login works; public signup is disabled. There are
  14 fictional FOH/BOH staff, including department managers, plus the owner
  and a separate outside-business control owner.
- The public preview is reachable on the internet, not a private network or
  public marketing launch. Anyone with the link can reach the sign-in page;
  workspace access requires a provisioned account. Share credentials privately.
  It depends on the operator's computer, isolated backend and encrypted tunnel
  remaining online. Public and local reviews use the same synthetic data, so
  changes made by one reviewer are visible to other reviewers.
- In the public preview, sign-up, password changes and recovery, email
  invitations, and offline attendance claims/reopening are unavailable.
  Online clocking is shown, but an internet-accessible clock mutation was not
  independently acceptance-tested. Ask the operator for access.
- An operator may designate an internal test-only owner address during isolated
  showcase preparation. Even if that address matches a login in another
  workspace, the showcase account is separate and has its own generated
  password. Its local browser session is separate from the ordinary workspace
  session. This exception is not for real staff or customer contact details.
- Confirm **SIMULATION ONLY** appears before reviewing. It identifies
  fictional data, not stronger permissions. Managers retain their assigned
  department scope; employees remain limited to their own supported workflows.
  Owners alone can access **Hours and labour** and the generic payroll CSV.
- The fixture includes current/prior venue-local roster weeks, availability,
  open shifts, recorded breaks, a correction and approved/finalised time.
  Ask the operator for the seeded dates rather than assuming a fixed week.
  Original clock events remain preserved alongside the correction.
- Any **Download payroll CSV** result has a `SIMULATION_ONLY-` filename and
  **SIMULATION ONLY - NOT FOR PAYROLL** on every row. It is an approved-hours
  sample, not a wage/award calculation, payslip or provider submission. Never
  import it into live payroll. The operator's private CSV snapshot has the
  same restriction.
- External notifications and live payroll are unavailable. Do not invite
  real workers or treat local captured mail as external delivery.
- Sign out when finished. Ask the operator to stop the app before a reset;
  reset discards review database edits and replaces the fictional fixture.
  Reseeding generates new account passwords; ask the operator for the updated
  credentials. It does not convert a demo into a real customer business.

- Before a formal owner review, the operator runs the README *Repeatable
  acceptance checklist* (isolation, reset, reseed, data/tenant checks and core
  browser journeys). Ask whether it passed on the current version; if any step
  failed, the showcase should not be presented. The most recent run (3 November
  2026, version `dfaf495`) passed every step; the showcase was reseeded, so
  reviewers need the newly issued private passwords. The owner accepted the
  internal delivery milestone; individual features and production use have
  not been separately approved.

This environment does not imply final branding approval, durable hosted
reviewer access, production readiness or legal/payroll compliance.

### Guided owner and payroll-preparation review

These are repeatable **read-only baseline walkthroughs** of the real app.
Sign out between roles or use separate browser profiles. The operator supplies
the owner/manager/employee credentials privately and the two seeded weeks from
the current fixture inventory: the roster week and the previous approved-time
week. Dates move when fixtures are reseeded; never assume a hard-coded date.
Leave forms unsubmitted unless deliberately running a separate synthetic
experiment, then have the operator reset before the next baseline review.

1. Sign in with the review **owner**. Confirm the simulation notice and
   **Get your first roster ready** checklist. Inspect the Business, Venue,
   Staff, Shift and Publish steps. Setup is already provisioned:
   `/setup` returns this existing account to its dashboard. This walkthrough
   does not register a new customer or demonstrate demo-to-paid conversion.
2. Use **Departments & roles** under **Venue Management** in **Main navigation**.
   On **Departments and roles**, review FOH and BOH. Then open **People** and
   inspect the 14 **Employee profiles**, qualifications and department links.
   Do not send invitations.
   The fictional profiles have no verified award classification/pay rules.
3. Open **Rostering**. Use **Previous week**/**Next week**, or the seeded-week
   URL supplied by the operator, to open the roster week. With a single
   department selected, inspect **Publication history**. Choose **Department:
   All departments**, then **Apply filter** to see both departments and the
   two **Open shifts**. A single-department view shows only its one open shift.
   **Offer shift** is a real action, not an already-sent offer; do not submit
   it in this baseline. Unassigned shifts alone do not create employee offers.
4. Open **Timesheet review**. In **Week containing date**, enter the
   approved-time week and choose **Apply filters**. Inspect the **Payroll
   period**, which is already **Finalised**, and expand **Finalised payroll
   records (14)**. Review recorded breaks, approvals and source identifiers.
   These are existing approved fixtures, not a demonstration of newly approving
   a current week. Finalised time cannot change without an authorized reopen.
5. In **Generic payroll CSV**, expand **Payroll export history (1)** and
   choose **Download payroll CSV**. The baseline batch is already prepared;
   do not reopen the period or create a replacement. Confirm the
   `SIMULATION_ONLY-` filename and the notice on every row; never send it to
   live payroll. The [timesheet instructions](#timesheets-and-payroll-preparation)
   explain actual approval, preparation and reconciliation controls separately.
6. Open **Clock in / out** and review **Attendance correction history**.
   The owner-attributed fictional correction preserves its original event.
   The owner has no linked employee clock profile in this fixture; use the
   employee account for the self-service clock controls. Sign out.

### Guided FOH or BOH manager review

On phones, owners and managers can reach **Today**, **Roster** and **Time**
directly from the bottom navigation. Choose **More** for the remaining
role-appropriate destinations. At tablet widths the sidebar becomes an
icon-only rail; link names remain available to assistive technology.

1. Sign in as the corresponding department manager. Open **People**: there
   are seven fictional staff in that department, not all 14.
2. Open **Rostering** at the supplied roster week. Review the department's
   one **Open shifts** vacancy. Do not submit **Offer shift** in the baseline.
3. Open **Timesheet review**, choose the approved-time week and **Apply
   filters**. Review the seven department groups and their **Approved**
   decisions. The manager's own time was decided by the owner, not self-approved.
   The period is already finalised, so **Approve time** is unavailable.
4. There is no **Download payroll CSV** or **Reopen payroll period** control
   for these department managers. Manually opening a sample download URL is
   also denied; guessing a URL never grants access. The owner-only **Hours
   and labour** report is likewise unavailable. Sign out before changing roles.

### Guided employee mobile review

1. At a narrow mobile viewport, sign in with the supplied employee account.
   The bottom navigation provides **Today**, **Clock**, **Schedule**, **Inbox**
   and **Me**. Choose **Schedule** to open **My schedule**. Choose **Me** for
   **My availability**, **Rostering**, **Announcements** and **Help**.
   Open the supplied roster week and review **Next shift** and **Weekly
   schedule**. If the fixture is old, there may be no upcoming shift even
   though the selected historical week contains a published shift.
2. Open **Availability** and review **Recurring availability**. Do not save
   changes in the baseline. Open **Clock in / out**: **Clock in** is a real
   control, but leave it unsubmitted to keep the baseline unchanged.
3. Choose **View your attendance history**. **Your attendance history**
   contains this employee's four original clock/break events, not the team's
   records. The request-correction workflow does not silently rewrite history.
4. **Timesheet review** is not in this employee's navigation. Opening that
   page directly returns to the dashboard with a permission error; a sample
   payroll download is denied. Sign out when finished.

These journeys have targeted production-browser checks, including actual login,
navigation, mobile schedule accessibility and negative permissions. They do
not execute fresh customer onboarding, a new offer/clock/approval or a provider
submission. Those existing operational workflows have separate feature evidence;
hosted access, external notifications, live payroll, approved branding,
Award Central and production/legal acceptance are not implied.

## Getting started — owners

1. Register and verify your account, then sign in.
2. Use the initial business setup to create your business and first venue. Supply the venue's name, address and timezone. If setup is interrupted, resume the saved setup.
3. Open the organisation/settings areas to set the venue's location/geofence, create or seed **Front of House (FOH)** and **Back of House (BOH)** departments, and configure job roles.
4. Invite employees and managers by email; use the appropriate business, venue and department scopes. Invited staff complete their own account registration.
5. Add employee profiles, associate eligible job roles and departments, and review employee availability before scheduling.
6. Create draft shifts in the weekly roster, check conflicts and publish when ready. A venue can use direct publication or an approval-based publication workflow.

The owner-only **Get your first roster ready** checklist appears while any of its
five steps is incomplete. It uses the active business's server-verified progress,
so switching businesses shows that business's own checklist. Once all five
steps are complete, the entire section, including its counter and help link,
disappears. If a later operational change makes a step incomplete again, the
checklist reappears. If progress cannot be loaded, the dashboard reports an
error instead of treating missing data as completion.

**Permissions:** Owners can manage the business; general managers and FOH/BOH managers have scoped responsibilities. Employees can access their own supported self-service functionality. A manager must not assume that access to one department permits access to another. Accounts with multiple business memberships can switch the active business; each request is independently authorized.

### Accounts and business access

- In the optional public showcase preview, use an operator-provided review
  account. Registration, password changes and recovery are unavailable there;
  contact the operator if you cannot sign in.
- **Create account** opens registration (`/signup`); enter your email and a
  password of at least ten characters, then complete email verification.
  **Sign in** (`/login`) uses **Email address** and **Password**. Invalid
  credentials deliberately do not identify whether an account exists.
- The sign-in, registration and app navigation show the Butterbox Coastal Wave
  logo. The sign-in pages also show decorative coastal artwork, which screen
  readers skip; on phones the form appears before the short artwork band.
  Browsers and home-screen shortcuts use the matching Butterbox icon. The look
  follows an owner-approved design direction, and the final logo artwork is
  still awaiting owner review.
- Use **Forgot password?**, then **Send reset link** (`/forgot-password`).
  Follow the account-service email and choose **Update password** on
  `/reset-password`. An expired/invalid link requires a new reset request;
  after a completed reset, sign in with the new password.
- **Sign out** ends access, including session synchronization across tabs.
  If a session ends, sign in again before retrying an operation. Check the
  recorded outcome before resubmitting an uncertain clock, approval or export.
- With more than one membership, use **Switch business**, then **Open** on
  **Choose a business** (`/choose-business`). A page/form opened for another
  business stays attached to that business; switching does not authorize it
  for the new selection. Switching clears the previous venue context and opens
  the selected business's default workspace; each request still checks current
  membership. If access was revoked, choose an available business rather than
  changing URL IDs.
- First-time owners use `/setup`: complete business/venue name, address and
  **Venue timezone**, then **Create workspace**. **Save progress** retains
  an incomplete setup. **Add a sample team** is available only in an explicitly
  approved, isolated development deployment. In other environments it is
  disabled with an explanation and the workspace starts without sample staff or
  shifts. See [Demo data in approved development workspaces](#demo-data-in-approved-development-workspaces).

Registration, password and staff-invitation emails are account-service messages
and depend on the deployment's configured mail service. They do not mean optional
roster/attendance email, SMS, push or WhatsApp channels are live.

### Demo data in approved development workspaces

This owner-only operation is for a development workspace on a dedicated,
isolated Supabase project that an operator has verified and explicitly
approved. A page URL or deployment name is not proof of isolation. In every
unapproved, unidentified or production environment, **Add a sample team** is
disabled during setup and the **Demo Data** page reports that loading is
disabled. Do not attempt to bypass these controls; ask the deployment operator
to verify and configure the isolated project first. See the
[operator activation steps](../README.md#operator-activation-gated-workspace-demo-data).
The currently hosted development app is not activated until this verification
has been completed.

After setup, a workspace owner can open **Demo Data** in **Venue Management**
or follow the **Demo Data** link from **Venue settings**. Other roles do not
see this navigation item and cannot use its page or server action. Select the
venue, review the **SIMULATION ONLY** notice, confirm the checkbox and choose
**Load Demo Data**. The form announces when the load is in progress. It does
not create anything merely by opening or viewing the page.

The loader adds clearly tagged fictional FOH/BOH departments and employees,
availability, published roster examples, completed sample attendance with an
attributed correction, and separately stored payroll-preparation examples.
After loading, the page displays the record counts, load time and
illustrative-hours examples. Repeating the operation is safe and does not
create duplicates. It does not delete or overwrite workspace configuration or
real records, and there is no reset control.

The selected venue must be clean: the operation refuses to load if that venue
already has employees, shifts, attendance, roster publication history or staff
invitations, if the business has a payroll integration, or if the venue uses
approval-based roster publication. Existing records remain unchanged when a
load is refused. Ask the operator to resolve any eligibility issue rather
than removing real data or changing the venue's publication settings.

Fictional employees have no login accounts or invitation addresses and cannot
be linked to an account, invited or mapped to payroll. No external messages,
payroll exports/submissions or Xero records are created. Preparation examples
are not payroll records, wage or award calculations, compliance evidence or
provider submissions. If the owner sees **Loading is disabled**, no demo
operation is available until the operator verifies and approves the deployment.

### Delegate access and select a venue

The owner-authorized public and local showcases now use this updated permissions
directory; other installations may differ until updated.

1. As an owner, open **Permissions** (`/settings/permissions`). On **Business permissions**,
   the directory shows each existing member's identity, business role and venue/department
   scope. Search by name or email; filter by **Business role**, **Venue** or
   **Department**, and choose **Sort by**. **Apply filters** shows the matching
   count; **Reset filters** returns to the complete business directory. Use
   **Help with permissions** to reopen this guidance.
2. Select **View access** (or **View** in the desktop table) for one member.
   The access summary is read-only. Choose **Edit permissions**, select the
   supported **Business role** and its required scope, and choose **Review
   change**. Compare **Current access** with **New access**, check the
   confirmation and select **Confirm and save permissions**. Refresh to check
   the persisted result. **Back to members** retains the directory filters.
   **Cancel** writes nothing; confirm **Discard changes** if you edited a field.
3. Owners have business-wide scope. General managers need a venue, while FOH
   managers, BOH managers and employees need a venue and a department within
   that venue. Existing legacy administrator or department-manager roles are
   shown as legacy and are not changed unless an owner deliberately chooses
   and saves a supported role. The business must retain at least one owner.
   If access changed while you were editing, review the refreshed current access
   before trying again. Only owners can inspect and manage this directory;
   administrator and manager access elsewhere does not grant this ability.
   Saved membership changes appear in the existing **Sensitive action audit**.
   If you change your own owner role, the dashboard confirms the save and you
   may no longer be able to open Permissions. If the page is unavailable, use
   **Try again**; after an uncertain save, inspect the current access before
   submitting another change.
4. Owner membership administration is distinct from an employee profile,
   account link and role qualification. Department managers manage permitted
   departments; an extra employee qualification does not grant management rights.
5. Use each screen's **Venue** selector and its submit button to switch between
   already provisioned venues. Venue selection never changes business membership.
   The current app has no **Add venue** page/button: additional venue
   provisioning is a backend/operator workflow, not an instruction to create a
   second business or to modify a database yourself.
6. Owners open **Venue settings** in **Venue Management**
   (`/settings/organisation`). Edit the planning week, publication mode,
   conflict rules, venue coordinates/radius, and clock location verification as
   needed, then select the single **Save changes** action at the bottom of the
   settings. It is disabled until a value changes. The page validates all
   changed settings before saving; invalid fields are identified beside their
   controls, and no setting is saved when validation fails. Coordinates must be
   valid; radius is a whole number from 1 to 10,000 metres. Clear all location
   fields together only after disabling verification. Planning-week changes
   retain their scheduled effective date and transition rules; changing
   publication mode does not publish drafts.
   If a save reports that some settings were saved before another failed, the
   message identifies the partial result. The remaining edits stay on the page;
   correct the reported problem and retry **Save changes**. Previously saved
   values are reconciled and are not written again. Unsaved edits prompt before
   leaving the page and trigger the browser's refresh warning.
7. In **Departments and roles**, owners, administrators and general managers
   can manage department details within their permitted venue. Eligible managers
   can manage roles and restrictions only within permitted departments. See
   [Departments and roles](#departments-and-roles) for the read-first workflow.

If permissions or membership change while a form is open, reload and review
the current scope. Do not treat a hidden button as the security boundary.

## For owners and venue managers

### People and availability

- Maintain staff profiles, contact and employment status. Archived staff are excluded from new assignments by default; historical shifts remain represented.
- Assign job-role eligibility and an optional primary role. Restricted assignments are validated.
- Staff maintain regular availability and can submit date-specific exceptions and leave requests. Managers can review the relevant requests.
- Use the searchable team directory within your permitted business/venue/department scope.
- Employment rule metadata retains effective-dated employment basis and award/contract references. **This alone does not calculate or certify award-compliant pay.**

#### Departments and roles

The owner-authorized public and local showcases now use this updated department
directory; other installations may differ until updated.

1. Open **Departments & roles** under **Venue Management** (`/settings/departments`). Choose **Venue**, enter
   **Search departments**, select **Status** and **Sort by**, then choose
   **Show departments**. Results and role counts include only the records
   available to your account. Change or clear the search and select **All
   statuses** to broaden your results within that scope; use the page links if
   there are more results. Choose **Department help** for this guidance.
2. Select a department to view its name, status and job roles. Details are
   read-only until an authorized owner, administrator or general manager chooses
   **Edit department details**. Enter a name and **Save department**, or
   **Cancel**; confirm **Discard changes** if prompted. **Back to departments**
   retains the directory filters. Use **Add department**, enter its name and
   **Create department** to create a department for the selected venue.
3. Use **Deactivate department** or **Reactivate department**, review the
   consequences, check the confirmation and save. Deactivation is not deletion:
   existing staff and shift history remain, but the department cannot be used for
   new staff or shifts. Reactivate it before adding or reactivating a role, or
   saving changes to a role that is still active.
4. In a department, review each role's status and effective automatic/manual
   restriction summary. Choose **Add role**, enter its name and **Create role**.
   Select a role to view its details and assignment restrictions. Choose
   **Edit role details**, **Save role** or **Cancel** for its name. Existing
   shifts retain their recorded role name. To change its status, use
   **Deactivate role** or **Reactivate role** and confirm the consequences.
   Existing shifts and qualifications are retained; inactive roles are
   unavailable for new shifts and qualifications.
5. On the selected role, **Edit automatic assignment** and **Edit manual
   assignment** control separate settings. Use **Save automatic assignment**
   or **Save manual assignment** for the setting being edited. Restricting manual
   assignment to qualified workers also restricts automatic selection, even if
   the automatic setting otherwise allows any linked worker. Qualified workers
   have that role assigned in their employee profile; automatic selection still
   checks availability, conflicts and other roster rules. Existing assignments are
   not changed.
6. If a name is already in use, access changes or another manager saves a
   conflicting edit, the change is not saved and a message is shown. Review the
   current details and re-enter your change if appropriate. After an interrupted
   connection, reload and check the record before retrying.

Owners can open **Venue settings** from the directory for planning, publication,
conflict and clock-location settings; department editors do not contain those
venue-wide controls.

#### Maintain profiles, qualifications and invitations

The optional public showcase preview does not send staff invitations. Its review
accounts are provisioned by the operator.

1. Open **People** (`/people`, heading **Your people**). Use **Search team**,
   **Venue**, **Department**, **Role (exact title or qualification)**,
   **Status** and **Sort by**, then **Filter team**. **Clear filters** resets
   the filters; use the page links for more results. Counts and records reflect
   your permitted scope, not the entire business. Choose **View profile** for a
   person; **Back to people** retains the directory context. Open
   **Help with managing people** for this guidance in the application.
2. Choose **Add person**, complete the initial profile and primary department,
   then **Add employee**. The new profile opens with a confirmation. Existing
   profiles open read-only: choose **Edit overview**, make changes and **Save
   employee**, or **Cancel** and confirm **Discard changes** if prompted.
   **Mobile number** is optional: enter an Australian number such as `0412345678`
   or an international E.164 number such as `+14155552671`; spaces, parentheses,
   hyphens and periods are accepted. Invalid formats are rejected, and an empty
   value removes the stored number. The number is visible only in the employee's
   primary-department profile scope. Storing or changing it does not verify
   ownership, record SMS consent or send a text; SMS delivery and consent/opt-out
   management are not available. A separately implemented and reviewed SMS
   feature must record explicit consent source/time, verify number ownership
   independently and enforce opt-out before any delivery is enabled.
   The compact primary action is right-aligned in the form footer on desktop and
   mobile; **Cancel** remains below the form.
   Wait while a save is pending. If a connection is interrupted, reload and
   check the directory or profile before starting a new request.
   Reload and review the current details if another person changed the profile
   or section while you were editing. Managers of additional departments may
   see a profile without being able to edit its home details.
3. In **Employment**, choose **Archive person** or **Reactivate person**,
   review the consequences and confirm the status change. Archiving is not
   deletion: historical shifts, attendance events, timesheet decisions and audit
   records remain, and archived staff are excluded from new assignments by
   default.
4. In **Roles & departments**, use **Edit departments** and **Save
   departments** for additional eligible departments, the relevant **Edit
   qualified roles** and **Save eligible roles**, or **Edit primary role** and
   **Set primary role**. Choose a replacement primary role before removing its
   qualification/department. Changing the profile job title manually can clear
   a different primary qualified role. Inactive roles are unavailable for new
   work; qualification alone does not override availability or conflicts.
5. In **Account & invitations**, choose **Manage invitation**. For an active,
   unlinked employee in an active department, enter **Invitation email** and
   **Send invitation**. The recipient verifies the email and chooses their own
   password; an existing Butterbox account joins this business with employee
   access, not inherited permissions from another business. Invitations expire
   after seven days. Use **Resend email** or **Revoke invitation** as
   appropriate; issue a new invitation after expiry. Only the intended
   authenticated recipient may accept. Delivery requires a configured email
   service, and a failed request is reported; the public showcase does not
   send invitations.
6. An owner can choose **Edit account link** and **Save account link** to link
   an eligible existing business member for self-service; this is distinct from
   an invitation. An owner can choose **Manage shared profiles** and **Link
   profiles**/**Unlink profile** after checking the identity confirmations.
   Linking affects cross-venue conflict/attendance identity checks, not
   permission scope.
7. Choose **Review employment metadata** on a profile. Supply **Effective date**,
   **Employment basis** and optional classification/award/contract references.
   Review dated history before saving a new record: future dates do not apply
   yet, and a later same-date record supersedes rather than deletes the earlier
   entry. If the record changed concurrently, refresh before saving again.
   Unknown metadata is not evidence that no employment obligations apply.

#### Maintain availability, leave and preferences

1. Open **My availability** (`/availability`, heading **Availability and leave**).
   On your linked employee profile add recurring day/time intervals and **Save
   availability**. An overnight interval belongs to the selected starting day.
   Review the explicit unavailable-week choice before saving an empty pattern.
2. Under **Date exceptions**, choose **Block dates (unavailable)** or **Request
   leave**, set **From**/**Through** and **Save date exception**. Date blocks
   and approved leave override recurring availability for whole local days;
   pending leave is visible but does not yet change availability.
3. Use **Cancel** for an active date block or pending request. Approved leave
   needs a manager: in **Team leave requests**, scoped managers can **Approve**,
   **Reject** or **Confirm cancellation**. Read the resulting status rather
   than assuming a request or cancellation was approved.
4. Under **Work preferences**, set **Preferred weekly hours (optional)** from
   0 to 168 in quarter-hour increments, select both email choices and **Save
   work preferences**. Hours are preferences, not contract limits. The saved
   email choices do not activate external notification delivery.

### Rostering

- The roster toolbar keeps the venue, department and Monday–Sunday week in view.
  On a phone, **Roster agenda** lists shifts by venue-local day; the detailed
  timetable remains available below and can be narrowed with **Schedule view**.
  Managers with access to the selected department can use **Add a shift** to
  open a draft-shift drawer for the selected day at 06:00, or Monday when
  viewing the full week. Selecting an empty timetable slot opens the same
  drawer with its date, time and (in an assigned lane) team member prefilled.
  Draft shift **Edit** controls also open the drawer. Search, shortcuts,
  reviews, copy, publication and history controls are grouped under
  **More roster tools**.
- Create, edit or copy draft shifts, including unassigned shifts. The roster checks overlaps, availability and other configured conflicts.
- The shift drawer keeps keyboard focus inside; **Escape**, **Close** and
  **Cancel** return focus to the control that opened it. Invalid input keeps
  the entered values and focuses the first error. Before a draft edit is saved,
  its version is checked; if it changed while the drawer was open, no update is
  made and the drawer asks you to reload. Successful saves retain the roster
  week, department, selected day and search when they still apply to the saved
  shift. A version check detects changes made before the save check; it cannot
  prevent a simultaneous change between that check and the database update.
- Managers can use each shift's **Shift actions** disclosure in the roster or mobile agenda to **Move or assign**, **Duplicate as draft**, or, for drafts, **Resize or edit draft**. Move/assign and duplicate use a preview before applying and offer guarded undo; **Cancel** closes the preview without saving. Published shifts can only be duplicated as drafts. Resizing opens the existing draft editor, so its save is not part of quick-change undo. The quick-change drawer keeps keyboard focus inside; **Escape** and **Cancel** return focus to the control that opened it. Drag-and-drop remains available as an alternative for moving a shift.
- Publish a roster explicitly; draft changes remain private until publication. Relevant staff receive in-app notices.
- If roster approval is enabled, a distinct authorized reviewer can approve or reject a submitted roster snapshot. Rejection requires a reason, and approval rechecks current blockers.

#### First shift: from an empty time slot to published

1. Open **Rostering** and select the department. In the detailed timetable,
   choose a day in **Schedule view** if you want a narrower view, then choose an
   empty **Add at 00:00**, **Add at 06:00**, **Add at 12:00** or **Add at 18:00**
   slot in an eligible team-member lane. A draft-shift drawer opens with the
   date, time and team member prefilled. On a phone, use **Add a shift** to open
   the drawer for the selected day at 06:00, or Monday when viewing the full
   week. The suggested end is four hours later.
2. Review **Role**, **Team member**, **Starts**, **Ends** and **Break (mins)**.
   Change **Ends** to correct the time, then choose **Save draft shift**. The
   shift remains private while it is a draft. The slot shortcuts are coarse
   six-hour intervals and are hidden where they overlap a shift already shown
   in that lane. For another start time, an open shift or an overnight shift,
   open **More roster tools**, then expand **Add shift manually** and enter the
   date and times there. If validation fails, the entered values remain and
   focus moves to the first field error; correct it and save again. **Close** or
   **Escape** exits the drawer and returns focus to the cell or link that opened
   it.
3. Check the draft block and any conflict warnings. For a further correction,
   choose the draft's **Edit** control and **Update draft shift**. If another
   manager changed the draft while the drawer was open, the save is rejected;
   reload and review the current shift before trying again. Choose
   **Publish this department** to publish directly, or follow **Submit for
   review** and the separate authorized-reviewer process when approval is
   enabled. Publishing is explicit; ordinary editing does not move or resize
   published shifts.

#### Find a team member and use optional shortcuts

1. In **Weekly roster**, open **More roster tools** and enter a name or part of a
   name in **Find team member**, then choose **Search roster**. Matching ignores
   case and is limited to the people and departments your current access
   permits. Use **Clear roster search**
   to show the permitted rows again. A search can contain up to 100 characters;
   an invalid or repeated search in a link displays an error. If no rows match,
   the roster says **No team members match this search.**
2. Search changes the display only; it does not narrow totals, open shifts,
   conflict checks, copies or publication. On a phone, assigned shifts in
   **Roster agenda** follow the search while open shifts remain visible. Review
   the full selected department before publishing. The search stays with week,
   department and collapse navigation. Saving a draft retains it with the
   roster context when the saved shift remains in that week.
3. Open **More roster tools**. **Roster keyboard shortcuts** start off. Select
   **Enable roster shortcuts** to use **Alt+Shift+Left/Right** for the
   previous/next week and **Alt+Shift+F** to focus team-member search. They
   apply when focus is in the main roster, not inside forms, text editors or
   dialogs, and pause while a quick-change preview or deletion confirmation is
   open. They do not replace the ordinary week links or browser Find. The
   selection resets on a full page
   load; turn it off if your browser, device or assistive technology uses those
   keys. These shortcuts have been tested in Chromium, not every browser.

To remove an assigned draft, an authorized manager activates its **Delete
draft shift** control, checks the team member, role and time, and chooses
**Confirm deletion** or **Cancel deletion**. Confirmed deletion is permanent
and has no deletion undo; **Undo last quick change** applies only to eligible
quick moves and duplicates. Deletion confirmation requires JavaScript. If the
shift changes before confirmation, deletion is rejected and the roster asks you
to review the current details before confirming again. If the shift is no
longer available or access has changed, reload and check the roster before
trying again.

#### Build, copy and publish a week

1. Open **Rostering** (`/roster`), select the venue, operational week and
   department. Use **Collapse**/**Expand** for department rows; filters do not
   grant access to other departments.
2. From the timetable, choose a free **Add at 00:00**, **Add at 06:00**,
   **Add at 12:00** or **Add at 18:00** slot in a team-member/day lane. The
   selected date, time and team member are prefilled in the draft-shift drawer;
   the suggested end is four hours later. Review **Role**, **Team member**, **Starts**, **Ends** and
   **Break (mins)**, then choose **Save draft shift**. These six-hour slot
   shortcuts are hidden where they overlap a shift already shown in that lane.
   Open **More roster tools** to use **Add shift manually** for another time, an
   open shift or an overnight shift. On a phone, **Roster agenda** lists shifts
   by day; use **Schedule view** to narrow the detailed timetable. To edit a
   draft, choose its edit control and **Update draft shift**. A draft is not
   employee-visible; a planned break is not a recorded paid/unpaid break.
3. Open **More roster tools**. **Copy a previous week** and **Copy into this
   week** create private editable drafts in the selected department. Review
   each new shift for current eligibility and conflicts before publication.
   This is week copying, not a
   separate named-template library.
4. Open a manager-controlled shift's **Shift actions** disclosure with
   keyboard or touch. **Move or assign** opens the destination controls for a
   day and team member (or an open shift); **Duplicate as draft** starts a
   duplicate proposal. Choose the destination and **Preview change**. Inspect
   blockers/warnings, then **Apply move** or **Create draft duplicate**.
   Published shifts can be duplicated as drafts, not moved. **Cancel** makes no
   change. **Undo last quick change** rechecks that the move or duplicate is
   still safe. To change a draft's start or end time, choose **Resize or edit
   draft** and save through the existing editor; this save is not included in
   quick-change undo. If a quick-change result is uncertain, use **Retry same
   request** or reload and inspect; do not repeatedly create new requests.
5. Resolve overlap, eligibility and blocking availability issues. Owners can
   configure **Roster conflict rules** in **Venue settings** and select **Save
   changes**; warnings and blockers differ by policy. Warnings are not
   payroll/legal clearance. Assignment and publication recheck current data.
6. For direct publication choose **Publish this department**. In approval mode,
   **Submit for review** creates an immutable submitted snapshot. In **Roster
   reviews**, a different authorized reviewer uses **Approve and publish** or
   enters a rejection reason and rejects it; the requester can **Withdraw
   review**. Changed/stale drafts require withdrawal/rejection and resubmission.
   Later-added drafts are not silently included in an earlier approval.
7. Check **Publication history** and in-app notices. Employees use **My
   schedule** (`/my-schedule`) for assigned published shifts; where required,
   use **Acknowledge shift**. Reading a notice is not shift acknowledgement.
   A changed published assignment can require a fresh acknowledgement.

**Week-start setting:** In organisation settings, an owner can set the
**Roster planning week** for each venue; the default is Monday. Changes take
effect after the current planning week, and a transition may be shorter than
seven days. Once a transition starts, wait until its scheduled date before
changing it again. In **Rostering**, use **Week**, **Day** and **Planning** to
change the view without leaving the roster workspace. **Planning** keeps the
venue, operational week, selected day and active department, collapsed-group
and team-member search filters; choose **Week** or **Day** to return with that
context. **Planning** shows shifts permitted for the current account and is
read-only: it does not add editing or publication permission. Set **Date in
planning period** and choose **Show planning period** to inspect another
period. Editing, publication, timesheets and payroll retain their existing
Monday-based operational weeks. The broader organisation-settings story
remains incomplete because notification settings and delivery are not yet
accepted.

### Open shifts and swaps

- Managers can offer available shifts; eligible staff may respond. A claim is committed transactionally to avoid double assignment.
- Staff can request shift swaps. Both participants must consent; a scoped manager reviews the request. Approval rechecks eligibility and conflicts, then updates the relevant published record/notification trail.
- An offer or swap is not final merely because a notification was received: check the actual recorded outcome.

**Open-shift sequence:** In the roster's **Open shifts**, publish an upcoming
unassigned shift before offering it. Choose eligible staff and a future **Offer
expires** time before shift start. Employees see **Claim shift** or decline in
**My schedule**. A claim expresses interest: the manager must confirm a claimant
before the shift is assigned. Competing confirmations cannot both fill it;
if a candidate is no longer available, refresh and reassess rather than
assuming assignment. Managers may withdraw an open offer.

**Suggestions for an open shift:** In the isolated development version, a manager
authorised for the department can open **Offer shift**, then **Suggested
candidates**. The rule-based list is not a generative AI model. It includes
eligible alternatives, preferring a matching active role tag, then less
scheduled time in that department during the displayed week. Ties use a stable
identifier rather than a name. Time includes breaks and draft or published
shifts that start in the week; it excludes other departments, venues and
businesses and shifts starting before the week. It is not a calculation of
worked hours, pay or award compliance.

The eligibility check considers role restrictions, availability and
overlapping work, but a missing availability pattern may be treated as
available. **No availability pattern visible** is not confirmation that the
person is available. If suggestions are unavailable, reload and reassess.
Data can change, so refresh before choosing; the server checks eligibility
again when sending and confirming. Opening suggestions sends nothing. Review
the selected staff and choose **Send offer** explicitly. An offer can include
1 to 200 eligible team members; when more than 200 are eligible, none are
selected by default. A manager must still confirm a claim. This suggestion
feature has not been deployed to the protected or public showcases.
The **Help with open shifts** link opens this guidance.

**Swap sequence:** Follow the shift-swaps link to `/shift-swaps`. The requester
chooses a colleague and **Request swap**. The recipient chooses **Choose your
shift to exchange**, then **Propose and confirm my shift**; the requester must
then **Confirm exchange**. Either can decline at the relevant step. A scoped
manager uses **Approve swap** or supplies **Reason for rejection** and **Reject
swap**. Both consent and current eligibility/conflicts are required. If a
shift changes, create a new request; a stale snapshot cannot be approved.
Both employees receive in-app outcomes; verify the resulting published shifts.

### Shift conversations

The in-app shift conversation is available in the isolated development version;
it has not been deployed to the protected or public showcases.

1. A manager with access to the department can choose **Discuss shift** on a
   published, assigned shift in **Weekly roster**. The assigned employee can
   choose **Discuss shift** on the same shift in **My schedule**. An active
   linked employee account is required to send a message. The link's accessible
   name starts with **Discuss shift** and includes the role and date; the roster
   also names the team member. This opens a conversation, not the draft editor.
2. Read **Messages**, enter up to 2,000 characters in **Message**, then choose
   **Send message**. Messages are plain text and retained in order; they cannot
   be edited or deleted. Avoid payroll and other sensitive details. If sending
   cannot be confirmed, check **Conversation history** before retrying.
3. Use **Conversation history** from the roster or schedule to reopen threads.
   The employee and managers currently authorised for the conversation's
   department can see it; other employees and managers from another department
   cannot. Revoked business access or an unlinked account removes employee
   access.
4. If a shift is reassigned, the former employee's conversation stays read-only
   for that employee and authorised managers. A replacement has a separate
   conversation and cannot see the previous employee's messages. A later
   account relink does not transfer the old account's conversation. If the
   shift's department changes, the previous department's conversation is
   read-only and the new department has a separate thread. Refresh if the
   shift, department or participant changes before sending.

There are no automatic conversation notifications, email, push, message
previews or external delivery. Check the conversation for replies. Sending a
message does not change a roster, create a shift offer or approve a swap.

### Attendance

- Employees can clock in and out and record breaks through supported workflows.
- Location verification is a configurable point-in-time check, not continuous tracking by default; exceptions and corrections have review processes.
- Where applicable, employees can view their own attendance history and correction decisions.
- Managers can review late, missing-clock and no-show signals within their
  venue and department scope; an owner must first enable monitoring.

#### Configure and review attendance alerts

1. Open **Clock in / out**, select the venue and choose **Review attendance
   alerts**. Owners can set **Monitoring** to **On**, choose a **Grace period
   (minutes)** from 0 to 240, and a **No-show threshold (minutes)** greater
   than the grace period and no more than 1,440. Select **Save monitoring
   settings**. Monitoring is off by default for each venue.
2. Check the monitoring status and latest completed scan before relying on
   the list. An overdue or unavailable scan is explicitly warned about.
   Automated scans run every minute; a clock recorded after a scan starts
   may not appear until the next completed scan.
3. In **Alert review**, inspect the assigned published shift and underlying
   attendance. Draft, unassigned and non-scheduled shifts are excluded.
   The grace period applies after shift start and end. A **No-show signal**
   means no qualifying clock-in was recorded by the threshold, not proof
   that the employee was absent. Pending offline claims are not confirmed clocks.
4. Choose **Acknowledge alert** to record that the management team has seen
   it. To close it, enter a **Resolution reason** (up to 500 characters) and
   select **Resolve alert**. Expand **Review alert history** to see automatic
   changes and attributed decisions. Owners can also inspect these in
   **Audit history**.
5. Alerts appear in managers' **Notifications**. **Mark as read** and
   **View attendance alert** affect your own notification read state, not
   another manager's. Acknowledgement is shared with the team. Repeated scans
   do not duplicate the same signal; a changed signal reopens the alert and
   creates a new current unread notice.

FOH/BOH and other scoped managers can only review their permitted departments;
employees cannot use this review workspace. Only owners change monitoring
settings. Turning monitoring off stops new detection but retains history.
Alerts do not change original clock records, approve timesheets, calculate
pay or prove award breaches. External alert delivery is not enabled.

#### Clock, review location and correct reported time

1. Open **Clock in / out** (`/attendance`), choose the right permitted
   employee/department if prompted and **Clock in**. Check **Current attendance**.
   Use **Start paid break** or **Start unpaid break**, **End break**, then
   **Clock out**. End an open break before clocking out. The page shows the
   server-recorded result, not a successful clock just because a button was pressed.
2. If location verification is enabled, permit the point-in-time location check.
   Denied, inaccurate or unavailable location can still record a clock with an
   exception. Managers inspect **Location exceptions**, then **Mark as reviewed**
   with the required review details. That review does not alter original time.
3. Employees use **Submit correction request** for a missing/incorrect clock:
   choose the event, proposed local time and reason. If a daylight-saving time
   occurs twice, choose the correct occurrence; a nonexistent local time is
   rejected. Submission does not itself change recorded attendance.
4. Managers review these requests in **Clock in / out**. Compare the recorded event
   and reported time, enter **Reason for review**, then **Approve if time already
   matches**, **Approve and apply proposed time**, or **Reject request**.
   Creating a missing session or completing an open session requires explicit
   unverified-time confirmation and checking breaks; it is not automatic approval.
5. For a finished session, open **Work time** (`/work-time`), expand **Review
   and correct attendance**, choose the event/time, enter **Reason for correction**
   and **Save correction**. Original events remain immutable; corrections and
   edit-lock decisions are attributed additions visible in history.
6. **Lock attendance edits** prevents corrections but is not approval.
   Scoped owners/admins/general managers may **Unlock attendance edits** with
   a reason. An unlock/change can invalidate prior approval. Finalised payroll
   must be reopened before attendance can change; refresh after a stale-data error.

#### Use the offline fallback safely

The optional public showcase preview does not support offline claims or
reopening. The following instructions apply to environments where the offline
fallback is available.

- While signed in and online, expand **Prepare this tab for offline reopening**,
  choose matching **Offline passphrase** values of 12 to 128 characters and
  **Prepare offline reopening**. Preparation is scoped to this tab, account
  and venue; signing out removes it. Another tab is not automatically prepared.
- If clocking fails, use **Save offline clock in**/**Save offline clock out**
  in **Offline attendance fallback**. These are unverified device-time claims,
  not confirmed server clocks, approved hours or captured breaks.
- Reconnect and use the same account to upload pending claims. Retain the device
  data until receipt is confirmed; clearing browser data can lose pending claims.
  A changed/unknown account session disables the fallback until checked online.
  If storage or JavaScript fails, note the time separately and contact a manager.
- Managers reconcile a claim with a finished event using **Match without
  changing time** or **Use claimed time as correction**, with a reason.
  Paired claims or a missing clock-out can create/complete attendance only
  through the explicit review forms; review reported breaks before approval.
  Rejected/previously linked claims must not be used to duplicate attendance.

#### Set up a QR clock kiosk

1. As a business owner, open **Clock in / out**, select the venue and choose
   **Manage kiosk devices**. Enter a device name and select **Create activation
   code**. Only an owner can create, list or revoke these devices.
2. On the venue device, use a separate guest or managed browser without an
   owner's account signed in. Scan the setup QR, or open `/kiosk` and enter
   the one-time activation code. Keep the code private; it is shown once and
   expires after 15 minutes. Activation requires a secure connection.
3. Keep the venue kiosk page open. Its device access lasts up to 30 days; create
   and activate a new device when access expires. The display is independent
   of the owner's signed-in session.
4. Staff sign in on their own phones, scan the displayed QR and confirm their
   clock. Each code works once and expires within 45 seconds; the display
   refreshes after use or expiry.
5. In **Kiosk devices**, revoke a lost or shared device immediately. Removing a
   device from its browser alone does not revoke it; an owner should also use
   **Revoke** in kiosk settings. Revocation prevents unused codes from being
   used.

A QR can be photographed or relayed before expiry, so it is not proof of
physical presence. If the venue enables location verification, a clock with
unavailable or denied location may still be recorded and queued for review.
The usual attendance screen remains available when scanning is not possible.

### Timesheets and payroll preparation

1. Review computed worked-time records and employee-submitted corrections.
2. Approve work within your department/business permissions.
3. Finalize the payroll period under the approved workflow.
4. Generate a traceable payroll export or generic CSV where supported, and retain export identifiers/history.

#### Review, approve and finalise time

1. Open **Timesheet review** (`/timesheets`, heading **Weekly timesheet review**).
   Choose **Venue**, **Week containing date** and **Employee**, then **Apply
   filters**. Weeks are Monday-based in the venue timezone; corrected session
   start determines the week. Overnight records are not split.
2. Compare **Published shifts** with **Attendance sessions** and **Inspect source
   events**. Elapsed time is clock span; worked time subtracts all recorded
   breaks; paid time subtracts only unpaid breaks. Missing/invalid clocks or
   breaks show unavailable calculations, not zero hours. Scheduled span includes
   planned break time; matching totals do not pair sessions with shifts.
3. Department managers use **Approve time** or enter **Reason for returning**
   and **Return for correction**. Only an owner may decide their own attendance;
   other managers need another authorized reviewer. Approval locks edits.
   Pending/returned/outdated entries are not approved merely because they are locked.
4. For bulk edit locks, select valid unlocked sessions, provide the reason and
   review the receipt's locked/excluded/already-locked counts. Bulk locking is
   not department approval or payroll finalisation.
5. In **Payroll period**, resolve **Outstanding exceptions**. An owner, admin
   or general manager with access to every venue department can **Finalise
   payroll period**, only after the week ends. The action covers the whole
   venue, not the current employee filter. A finalisation snapshot retains exact
   seconds even when displayed durations are rounded.
6. An authorized whole-venue reviewer can enter **Reason for reopening** and
   **Reopen payroll period** before changes. Reapprove changed entries and
   finalise again; reopening does not erase the previous snapshot or exported
   history. If period state cannot load, attendance changes fail closed.

#### Prepare CSV, reconcile exports and map employees

1. In a finalised, exception-free venue week, review **Generic payroll CSV**,
   then **Prepare payroll CSV** and the recorded batch/history. A batch contains
   only approved sessions never exported before and is **whole venue** even if
   an employee filter is selected. Its canonical records preserve source
   attendance, approval and finalisation references; this is not wage calculation.
2. Preparation, download and provider import are different events. Check the
   saved batch and **Payroll export history** before retrying; downloading or
   importing the same batch again may pay people twice. Retain batch/finalisation
   IDs and confirm any import separately in your payroll system.
3. After an exported session changes, inspect before/after records, make any
   required adjustment outside Butterbox, enter **Reconciliation reason**,
   confirm the external handling and **Record manual reconciliation**.
   Previously exported sessions are not emitted again. This records your
   acknowledgement; Butterbox does not send an adjustment.
4. Only owners/admins can manage mappings. Use **Manage payroll employee
   mapping** in the payroll-period section, or **Payroll** in the **Business**
   group of **Main navigation**, to open `/settings/payroll`. Select a
   **Payroll destination** and **Show mappings**. If needed, use **Add mapping
   destination** and enter its provider, name and account ID, never credentials.
   Destinations belong to the business; the employee list is scoped to the
   selected venue.
5. Review the mapped/missing counts. Search by name, Butterbox ID or payroll ID,
   filter **Mapping status**, or choose **Sort by**, then **Apply filters**.
   Select **View** for the intended employee to review their read-only details
   and destination. **Back to mappings** retains the directory filters.
6. Select **Edit mapping**, verify the destination and account, and enter the
   exact, case-sensitive **Payroll employee ID** and **Reason for mapping
   change**. Confirm the destination and select **Save payroll ID**. Refresh to
   check the saved value; an audit record is retained. To abandon a draft,
   select **Cancel** and, when prompted, **Discard changes**.
7. To unmap an employee, edit the mapping, clear the payroll ID, provide a
   reason, confirm both the destination and removal, and select **Confirm and
   remove mapping**. Removal blocks provider-ready records for that employee;
   historical audit and reconciliation information is retained.
8. A duplicate ID cannot be assigned to two employees at the same destination.
   On a duplicate, stale revision, permission or failed-save message, review
   the refreshed employee and destination before retrying; never guess an ID.
   If a save could not be confirmed, check the current mapping before trying
   again.
9. Mapping setup is not OAuth or a connected provider. Provider adapters remain
   unavailable until separately verified. The generic CSV contains no external
   payroll IDs; saving a destination does not alter that fact.

**QuickBooks is not a connected destination.** Intuit's Australian QuickBooks
Payroll guide documents employees entering and submitting timesheets in EH
Work. That is a QuickBooks Payroll workflow, not an import from Butterbox.
Intuit's QuickBooks Online developer reference places `TimeActivity` under the
Accounting API; it does not establish a QuickBooks Payroll timesheet import.
Intuit's separate US QuickBooks Time help documents historical time-data CSV
imports for QuickBooks Time, not compatibility with Australian QuickBooks
Payroll. Butterbox has no verified QuickBooks Payroll adapter, OAuth connection
or tested import workflow. Do not treat a QuickBooks mapping label or generic
Butterbox payroll CSV as a supported integration. See the [product discovery
record](./quickbooks-integration-discovery.md) for official sources and limits.

The owner-authorized public and local showcases now use this updated mapping
workflow; other installations may differ until updated.

**Important:** Butterbox's generic payroll records and CSV workflow do not mean Xero, MYOB, Employment Hero or QuickBooks integrations are live. Xero integration is intentionally deferred. Award Central's gross-pay interpretation is not yet independently approved for production calculations.

### Hours and labour — owners

1. Select **Hours & labour** in the **Business** navigation group. Only a business owner
   can view the page or request the report; manager, admin and employee access
   to timesheets does not confer access to this owner report.
2. Set **Week containing**, **Venue** and **Department**, then select **Apply
   filters**. Leave venue/department at **All venues**/**All departments** for
   business-wide totals. A selected department must belong to the selected
   venue; otherwise the page shows an error rather than different totals.
3. Read the summary and each venue/department card:
   - **Scheduled hours** are the full elapsed duration of assigned, scheduled,
     published shifts, without deducting planned breaks. Draft, cancelled and
     unassigned shifts are excluded.
   - **Approved worked hours** subtract all recorded breaks from effective
     clock duration and include only current approved, valid entries.
   - **Approved paid hours** add paid recorded breaks back to approved worked
     time; unpaid breaks remain excluded. Pending, returned, resubmitted,
     outdated and invalid entries are excluded and counted separately.
4. Choose **Review source timesheets** on a card to reconcile entries in the
   same venue and week. Department attribution follows the recorded session,
   not the employee's home department. Refresh the report after corrections,
   approvals or unlocks; outdated approval no longer contributes to totals.
5. Optionally enter an **Illustrative hourly rate (AUD)** from 0 to 10,000,
   with at most two decimal places. Costs multiply approved paid hours by
   that one uniform rate. Without it, the page says **Not estimated**.

The report uses Monday-based timesheet weeks in each venue's timezone, including
daylight-saving changes, independently of roster display settings. Shifts and
sessions starting inside the week are counted in full, even if they end outside
it. An empty week is explicitly identified. Duplicate or invalid filters and
unavailable/incomplete data show errors instead of a partial-success report.

**Estimates are not actual payroll.** Employee rates, awards, penalties,
overtime, minimum engagements, allowances, superannuation and tax are not
calculated. Each displayed estimate rounds once to cents, so rounded department
figures may differ from the rounded business total. The report is read-only;
it does not approve hours, export payroll or transmit data to a provider.

#### Download roster and attendance reports

The following export controls are implemented in isolated development. The
protected showcase retains its earlier report page until the owner authorizes
an update.

1. As a business owner, open **Hours & labour** and find **Download business
   reports**. Choose an **Export venue** and **Export week containing**, then
   select **Download roster CSV** or **Download attendance CSV**. Admins,
   managers and employees cannot request these exports, even if they can view
   their own rosters or timesheets.
2. Each file covers one venue's Monday-to-Monday timesheet week in that
   venue's timezone, including daylight-saving changes. The CSV identifies
   the week and its UTC start and exclusive end. A shift belongs to the week
   in which it starts, even if it ends later. An attendance session uses its
   effective clock-in, its clock-out if clock-in is missing, or its creation
   time if both are missing; the reference and basis are included in the CSV.
   The supported selection dates are 8 January 0001 to 24 December 9998.
3. Roster rows include scheduled or cancelled, published or draft, assigned
   or unassigned shifts. Attendance rows include open, incomplete, unapproved
   and approved sessions. Blank durations are not zero; `has_exceptions`
   indicates that the source has one or more flags, which can include a
   previously reviewed flag. The status reflects the time of generation.
   Review the source roster or timesheet for changes and context.
4. Files include worker names, IDs, departments and work times, which are
   personal information; handle and store them appropriately. They exclude
   contact details, captured GPS positions, payroll/provider identifiers and
   pay amounts. Cells are quoted and potentially formula-like text is prefixed
   with an apostrophe to reduce spreadsheet formula execution.
5. A file can contain at most 10,000 rows. Larger reports fail rather than
   download a truncated file; select another venue or week. A week with no
   entries produces headers only. If the desired single venue/week exceeds the
   limit, this version cannot export that complete period. Attendance exports
   for venues with substantial history can also time out below this limit;
   retry later or ask an administrator for help if generation fails.
6. Each generated dataset creates an attributed event in **Audit history**
   under **Roster and attendance CSV exports**. The `export_event_id` in
   populated rows identifies that event. The audit records the venue, week,
   report type, venue timezone, UTC period bounds and row count rather than
   the CSV contents. Generation can be recorded even if validation, a network
   problem or the browser prevents the file arriving; the event does not prove
   delivery.

These are operational reports, not a payroll export or an award calculation.
They do not approve timesheets, pay staff or send data to any external
provider. If used in a separately authorized synthetic showcase, filenames and
populated rows are labelled **SIMULATION ONLY - NOT FOR PAYROLL**.

### Import historical demand — owners

This workflow is implemented and verified in isolated development; it has
**not** been deployed to the protected public or local showcase. Only a
business owner can view or import history. It stores source records but does
not calculate a forecast or connect to a sales or booking provider.

1. Select the intended venue, open **Hours & labour** under **Business**, then
   choose **Import sales and booking history**. Check the venue and its
   timezone before importing.
2. Select **Sales amounts (AUD)** or **Bookings (guest counts)** and enter the
   non-identifying **Source system name**. Use the same name for later files
   from the same system: source names are compared without case, while source
   record IDs are case-sensitive.
3. Choose a UTF-8 CSV of at most 500,000 bytes and 1,000 data records. Use
   exactly one of these headers, in this order, without extra columns:

   ```text
   source_record_id,occurred_at,sales_amount_aud
   source_record_id,occurred_at,guest_count
   ```

   Include no customer names, phone numbers, emails or other identifying
   details, including in the source system name or record IDs. A source
   record ID must start with a letter or number, use only letters, numbers,
   `.`, `_`, `:` or `-`, and be at most 128 characters. Source names must
   also start with a letter or number. Amounts are non-negative AUD values
   with at most nine digits before and two digits after the decimal point;
   guest counts are whole numbers from 1 to 999,999.
4. Each `occurred_at` must include seconds and an explicit offset that matches
   the venue timezone at that time, for example
   `2024-01-15T12:30:00+11:00` for Sydney in summer. A daylight-saving gap or
   an incorrect seasonal offset is rejected. An ambiguous time is accepted
   only when its explicit offset identifies a valid occurrence. Convert UTC
   exports to matching venue-local offsets before upload unless the venue is
   UTC. Years 0001–9998 and up to six fractional-second digits are supported.
   If the configured venue timezone is invalid, it must be corrected before an
   import can proceed.
5. Select **Import history**. The entire file is rejected for missing or
   invalid values, extra columns or duplicate IDs; existing records are never
   overwritten. IDs are checked within the file and against earlier imports
   for that venue, history type and source name. If the result is uncertain,
   check **Import history** before retrying the same file. A source name
   change creates a different duplicate-check namespace, so use it consistently.
6. Open an import to see its source, venue timezone, import time, owner account,
   record count and original values. History is read-only and recorded in
   audit history without the individual record values. There is no supported
   correction or deletion workflow in this version; an incorrectly imported
   record remains in history and cannot be re-imported under the same ID.
   Do not rely on incorrect records. The workflow does not send records to a
   sales, booking or messaging provider.

### Overtime and exceptions — managers

1. Select **Exceptions** under **Team Management** in the main navigation. Owners, admins,
   general managers and scoped department managers can use it; employees
   cannot. Results cover only the departments you can manage in the selected
   venue, not the whole business.
2. Select a **Venue** and **Week containing**, then **Apply filters**. The week
   starts on Monday in that venue's timezone. A shift belongs to the week in
   which it starts; a session uses its effective clock-in, or its clock-out or
   creation time if clock-in is absent. Dates from 6 January 1000 through
   24 December 9998 are accepted; earlier dates are unsupported because the
   roster source view cannot reliably display them. Entries count in full even
   if they end later. Refresh after roster, attendance or approval changes.
3. **Overlapping shifts** counts affected assigned draft or published shifts,
   not pairs. A second shift can be outside your scope; its details are not
   disclosed. Select **Review source roster** to inspect the visible shift.
   If a worker's profile is no longer visible to you, the report and roster
   show **Former team member** rather than the profile name.
4. **Missing clock events** lists existing sessions without a clock-in or
   clock-out. A currently open session can be normal; a shift with no session
   at all cannot be matched or identified by this report. Select **Review
   source timesheet** for the session and its history.
5. To evaluate hours, enter your own **Optional weekly hours threshold** from
   0.01 to 1,000 hours, with at most two decimal places. Leave it blank for
   **Not evaluated**. The report compares each person's scheduled hours and
   currently approved worked hours **separately**, flagging only totals
   strictly above the threshold. Follow **Review source roster** or **Review
   source timesheets** to investigate. The threshold is a user-selected
   review aid, not a configured employment rule.

Scheduled hours are full elapsed time for published, assigned, scheduled
shifts; planned breaks are not deducted. Approved worked hours deduct all
recorded breaks and exclude incomplete, pending, returned, resubmitted and
outdated approvals. Hours across other venues or unmanaged departments are not
included, so a scoped total is not the person's business-wide total. Comparisons
use exact durations; displayed durations round to the nearest second. Invalid
filters or incomplete report loads display an error, not a partial report.

**This is not an overtime-pay or award-breach assessment.** No pay rates,
awards, penalties, statutory overtime rules or provider submissions are
calculated. Review the underlying records and obtain appropriate advice before
making employment or payroll decisions.

### Audit history

Business owners can review sensitive staffing, permission, roster, attendance and payroll changes in **Audit history**, with scoped filters and pagination. Audit records may contain personal information and should be shared only with appropriately authorized users.

Open `/settings/audit` through **Audit history**; filter by **Change category**,
**Operation**, **Actor user ID**, **From date (UTC)** and **Through date (UTC)**.
Use **Previous audit page**/**Next audit page** when available. UTC audit-date
filters differ from venue-local timesheet weeks. A failed/incomplete load is
not proof that no activity occurred.

## Announcements

Open **Announcements** (`/announcements`) in **Main navigation**.
**Help with announcements** opens this task in the Help Center.
Notices are in-app only: no email, push or external delivery is sent.
Publication does not alter rosters, cancel shifts or create legal consent.

### Publish and track — managers

1. In **New announcement**, enter **Title** (up to 120 characters) and
   **Message** (up to 4000). Messages render as plain text, not HTML.
2. Choose **Audience** and **Department**. Owners/admins may publish to the
   whole business or current venue; general managers retain their existing
   business/venue scope. Department managers may publish only to their
   permitted department. For business/venue notices, choose **No department**;
   for department notices, choose an active permitted department.
   A URL or changed form option cannot grant broader permissions.
3. Choose **Acknowledgement**: **Information only** or **Require explicit
   acknowledgement**. Check the publication confirmation, then
   **Publish announcement**. Only active staff linked to current accounts with
   audience access are recorded as recipients. Unlinked/inactive staff are
   omitted; an empty audience fails without publishing.
4. Check **Published announcements** for the actual recorded recipient and
   acknowledged/pending counts. **View receipts for [title]** opens
   **Recipient receipts**, with frozen recipient names and acknowledgement
   timestamps. Managers cannot inspect notices or receipts outside their
   current authorized publication scope. Owners can filter **Audit history**
   by **Announcement publications** or **Announcement recipients and
   acknowledgements** for attributable database changes.
5. Published content and recipient snapshots cannot be edited or withdrawn.
   New staff are not added later. If a correction is needed, publish a clearly
   identified follow-up; do not assume the original was removed.

Publication validates inputs and permission on the server. Failed submissions
keep the form content visible. For an uncertain result, inspect published
history before retrying the same request or refreshing to create a new one.
An identical retry is idempotent; changing an already-used request is rejected.
These are operational notices, not a guaranteed-delivery or read-receipt service.

### Read and acknowledge — linked staff

**My announcements** lists notices recorded for your staff account within your
current business/department access. **Notifications** shows up to five recent
announcement previews for the selected venue; **View announcement history**
opens the full currently permitted history.

- Information-only notices need no action.
- A required notice has a read-confirmation checkbox and **Acknowledge notice**.
  Check it and submit explicitly. The acknowledgement timestamp is retained,
  including after an identical retry. Opening the page alone does not acknowledge.
- Staff cannot publish, inspect other recipients or acknowledge on another
  person's behalf. Archiving an employee does not itself erase authorized
  history; revocation, account reassignment and current scope still affect access.
- If history/receipts cannot be verified, the screen shows an explicit error,
  not evidence that nobody received or acknowledged a notice. Refresh and ask
  your owner to check the linked account and permission scope.

## For employees

1. Accept your invitation, verify your account and sign in.
2. Open your own roster/schedule to see assigned shifts and publication updates.
3. Set weekly availability and enter date-specific unavailability or leave requests. Track status rather than assuming a request was approved.
4. Respond to open-shift offers or propose shift swaps if your business uses those workflows.
5. Clock in/out, record breaks, review personal attendance history and request corrections where needed. At a configured kiosk, sign in on your own phone first, scan the current code, check the venue and confirm the QR clock. If a code has expired or was used, wait for the display to refresh and scan again. End an open break in **Clock in / out** before using a QR to clock out.
6. Use the in-app notification centre for relevant outcomes and updates; read
   **Announcements** and explicitly acknowledge a required notice where appropriate.

**Notifications** (`/notifications`) contains your permitted roster updates,
open-shift offers/outcomes, swap events and recent announcement previews; scoped
managers also see attendance alerts. Opening/marking a notice read does not acknowledge a shift, consent to a
swap, confirm an open-shift claim or approve time. Use the linked task screen for
those decisions. Use **View your attendance history** from **Clock in / out** for
your own historical effective clocks and correction decisions.

**Navigation, mobile and keyboard use:** **Main navigation** groups pages into
**My Work**, **Team Management**, **Venue Management** and **Business**. Only
groups and actions relevant to your role appear. Employees can still read **Rostering** and open
**Announcements**; owners manage **Clock kiosks** and **Venue settings**.
**Help** is a separate utility beneath the groups. Hiding a link does not
grant or deny access; current server permissions still apply to every page.

On a narrow screen choose **More** (managers) or **Me** (employees) to open the
scrollable list. Choosing a page, moving focus outside navigation, or pressing
**Escape** closes it; **Escape** returns focus to the button. On
wider screens the sidebar scrolls independently when needed. The current
business and selected venue follow navigation where supported; business-wide
**Hours & labour**, **Permissions** and **Audit history** retain their own
filters rather than being silently limited to that venue. Use **Skip to main
content** and visible keyboard focus; quick roster changes have explicit
controls instead of requiring a drag gesture. Wait for loading and the actual
result. If a result is uncertain, refresh and inspect history before retrying.
No fixed response-time guarantee is implied.

The owner-authorized public and local showcases now use this navigation; other
installations may differ until updated.

External email, push, SMS and WhatsApp notifications are **planned optional channels**, not currently guaranteed live delivery. Recipient preferences and consent govern any future activation.

## Troubleshooting

| Issue | First check |
| --- | --- |
| Cannot access a venue/department | Check active business membership and assigned permission scope; ask an owner for access. |
| Cannot receive an invitation | Confirm the address and whether the invitation expired, was revoked or already accepted. |
| Shift cannot be assigned | Check active employee status, eligible department/role, availability and conflicting shifts. |
| Roster not visible to staff | Confirm that the correct draft has been published or approved, and that the employee is assigned to the venue. |
| Clocking/location fails | Check device permission and the venue's location policy; use the supported exception/correction workflow. |
| Kiosk code was used or expired | Sign in on your own phone, wait for a fresh kiosk code and scan again. If the device is unavailable or revoked, ask an owner to activate a new one or use the attendance screen. |
| Attendance alert is missing or out of date | Check venue monitoring, the latest scan, publication and assignment. Wait for the next scan after a clock; ask an operator about an overdue scan rather than assuming no exceptions exist. |
| Timesheet differs from expected | Review break facts, corrections and approval status; request a correction instead of editing finalized history. |
| Hours and labour total differs from the roster | Check publication, assignment, week/timezone and approval status. Scheduled hours include planned break time; worked/paid totals use approved recorded breaks. Use **Review source timesheets** to reconcile. |
| No SMS/WhatsApp/email alert | These channels are not yet guaranteed operational. Check the in-app notification centre. |
| Announcement missing or cannot publish | Check linked active recipient accounts and business/venue/department scope. Published notices do not add later staff; empty or forbidden audiences fail explicitly. |
| Payroll rates appear missing | The central award intelligence and external payroll adapters are not yet production-verified. |

## Data privacy and cancellation

Butterbox's agreed product direction is customer-owned export of employment records following cancellation, with a defined retrieval window and controlled deletion. **The proposed 60-day retrieval and day-90 deletion target are not yet final or activated.** Applicable legal retention and backup/recovery controls must be approved before destructive production deletion can be enabled. See [Decision Log](DECISION_LOG.md), especially DEC-001 through DEC-005.

## Features not yet generally available or accepted

- External notification channel delivery (email/push; SMS/WhatsApp additional planned options)
- Direct payroll provider adapters (including deferred Xero)
- Independent approved Award Central rule calculations
- Advanced AI rostering, forecasting and analytics. On the dashboard, the
  **Forecast demand**, **Labour optimisation** and **Compliance checks** cards
  and the **Butterbox AI Copilot** panel are labelled **Concept · not yet
  available**. They show planned capabilities only; nothing in them is
  generated, connected or checked yet.
- In an explicitly enabled, separately verified synthetic preview, open
  **Explore future concepts** on the dashboard to see fictional examples of
  AI rostering, forecasting and Award Central. Each is nonfunctional: no
  venue data is used, no recommendations or forecasts are generated, and no
  pay, entitlement or compliance determination is made. **Help with future
  concepts** opens this existing guidance. The preview is off by default and
  is not a production feature or permission to deploy.
- SaaS subscription/self-service billing and full production release readiness

## Getting help and improving this guide

Open **Help** in **Main navigation** for the authenticated **Help Center**
(`/help`). It renders selected sections of this maintained Markdown guide
as HTML; it is not a separate hand-maintained copy.

1. Use **Search help** for keywords, optionally choose a **Category**, then
   **Search**. All entered terms must match a task's title, category or content.
   An empty search lists available tasks; no matches are reported explicitly.
   Searches are limited to 160 characters.
2. Open a task, use its internal links, or choose **All help topics**.
   Search and links retain the selected business. On phones, use the
   role-specific bottom navigation; **More** or **Me** opens the remaining permitted
   destinations. Native form controls and visible keyboard focus remain available.
3. Available tasks follow the current server-verified membership. Employees
   do not receive owner administration/payroll-preparation articles;
   department managers do not receive owner-only audit/report tasks. Describing
   a scoped workflow does not grant permission to execute it. A forged role,
   topic or business URL does not expand access; unknown/forbidden topics
   return a not-found page. If business access cannot be verified, help shows
   an explicit unavailable state instead of another business's content.
4. Before initial setup, an authenticated new owner can open `/help` for
   onboarding/common guidance and use **Back to setup**. Signed-out requests
   return to sign-in. Showcase walkthrough topics appear only in the explicitly
   configured synthetic environment, not normal customer workspaces.

Raw embedded HTML, images and unapproved URLs are not rendered by the help
viewer. Guide references without a permitted in-app destination remain text.
Unavailable capabilities and payroll/legal limitations remain clearly marked.

### Help at the point of work

Use the following contextual links without submitting a workflow form:

| Screen | Link | Guidance |
| --- | --- | --- |
| Set up your workspace | Help with workspace setup | Getting started |
| Owner's first-roster checklist | Help with your first roster | Getting started |
| Weekly roster | Help with rosters | Building/publishing for managers; employee self-service for employees |
| My schedule | Help with your schedule | Employee self-service |
| Shift conversations | Help with shift conversations | Scoped in-app messages, retained history and delivery limitations |
| Clock in / out | Help with clocking and corrections | Clocking, recorded breaks, location and correction requests |
| Weekly timesheet review | Help with timesheet review | Scoped review, approval and finalisation limitations |
| Generic payroll CSV section | Help with payroll CSV | Preparing/reconciling approved-hours CSV; only shown with the existing finalisation/export permission |
| Payroll employee mapping | Help with payroll preparation | Mapping limitations and payroll-preparation guidance |
| Optional future-concept preview | Help with future concepts | Nonfunctional examples and unavailable capabilities |

Links retain the server-resolved business and, where a venue is selected, its
navigation context; help does not broaden venue, department or payroll access.
Employees cannot use a direct timesheet URL to
obtain manager guidance. **All help topics** returns to browsing; use browser
Back to return to the originating screen. Search does not change application
records. The desktop **Contact support** link opens an email composer; it is
not the in-app Help Center or a guarantee of support delivery.

### Guide review and maintenance

Documentation is part of the user-visible feature Definition of Done in
[AGENTS.md](../AGENTS.md). Review changed labels, routes, scope, errors and
limitations with each affected feature; add an entry below and update the
coverage index. Keep this Markdown canonical rather than editing generated HTML.
Run `node --experimental-strip-types --test tests/help.test.mjs` for source,
content/link, documented-label and history checks. Rerun focused production
browser scenarios when affected screens, navigation or help rendering change;
those checks include actual article destinations, keyboard focus and mobile
axe/overflow. Automated label contracts cover the core contextual workflows,
not every sentence or all app screens; human review remains necessary.

| Version | Reviewed (recorded date) | Source checkpoint / change | Verified scope |
| --- | --- | --- | --- |
| 1.0 | 2026-11-02 | `c1ddaf3` (guide audit); DEMO-001/002 evidence below | Done-feature mapping and source label/permission review; recorded targeted browser evidence, not a fresh full-app walkthrough |
| 1.1 | 2026-11-02 | `9918957` (DOC-002); DOC-003 contextual links | Markdown-backed role-safe search and core contextual navigation; targeted runtime and lightweight upkeep checks |
| 1.2 | 2026-11-02 | `300426b` (announcement backend); COMMS-001 UI | Scoped plain-text publication, recipient history, acknowledgements, real HTTP retries and mobile browser acceptance |
| 1.3 | 2026-11-02 | BB-ROSTER-011 roster productivity | Scoped roster search, opt-in Chromium shortcuts, draft-deletion confirmation and mobile accessibility |
| 1.4 | 2026-11-03 | `0f8c847` (showcase test-owner login); `6d5c4e7` (BRAND-002/003/005) | Isolated showcase owner access and Coastal Wave sign-in branding |
| 1.5 | 2026-11-03 | BB-DEMO-003 showcase polish | Mobile **Menu**, grouped desktop navigation, owner/admin **Payroll** link and dashboard concept labels; targeted desktop/mobile browser audit |
| 1.6 | 2026-11-04 | BB-UXFIX-001/002/003 | Isolated People, Departments and owner-only Business Permissions directory/detail workflows; protected showcases retain earlier screens |
| 1.7 | 2026-11-04 | BB-UXFIX-004 | Isolated Payroll Mapping destination, directory, focused edit and confirmed removal workflow; protected showcases retain earlier screens |
| 1.8 | 2026-11-04 | BB-UXFIX-005 | Isolated role-sensitive navigation, mobile menu and selected-venue context; protected showcases retain earlier navigation |
| 1.9 | 2026-11-04 | Authorized UXFIX-001–005 showcase deployment | Public/local role smoke, five-width, keyboard and targeted accessibility checks; owner review pending |
| 1.10 | 2026-11-04 | BB-DEMO-005 future concepts | Opt-in fictional, nonfunctional preview and unavailable-feature guidance; isolated testing only |
| 1.11 | 2026-11-04 | BB-COMMS-004 shift conversations | Scoped in-app shift discussion and retained history; isolated development only |
| 1.12 | 2026-11-04 | BB-FORECAST-001; BB-AI-005 partial | Owner-only historical-demand imports and scoped, rule-based open-shift suggestions; isolated development only |
| 1.13 | 2026-11-04 | BB-PAY-007 product discovery | QuickBooks AU EH Work, accounting TimeActivity and US QuickBooks Time CSV distinction; no adapter or payroll delivery |
| 1.14 | 2026-11-05 | Issue #18 CI repair | Discussion labels retain visible action text and shift context; source-contract verification only, browser rerun pending CI |
| 1.15 | 2026-11-16 | Issue #273 | Gated demo-data setup and owner loader guidance; hosted isolation and live activation remain unverified |
| 1.16 | 2026-12-02 | Issue #353 | Role-specific responsive navigation and business/venue context; unit, lint and TypeScript checks pass, synthetic browser verification pending |
| 1.17 | 2026-12-02 | Issue #350 | Shared Week, Day and read-only Planning roster views; browser/server-state verification pending the network-dependent build |

No actual UI screenshots or optional AI help are available through this viewer.
Do not present concept artwork as UI evidence or planned AI assistance as a
working support feature.

### Verification scope and feature coverage

This guide was checked on 2026-11-02 against the Main Roadmap implementation
through `c1ddaf3`, with BB-DEMO-001/002 guidance added after targeted checks.
Routes, button wording, role checks and recovery paths were
source-reviewed. The kiosk, attendance-alert, reporting and isolated-showcase workflows also have
recorded targeted production-browser evidence in
[implementation progress](../IMPLEMENTATION_PROGRESS.md). This documentation
audit is **not** a new browser replay of every screen or a production sign-off.
No screenshots or generated UI images are included; illustrative brand
concepts are not screen evidence.

Source checkpoints for maintainers:

| Area | Inspected implementation |
| --- | --- |
| Account and session | [Login](../src/app/login/page.tsx), [registration](../src/app/signup/page.tsx), [reset request](../src/app/forgot-password/page.tsx), [reset completion](../src/app/reset-password/page.tsx), [setup](../src/app/setup/page.tsx) |
| Business and access | [Chooser](../src/app/choose-business/page.tsx), [workspace context](../src/lib/workspace.ts), [permissions](../src/app/settings/permissions/page.tsx), [navigation](../src/components/main-navigation.tsx) |
| Organisation and people | [Departments](../src/app/settings/departments/page.tsx), [venue settings](../src/app/settings/organisation/page.tsx), [people](../src/app/people/page.tsx), [employment](../src/app/people/[employeeId]/employment/page.tsx), [availability](../src/app/availability/page.tsx) |
| Roster and exchanges | [Roster](../src/app/roster/page.tsx), [editor](../src/components/shift-editor.tsx), [quick changes](../src/components/roster-quick-changes.tsx), [copy](../src/components/copy-roster-form.tsx), [review](../src/components/roster-review-panel.tsx), [schedule](../src/app/my-schedule/page.tsx), [swaps](../src/app/shift-swaps/page.tsx) |
| Attendance | [Clock/review](../src/app/attendance/page.tsx), [offline fallback](../src/components/offline-attendance.tsx), [offline review](../src/components/offline-claim-review.tsx), [work time](../src/app/work-time/page.tsx), [alerts](../src/app/attendance/alerts/page.tsx), [kiosk](../src/app/attendance/kiosks/page.tsx) |
| Payroll, notices and reporting | [Timesheets](../src/app/timesheets/page.tsx), [mapping](../src/app/settings/payroll/page.tsx), [notifications](../src/app/notifications/page.tsx), [audit](../src/app/settings/audit/page.tsx), [hours](../src/app/reports/hours/page.tsx) |
| Internal showcase | [Environment](../scripts/showcase-environment.mjs), [fixtures/reset](../scripts/showcase-fixtures.mjs), [simulation configuration](../src/lib/showcase.ts), [production browser check](../tests/e2e/showcase.spec.mjs) |

Every Done story at this audit checkpoint maps to task guidance below, or to an
explicit non-user-facing reason. Update this index when a story becomes Done.

| Story | Guidance / non-user-facing reason |
| --- | --- |
| BB-UXFIX-001 | Maintain profiles, qualifications and invitations — searchable directory, selected profile and focused changes |
| BB-UXFIX-002 | Departments and roles — selected department and role details, scope and focused changes |
| BB-UXFIX-003 | Delegate access and select a venue — owner-only member directory and focused permission changes |
| BB-UXFIX-004 | Prepare CSV, reconcile exports and map employees — destination-first mapping and confirmed removal |
| BB-UXFIX-005 | Navigation, mobile and keyboard use — role-sensitive groups, Help and venue context in isolated development |
| BB-DEMO-001 | Internal synthetic showcase — local review accounts, fictional records, sample-only CSV and reset limitations |
| BB-DEMO-002 | Guided owner/payroll, scoped FOH/BOH manager and mobile employee baseline reviews; real navigation, permission failures and explicit omissions |
| BB-DOC-002 | Getting help and improving this guide — authenticated role-scoped HTML, search, task navigation, denied/empty states and limitations |
| BB-DOC-003 | Help at the point of work; Guide review and maintenance — scoped core links, review history, lightweight checks and accurate screenshot/AI limitations |
| BB-COMMS-001 | Announcements — manager publication/scope, immutable snapshots, linked-staff history, explicit acknowledgements, errors and in-app-only limitations |
| BB-FOUND-002 | Accounts and business access — registration, sign-in/out and reset |
| BB-FOUND-003 | Accounts and business access; Delegate access — tenant selection never grants access |
| BB-FOUND-004 | Delegate access and select a venue — owner membership administration and scoped managers |
| BB-FOUND-005 | Maintain profiles, qualifications and invitations — invite/accept/resend/revoke |
| BB-FOUND-006 | Accounts and business access — Switch business and existing-tab behavior |
| BB-FOUND-007 | Audit history — owner filters and UTC dates |
| BB-ORG-001 | Accounts and business access — Create workspace / Save progress; sample safeguard |
| BB-ORG-002 | Delegate access and select a venue — geofence and clock-location policy |
| BB-ORG-003 | Delegate access and select a venue — departments, roles and restrictions |
| BB-ORG-004 | Delegate access and select a venue — department management scope |
| BB-ORG-005 | Delegate access and select a venue — existing-venue selectors; additional provisioning is backend-only |
| BB-PEOPLE-001 | Maintain profiles, qualifications and invitations — add/save/archive/reactivate |
| BB-PEOPLE-002 | Maintain profiles, qualifications and invitations — departments, eligible and primary roles |
| BB-PEOPLE-003 | Maintain availability, leave and preferences — recurring intervals |
| BB-PEOPLE-004 | Maintain availability, leave and preferences — date exceptions and leave decisions |
| BB-PEOPLE-005 | Maintain availability, leave and preferences — preferred hours/email choices; profile contact email |
| BB-PEOPLE-006 | Maintain profiles, qualifications and invitations — directory filters |
| BB-ROSTER-001 | Build, copy and publish a week — weekly roster |
| BB-ROSTER-002 | Build, copy and publish a week — draft create/edit |
| BB-ROSTER-003 | Build, copy and publish a week; Open shifts and swaps — unassigned coverage |
| BB-ROSTER-004 | Build, copy and publish a week — actual week-copy workflow, not a named-template library |
| BB-ROSTER-005 | Build, copy and publish a week — preview/apply/guarded undo and keyboard alternative |
| BB-ROSTER-006 | Build, copy and publish a week — filters and collapse |
| BB-ROSTER-007 | Build, copy and publish a week — conflict warnings/blockers |
| BB-ROSTER-008 | Build, copy and publish a week; Notifications — publish/notices/acknowledgement |
| BB-ROSTER-009 | Build, copy and publish a week — distinct snapshot reviewer |
| BB-ROSTER-010 | Build, copy and publish a week; For employees — My schedule |
| BB-ATTEND-001 | Clock, review location and correct reported time — server clocks |
| BB-ATTEND-002 | Clock, review location and correct reported time — paid/unpaid breaks |
| BB-ATTEND-003 | Delegate access; Clock, review location and correct reported time — location policy/exceptions |
| BB-ATTEND-004 | Set up a QR clock kiosk — owner activation, expiry and revocation |
| BB-ATTEND-005 | Use the offline fallback safely — device claims and reconciliation |
| BB-ATTEND-006 | Configure and review attendance alerts — settings, decisions and limits |
| BB-ATTEND-007 | Clock, review location and correct reported time — immutable corrections/edit locks |
| BB-TIME-001 | Review, approve and finalise time — elapsed/worked/paid definitions and invalid entries |
| BB-TIME-002 | Review, approve and finalise time — weekly filters, source events and bulk locks |
| BB-TIME-003 | Clock, review location and correct reported time — employee requests and manager decisions |
| BB-TIME-004 | Review, approve and finalise time — department approval, self-review and stale approval |
| BB-TIME-005 | Review, approve and finalise time — whole-venue finalisation/reopening |
| BB-TIME-006 | Prepare CSV, reconcile exports and map employees — batch/history/source references |
| BB-PAY-001 | Prepare CSV, reconcile exports and map employees — canonical snapshots; no separate employee action |
| BB-PAY-002 | Prepare CSV, reconcile exports and map employees — generic CSV and reconciliation |
| BB-PAY-003 | Prepare CSV, reconcile exports and map employees — explicit destination/employee mapping |
| BB-SHIFTS-001 | Open shifts and swaps — offer audience/expiry |
| BB-SHIFTS-002 | Open shifts and swaps — employee claim/decline |
| BB-SHIFTS-003 | Open shifts and swaps — manager confirmation and competing claims |
| BB-AI-005 (partial) | Open shifts and swaps — rule-based candidates and limitations; no model-based assistant claimed |
| BB-SHIFTS-004 | Open shifts and swaps — two-party consent and scoped review |
| BB-COMMS-002 | For employees — Notifications and distinction from task decisions |
| BB-RULES-001 | Maintain profiles, qualifications and invitations — effective-dated employment metadata |
| BB-REPORT-001 | Hours and labour — owners — definitions, filtering, reconciliation and illustrative costs |
| BB-REPORT-002 | Overtime and exceptions — managers — scope, review threshold, source links and limitations |
| BB-SAAS-004 | For employees — Mobile and keyboard use; engineering performance work has no separate user operation |
| BB-BRAND-001 | No app workflow: operational [brand inventory and release guidance](../branding/README.md); final identity unapproved |
| BB-BRAND-002/003 | Accounts and business access — logo and icon appearance; [brand guidelines](../branding/BRAND_GUIDELINES.md) (draft, final owner visual review pending) |
| BB-BRAND-005 | Accounts and business access — sign-in artwork; no workflow change |
| BB-DEMO-004 | Internal synthetic showcase — owner-accepted internal delivery and operator acceptance evidence; later UX review remains separate |
| BB-DEMO-003 | Mobile **Menu** navigation, grouped desktop navigation, owner/admin **Payroll** link and dashboard concept labels |
| BB-DEMO-005 | Optional fictional future concepts — explicit nonfunctional labels, isolated enablement and existing Help guidance |
| BB-COMMS-004 | Shift conversations — department-scoped manager and assigned employee messaging; no external delivery or previews |
| BB-DOC-001 | This guide and coverage index; no separate application operation or new Help Center |

**Document ownership:** Main Roadmap feature agent maintains user-facing guidance with each completed feature. Update this guide and any relevant help UI when workflows change; indicate unavailable or blocked capabilities explicitly.
