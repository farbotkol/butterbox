"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { saveShiftAction } from "@/app/actions";
import { FeedbackNotice, FieldError, FocusManagedDrawer, PendingButton } from "@/components/feedback";
import type { ShiftFormState, ShiftFormValues } from "@/lib/shift-form";

type EmployeeOption = { id: string; name: string; role_title: string };
type ShiftEditorProps = {
  businessId: string;
  week: string;
  venueId: string;
  departmentId: string;
  returnDepartment: string;
  day?: string;
  search?: string;
  collapsed: string[];
  employees: EmployeeOption[];
  unavailableEmployee?: EmployeeOption;
  roleSuggestions: string[];
  initialValues: ShiftFormValues;
  shiftId?: string;
  agendaDate?: string;
  expectedUpdatedAt?: string;
  cancelHref: string;
};

const initialState: ShiftFormState = { errors: {} };
const inputClass = "mt-1.5 block w-full min-w-0 rounded-lg border border-line bg-white px-3 py-2.5 text-sm text-ink outline-none focus:border-ocean";

export function ShiftEditor({
  businessId,
  week,
  venueId,
  departmentId,
  returnDepartment,
  day,
  search,
  collapsed,
  employees,
  unavailableEmployee,
  roleSuggestions,
  initialValues,
  shiftId,
  expectedUpdatedAt,
  cancelHref,
}: ShiftEditorProps) {
  const [state, action] = useActionState(saveShiftAction, initialState);
  const [values, setValues] = useState(state.values ?? initialValues);
  const formRef = useRef<HTMLFormElement>(null);
  const formErrorRef = useRef<HTMLParagraphElement>(null);
  const setField = (field: keyof ShiftFormValues, value: string) =>
    setValues((current) => ({ ...current, [field]: value }));

  useEffect(() => {
    if (state.errors.form) {
      formErrorRef.current?.focus();
    } else if (Object.keys(state.errors).length > 0) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [state.errors]);

  return (
    <form ref={formRef} id="shift-editor" action={action} noValidate aria-label={shiftId ? "Edit draft shift" : "Add draft shift"}
      onReset={(event) => event.preventDefault()}
      className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
      <input name="business_id" type="hidden" value={businessId} />
      <input name="week" type="hidden" value={week} />
      <input name="venue_id" type="hidden" value={venueId} />
      <input name="department_id" type="hidden" value={departmentId} />
      {shiftId && <input name="shift_id" type="hidden" value={shiftId} />}
      {expectedUpdatedAt && <input name="expected_updated_at" type="hidden" value={expectedUpdatedAt} />}
      <input name="return_department" type="hidden" value={returnDepartment} />
      {day && <input name="day" type="hidden" value={day} />}
      {search && <input name="q" type="hidden" value={search} />}
      {collapsed.map((id) => <input key={id} name="collapsed" type="hidden" value={id} />)}
      {state.errors.form && (
        <FeedbackNotice kind="error" focusRef={formErrorRef} tabIndex={-1}
          className="px-3 py-2 text-sm sm:col-span-2 xl:col-span-6">
          {state.errors.form}
        </FeedbackNotice>
      )}
      <p className="text-xs text-muted sm:col-span-2 xl:col-span-6">
        When clocks repeat a time, newly entered times use the later occurrence.
      </p>
      <div className="text-xs font-medium text-muted">
        <label htmlFor="shift-role">Role</label>
        <input id="shift-role" className={inputClass} maxLength={80} name="role_title"
          placeholder="Barista" list="role-suggestions" required value={values.role}
          aria-invalid={state.errors.role ? true : undefined}
          aria-describedby={state.errors.role ? "shift-role-error" : undefined}
          onChange={(event) => setField("role", event.target.value)} />
        <datalist id="role-suggestions">
          {roleSuggestions.map((role) => <option key={role} value={role} />)}
        </datalist>
        <FieldError id="shift-role-error" className="mt-1">{state.errors.role}</FieldError>
      </div>
      <div className="text-xs font-medium text-muted">
        <label htmlFor="shift-employee">Team member</label>
        <select id="shift-employee" className={inputClass} name="employee_id" value={values.employee}
          aria-invalid={state.errors.employee ? true : undefined}
          aria-describedby={state.errors.employee ? "shift-employee-help shift-employee-error" : "shift-employee-help"}
          onChange={(event) => setField("employee", event.target.value)}>
          <option value="">Open shift</option>
          {!shiftId && <option value="auto">Automatically choose an eligible worker</option>}
          {unavailableEmployee && (
            <option value={unavailableEmployee.id}>
              {unavailableEmployee.name} · {unavailableEmployee.role_title} (unavailable)
            </option>
          )}
          {employees.map((employee) => (
            <option key={employee.id} value={employee.id}>
              {employee.name} · {employee.role_title}
            </option>
          ))}
        </select>
        <p id="shift-employee-help" className="mt-1 font-normal">
          {shiftId
            ? "Choose an active linked team member or leave this shift open."
            : "Automatic selection checks qualifications, overlaps, submitted availability, date blocks and approved leave. Unsubmitted availability is unknown."}
          {" "}Manual assignment may require qualifications for the selected role.
        </p>
        <FieldError id="shift-employee-error" className="mt-1">{state.errors.employee}</FieldError>
      </div>
      <div className="text-xs font-medium text-muted">
        <label htmlFor="shift-start">Starts</label>
        <input id="shift-start" className={inputClass} name="start" required type="datetime-local"
          value={values.start} aria-invalid={state.errors.start ? true : undefined}
          aria-describedby={state.errors.start ? "shift-start-error" : undefined}
          onChange={(event) => setField("start", event.target.value)} />
        <FieldError id="shift-start-error" className="mt-1">{state.errors.start}</FieldError>
      </div>
      <div className="text-xs font-medium text-muted">
        <label htmlFor="shift-end">Ends</label>
        <input id="shift-end" className={inputClass} name="end" required type="datetime-local"
          value={values.end} aria-invalid={state.errors.end ? true : undefined}
          aria-describedby={state.errors.end ? "shift-end-error" : undefined}
          onChange={(event) => setField("end", event.target.value)} />
        <FieldError id="shift-end-error" className="mt-1">{state.errors.end}</FieldError>
      </div>
      <div className="text-xs font-medium text-muted">
        <label htmlFor="shift-break">Break (mins)</label>
        <input id="shift-break" className={inputClass} name="break_minutes" type="number" min={0} max={240}
          value={values.break} aria-invalid={state.errors.break ? true : undefined}
          aria-describedby={state.errors.break ? "shift-break-error" : undefined}
          onChange={(event) => setField("break", event.target.value)} />
        <FieldError id="shift-break-error" className="mt-1">{state.errors.break}</FieldError>
      </div>
      <div className="flex items-end gap-2">
        {shiftId && <Link href={cancelHref} scroll={false}
          className="rounded-lg border border-line px-3 py-2.5 text-sm font-semibold">Cancel</Link>}
        <PendingButton className="w-full rounded-lg bg-ocean px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-ocean/90 disabled:opacity-60"
          type="submit" pendingLabel="Saving...">
          {shiftId ? "Update draft shift" : "Save draft shift"}
        </PendingButton>
      </div>
    </form>
  );
}

export function ShiftEditorDrawer({ title, ...editorProps }: ShiftEditorProps & { title: string }) {
  const router = useRouter();

  return (
    <FocusManagedDrawer labelledBy="shift-editor-drawer-heading"
      onClose={() => router.replace(editorProps.cancelHref, { scroll: false })}
      restoreFocus={(opener) => {
        const url = new URL(window.location.href);
        const saved = url.searchParams.get("saved");
        const hash = /^#(roster-shift-[0-9a-f-]{36})$/i.exec(url.hash);
        const savedReturn = (saved === "1" || saved === "edited") && hash;
        const openerTarget = opener instanceof HTMLElement && opener.isConnected && opener.getClientRects().length
          ? opener : null;
        const agendaOpenerTarget = openerTarget?.closest('[aria-label="Roster agenda"]') ? openerTarget : null;
        const agendaTarget = savedReturn && editorProps.agendaDate && editorProps.shiftId
          ? document.getElementById(`roster-agenda-shift-${editorProps.shiftId}-${editorProps.agendaDate}`)
            ?? document.querySelector<HTMLElement>(`[id^="roster-agenda-shift-${editorProps.shiftId}-"]`)
          : null;
        const savedTarget = savedReturn
          ? agendaTarget?.getClientRects().length ? agendaTarget : document.getElementById(hash[1])
          : null;
        const editedShiftTarget = editorProps.shiftId
          ? document.getElementById(`roster-shift-${editorProps.shiftId}`) : null;
        const target = savedReturn ? savedTarget ?? editedShiftTarget : agendaOpenerTarget ?? editedShiftTarget;
        const collapsedControl = target?.closest("tbody")?.querySelector<HTMLElement>('button[aria-expanded="false"]');
        const destination = target?.getClientRects().length ? target
          : collapsedControl ?? openerTarget ?? document.getElementById("roster-heading");
        destination?.focus({ preventScroll: true });
      }}>
      <div className="flex items-start justify-between gap-4">
        <h2 id="shift-editor-drawer-heading" data-drawer-initial-focus tabIndex={-1}
          className="text-lg font-semibold focus:outline-2 focus:outline-ocean">
          {title}
        </h2>
        <Link href={editorProps.cancelHref} scroll={false}
          className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-sm font-semibold text-ocean">
          Close
        </Link>
      </div>
      <ShiftEditor {...editorProps} />
    </FocusManagedDrawer>
  );
}
