"use client";

import * as React from "react";
import { Search, type LucideIcon } from "lucide-react";

import { SectionCard } from "@/components/forms/form-primitives";
import { PaginationBar } from "@/components/forms/pagination-bar";
import { RegisterTable, type RegisterColumn } from "@/components/forms/register-table";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import {
  useOracleData,
  useOracleDataFilterOptions,
  type OracleDataResource,
} from "@/lib/api/oracle-data";

// Shared shell for the Admin -> Integrations read-only screens over the Oracle
// man-month tables (Project Master, Project Allocation, Month Allocation,
// Man-Month Feed): search + filter combos, paged grid, and a view-only right
// drawer with the row's details. Same look as Employee Master.

const PAGE_SIZE = 20;

export type FilterChoice = { value: string; label: string };

export type OracleDataFilter = {
  param: string; // backend query parameter
  label: string;
  choices: FilterChoice[] | undefined;
  // Leave out the "[All]" choice (the first choice is then the default).
  required?: boolean;
};

export type DrawerField = { label: string; value: React.ReactNode; wide?: boolean };

export const dash = (v: string | null | undefined) => v || "—";

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}

export function formatPercent(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : `${Number(value)}%`;
}

export function formatManMonth(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : Number(value).toFixed(2);
}

export const asChoices = (values: string[] | undefined): FilterChoice[] | undefined =>
  values?.map((v) => ({ value: v, label: v }));

function FilterSelect({
  filter,
  value,
  onChange,
}: {
  filter: OracleDataFilter;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="w-48">
      <NativeSelect
        aria-label={filter.label}
        className="h-9 text-sm"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {filter.required ? null : <option value="">{filter.label} [All]</option>}
        {(filter.choices ?? []).map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs font-bold tracking-wide text-slate-500 uppercase">{label}</div>
      <div className="mt-0.5 text-sm break-words text-slate-900">{children || "—"}</div>
    </div>
  );
}

export function OracleDataScreen<T extends { id: string }, O>({
  resource,
  title,
  description,
  icon,
  sectionTitle,
  itemLabel,
  searchPlaceholder,
  filters,
  columns,
  drawerTitle,
  drawerSubtitle,
  drawerSections,
}: {
  resource: OracleDataResource;
  title: string;
  description: string;
  icon: LucideIcon;
  sectionTitle: string;
  itemLabel: string; // plural, lower case: "projects"
  searchPlaceholder: string;
  filters: (options: O | undefined) => OracleDataFilter[];
  columns: RegisterColumn<T>[];
  drawerTitle: string;
  drawerSubtitle: (item: T) => string;
  drawerSections: (item: T) => { heading?: string; fields: DrawerField[] }[];
}) {
  const [search, setSearch] = React.useState("");
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [skip, setSkip] = React.useState(0);
  const [selected, setSelected] = React.useState<T | null>(null);
  const debouncedSearch = useDebouncedValue(search, 250);

  const options = useOracleDataFilterOptions<O>(resource);
  const filterDefs = filters(options.data);

  // A required filter defaults to its first choice until the user picks one.
  const effective: Record<string, string> = {};
  for (const f of filterDefs) {
    effective[f.param] = values[f.param] ?? (f.required ? (f.choices?.[0]?.value ?? "") : "");
  }
  const waiting = filterDefs.some((f) => f.required && !effective[f.param]) && options.isLoading;

  const list = useOracleData<T>(resource, { search: debouncedSearch, skip, limit: PAGE_SIZE, filters: effective });
  const filtered =
    search.trim() !== "" || filterDefs.some((f) => !f.required && Boolean(effective[f.param]));

  const items = waiting ? [] : (list.data?.items ?? []);
  const total = waiting ? 0 : (list.data?.total ?? 0);

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-6">
      <header className="border-b border-slate-200 pb-5">
        <h1 className="text-4xl font-bold tracking-tight text-slate-900">{title}</h1>
        <p className="mt-1 text-sm text-slate-500">{description}</p>
      </header>

      <SectionCard icon={icon} title={sectionTitle} aside={<span className="text-sm text-slate-500">{total} total</span>}>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="relative w-80">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              aria-label={`Search ${itemLabel}`}
              placeholder={searchPlaceholder}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSkip(0);
              }}
              className="h-9 pl-9 text-sm"
            />
          </div>
          {filterDefs.map((f) => (
            <FilterSelect
              key={f.param}
              filter={f}
              value={effective[f.param]}
              onChange={(value) => {
                setValues((v) => ({ ...v, [f.param]: value }));
                setSkip(0);
              }}
            />
          ))}
          {filtered ? (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                // Keep required filters (e.g. the month) where the user put them.
                setValues((v) =>
                  Object.fromEntries(Object.entries(v).filter(([k]) => filterDefs.find((f) => f.param === k)?.required)),
                );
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
            list.isLoading || waiting
              ? "Loading…"
              : list.isError
                ? `Couldn't load ${itemLabel}.`
                : filtered
                  ? `No ${itemLabel} match these filters.`
                  : `No ${itemLabel} loaded yet.`
          }
        />
        <PaginationBar skip={skip} limit={PAGE_SIZE} total={total} onPageChange={setSkip} />
      </SectionCard>

      <Sheet open={selected !== null} onOpenChange={(next) => (next ? null : setSelected(null))}>
        <SheetContent className="gap-0 p-0">
          <SheetHeader>
            <SheetTitle>{drawerTitle}</SheetTitle>
            <SheetDescription>{selected ? drawerSubtitle(selected) : " "}</SheetDescription>
          </SheetHeader>
          {selected ? (
            <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
              {drawerSections(selected).map((section, i) => (
                <section key={section.heading ?? i}>
                  {section.heading ? (
                    <h3 className="mb-3 border-b border-slate-200 pb-1 text-sm font-semibold text-slate-700">
                      {section.heading}
                    </h3>
                  ) : null}
                  <div className="grid grid-cols-2 gap-x-4 gap-y-5">
                    {section.fields.map((f) => (
                      <div key={f.label} className={f.wide ? "col-span-2" : undefined}>
                        <Field label={f.label}>{f.value}</Field>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
