"use client";

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { OracleEmployee } from "@/lib/api/oracle-employees";

export function formatEmployeeDate(value: string | null): string {
  if (!value) return "—";
  return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs font-bold tracking-wide text-slate-500 uppercase">{label}</div>
      <div className="mt-0.5 text-sm break-words text-slate-900">{children || "—"}</div>
    </div>
  );
}

// Right drawer, view only: every Employee Master field the screen shows.
export function EmployeeMasterDrawer({ employee, onClose }: { employee: OracleEmployee | null; onClose: () => void }) {
  return (
    <Sheet open={employee !== null} onOpenChange={(next) => (next ? null : onClose())}>
      <SheetContent className="gap-0 p-0">
        <SheetHeader>
          <SheetTitle>Employee Details</SheetTitle>
          <SheetDescription>
            {employee ? `${employee.name ?? "—"} · ${employee.employee_number}` : " "}
          </SheetDescription>
        </SheetHeader>
        {employee ? (
          <div className="flex-1 overflow-y-auto px-6 py-5">
            <div className="grid grid-cols-2 gap-x-4 gap-y-5">
              <Field label="Employee Number">{employee.employee_number}</Field>
              <Field label="Name">{employee.name}</Field>
              <div className="col-span-2">
                <Field label="Email">
                  {employee.email ? (
                    <a href={`mailto:${employee.email}`} className="text-[#1a6fc4] hover:underline">
                      {employee.email}
                    </a>
                  ) : null}
                </Field>
              </div>
              <Field label="Employment Type">{employee.employment_type}</Field>
              <Field label="Date of Joining">{formatEmployeeDate(employee.doj)}</Field>
              <Field label="Designation">{employee.designation}</Field>
              <Field label="Grade">{employee.grade}</Field>
              <Field label="Department">{employee.department}</Field>
              <Field label="Location">{employee.location}</Field>
              <Field label="Employee Geo">{employee.employee_geo}</Field>
              <Field label="Operating Unit">{employee.operating_unit}</Field>
            </div>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
