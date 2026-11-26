"use client";

import * as React from "react";

import { ActionCreateView } from "@/components/action-tracker/action-create-view";
import { ActionDetailView } from "@/components/action-tracker/action-detail-view";
import { Field, MandatoryBadge } from "@/components/forms/form-primitives";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { usePatchScope } from "@/hooks/use-patch-scope";
import type { ActionLevel } from "@/lib/api/actions";
import { useAccounts, useGeos } from "@/lib/api/reference-data";

export type ActionTrackingDrawerState =
  | {
      mode: "detail";
      level: ActionLevel;
      entityId: string;
      actionId: string;
      scopeLabel: string;
    }
  | { mode: "create" }
  | null;

const LEVEL_LABEL: Record<ActionLevel, string> = {
  GEO: "Geo",
  ACCOUNT: "Account",
  PROJECT: "Project",
};

// Right-side drawer for the Action Tracking Dashboard: an existing action's
// detail (row click) or a New Action form. The dashboard has no fixed
// Geo/Account/Project context, so New Action lets the user pick the Level and
// the entity (from their own patch) before filling the form.
export function ActionTrackingDrawer({
  state,
  createLevels,
  onClose,
}: {
  state: ActionTrackingDrawerState;
  createLevels: readonly ActionLevel[];
  onClose: () => void;
}) {
  return (
    <Sheet open={state !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        // Wider than the shared drawer width so the New Action form fits
        // two fields per row and needs little or no scrolling.
        className={state?.mode === "create" ? "gap-0 p-0 sm:w-[820px] lg:w-[60%]" : "gap-0 p-0"}
      >
        <SheetHeader>
          <SheetTitle>{state?.mode === "create" ? "New Action" : `Action — ${state?.scopeLabel ?? ""}`}</SheetTitle>
          <SheetDescription className="sr-only">Action Tracking Dashboard action drawer.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto">
          {state?.mode === "detail" ? (
            <ActionDetailView level={state.level} id={state.entityId} actionId={state.actionId} onBack={onClose} />
          ) : state?.mode === "create" ? (
            <CreateWithTarget levels={createLevels} onDone={onClose} />
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

type Option = { id: string; name: string };

// New Action target picker, cascading Geo > Account > Project:
//  - Level=Geo: Geo combo (the target).
//  - Level=Account: Geo, then Account (filtered by that Geo).
//  - Level=Project: Geo, Account (filtered by Geo), then Project (filtered by both).
// Strict cascade: Account stays empty/disabled until a Geo is picked, Project
// until an Account is picked; changing a parent clears everything below it.
function CreateWithTarget({ levels, onDone }: { levels: readonly ActionLevel[]; onDone: () => void }) {
  const { patchProjects, reportingAccounts, reportingGeos } = usePatchScope();
  const { data: allAccounts = [] } = useAccounts();
  const { data: allGeos = [] } = useGeos();
  const [level, setLevel] = React.useState<ActionLevel>(levels[0] ?? "PROJECT");
  const [geoId, setGeoId] = React.useState("");
  const [accountId, setAccountId] = React.useState("");
  const [projectId, setProjectId] = React.useState("");

  const showAccount = level === "ACCOUNT" || level === "PROJECT";
  const showProject = level === "PROJECT";

  // Geo / Account combos are also the cascade's filters for lower levels, so they
  // must include the parents of the user's own projects/accounts — a PM has no
  // user_accounts / user_geos rows (and a Delivery Manager no user_geos rows), so
  // reportingGeos / reportingAccounts alone left them empty ("None available").
  // Level=Geo itself is only offered to Geo Head / CXO / DE (actionLevelsForRole),
  // whose reportingGeos are already their full patch.
  const cascadeAccounts = React.useMemo(() => {
    const ids = new Set(reportingAccounts.map((a) => a.id));
    for (const p of patchProjects) if (p.account_id) ids.add(p.account_id);
    return allAccounts.filter((a) => ids.has(a.id));
  }, [reportingAccounts, patchProjects, allAccounts]);
  const cascadeGeos = React.useMemo(() => {
    const ids = new Set(reportingGeos.map((g) => g.id));
    for (const a of cascadeAccounts) if (a.geo_id) ids.add(a.geo_id);
    return allGeos.filter((g) => ids.has(g.id));
  }, [reportingGeos, cascadeAccounts, allGeos]);

  const geoOptions: Option[] = (level === "GEO" ? reportingGeos : cascadeGeos).map((g) => ({ id: g.id, name: g.name }));
  const accountOptions: Option[] = cascadeAccounts
    .filter((a) => geoId !== "" && a.geo_id === geoId)
    .map((a) => ({ id: a.id, name: a.name }));
  const projectOptions: Option[] = patchProjects
    .filter((p) => accountId !== "" && p.account_id === accountId)
    .map((p) => ({ id: p.id, name: p.project_name || p.project_code }));

  const onLevelChange = (next: ActionLevel) => {
    setLevel(next);
    if (next === "GEO") {
      setAccountId("");
      setProjectId("");
    } else if (next === "ACCOUNT") {
      setProjectId("");
    }
  };

  const onGeoChange = (nextGeoId: string) => {
    setGeoId(nextGeoId);
    setAccountId("");
    setProjectId("");
  };

  const onAccountChange = (nextAccountId: string) => {
    setAccountId(nextAccountId);
    setProjectId("");
  };

  const targetId = level === "GEO" ? geoId : level === "ACCOUNT" ? accountId : projectId;
  const targetOptions = level === "GEO" ? geoOptions : level === "ACCOUNT" ? accountOptions : projectOptions;
  const name = targetOptions.find((o) => o.id === targetId)?.name ?? "";

  const picker = (
    <div className="grid grid-cols-2 gap-4">
      <Field label="Level" htmlFor="new-action-level" badge={<MandatoryBadge />}>
        <NativeSelect
          id="new-action-level"
          value={level}
          onChange={(e) => onLevelChange(e.target.value as ActionLevel)}
          disabled={levels.length <= 1}
        >
          {levels.map((l) => (
            <option key={l} value={l}>
              {LEVEL_LABEL[l]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <EntitySelect id="new-action-geo" label="Geo" value={geoId} options={geoOptions} onChange={onGeoChange} />
      {showAccount ? (
        <EntitySelect
          id="new-action-account"
          label="Account"
          value={accountId} options={accountOptions}
          onChange={onAccountChange}
          parentLabel={geoId ? undefined : "Geo"}
        />
      ) : null}
      {showProject ? (
        <EntitySelect
          id="new-action-project"
          label="Project"
          value={projectId}
          options={projectOptions}
          onChange={setProjectId}
          parentLabel={accountId ? undefined : "Account"}
        />
      ) : null}
    </div>
  );

  return <ActionCreateView level={level} id={targetId} name={name} onDone={onDone} targetPicker={picker} />;
}

function EntitySelect({
  id,
  label,
  value,
  options,
  onChange,
  parentLabel,
}: {
  id: string;
  label: string;
  value: string;
  options: Option[];
  onChange: (id: string) => void;
  // Set while the parent combo is still empty: disables this one.
  parentLabel?: string;
}) {
  const placeholder = parentLabel
    ? `Select ${parentLabel} first`
    : options.length === 0
      ? "None available"
      : `Select ${label}`;
  return (
    <Field label={label} htmlFor={id} badge={<MandatoryBadge />}>
      <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={!!parentLabel}>
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );
}
