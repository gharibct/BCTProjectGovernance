"use client";

import * as React from "react";
import { IdCard, Search } from "lucide-react";

import { SectionCard } from "@/components/forms/form-primitives";
import { PaginationBar } from "@/components/forms/pagination-bar";
import { RegisterTable, type RegisterColumn } from "@/components/forms/register-table";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import {
  useOracleEmployeeFilterOptions,
  useOracleEmployees,
  type OracleEmployee,
  type OracleEmployeeFilters,
} from "@/lib/api/oracle-employees";
import { EmployeeMasterDrawer } from "./employee-master-drawer";

const PAGE_SIZE = 20;

const NO_FILTERS: OracleEmployeeFilters = { location: "", employeeGeo: "", grade: "" };

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[] | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <div className="w-48">
      <NativeSelect aria-label={label} className="h-9 text-sm" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{label} [All]</option>
        {(options ?? []).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

const dash = (v: string | null) => v || "—";

const columns: RegisterColumn<OracleEmployee>[] = [
  { key: "employee_number", label: "Employee Number", className: "whitespace-nowrap" },
  { key: "name", label: "Name", render: (e) => <span className="font-medium text-slate-900">{dash(e.name)}</span> },
  { key: "email", label: "Email", render: (e) => dash(e.email) },
  { key: "designation", label: "Designation", render: (e) => dash(e.designation) },
  { key: "grade", label: "Grade", render: (e) => dash(e.grade) },
  { key: "department", label: "Department", render: (e) => dash(e.department) },
  { key: "employee_geo", label: "Employee Geo", render: (e) => dash(e.employee_geo) },
  { key: "location", label: "Location", render: (e) => dash(e.location) },
];

// Admin -> Employee Master: read-only list of employees from the Oracle
// man-month feed, with search; a row opens the full record in a right drawer.
export function EmployeeMaster() {
  const [search, setSearch] = React.useState("");
  const [filters, setFilters] = React.useState<OracleEmployeeFilters>(NO_FILTERS);
  const [skip, setSkip] = React.useState(0);
  const [selected, setSelected] = React.useState<OracleEmployee | null>(null);
  const debouncedSearch = useDebouncedValue(search, 250);

  const options = useOracleEmployeeFilterOptions();
  const employees = useOracleEmployees({ ...filters, search: debouncedSearch, skip, limit: PAGE_SIZE });
  const filtered = search.trim() !== "" || Object.values(filters).some(Boolean);

  const setFilter = (patch: Partial<OracleEmployeeFilters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setSkip(0);
  };
  const items = employees.data?.items ?? [];
  const total = employees.data?.total ?? 0;

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-6">
      <header className="border-b border-slate-200 pb-5">
        <h1 className="text-4xl font-bold tracking-tight text-slate-900">Employee Master</h1>
        <p className="mt-1 text-sm text-slate-500">
          Employees loaded from the Oracle man-month integration. Read only — click an employee to see their details.
        </p>
      </header>

      <SectionCard icon={IdCard} title="Employees" aside={<span className="text-sm text-slate-500">{total} total</span>}>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="relative w-80">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              aria-label="Search employees"
              placeholder="Search number, name, email, designation…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSkip(0);
              }}
              className="h-9 pl-9 text-sm"
            />
          </div>
          <FilterSelect
            label="Location"
            value={filters.location}
            options={options.data?.locations}
            onChange={(location) => setFilter({ location })}
          />
          <FilterSelect
            label="Employee Geo"
            value={filters.employeeGeo}
            options={options.data?.employee_geos}
            onChange={(employeeGeo) => setFilter({ employeeGeo })}
          />
          <FilterSelect
            label="Grade"
            value={filters.grade}
            options={options.data?.grades}
            onChange={(grade) => setFilter({ grade })}
          />
          {filtered ? (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setFilters(NO_FILTERS);
                setSkip(0);
              }}
              className="text-sm font-semibold text-[#1a6fc4] hover:underline"
            >
              Clear
            </button>
          ) : null}
        </div>
        <RegisterTable
          items={items}
          columns={columns}
          onRowClick={setSelected}
          emptyLabel={
            employees.isLoading
              ? "Loading…"
              : employees.isError
                ? "Couldn't load employees."
                : filtered
                  ? "No employees match these filters."
                  : "No employees loaded yet."
          }
        />
        <PaginationBar skip={skip} limit={PAGE_SIZE} total={total} onPageChange={setSkip} />
      </SectionCard>

      <EmployeeMasterDrawer employee={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
