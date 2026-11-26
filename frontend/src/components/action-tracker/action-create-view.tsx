"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Field, ButtonSpinner, MandatoryBadge, Segmented } from "@/components/forms/form-primitives";
import { ResourcePicker } from "@/components/forms/resource-picker";
import { useAccounts, useGeos } from "@/lib/api/reference-data";
import { useAccountHead, useGeoHead } from "@/lib/api/users";
import { useProject, useProjects } from "@/lib/api/projects";
import {
  ACTION_TRIGGERED_FROM_OPTIONS,
  useCreateAction,
  type ActionLevel,
  type ActionPriority,
  type ActionTriggeredFrom,
} from "@/lib/api/actions";
import { usePageBanner } from "@/stores/page-banner";
import { useSession } from "@/stores/session";

const LEVELS: ActionLevel[] = ["GEO", "ACCOUNT", "PROJECT"];
const LEVEL_LABEL: Record<ActionLevel, string> = { GEO: "Geo Review", ACCOUNT: "Account Review", PROJECT: "Project Review" };

const PRIORITIES = [
  { value: "CRITICAL", label: "Critical" },
  { value: "HIGH", label: "High" },
  { value: "MEDIUM", label: "Medium" },
  { value: "LOW", label: "Low" },
] as const;

type ValueOption = { id: string; name: string };

export function ActionCreateView({
  level: initialLevel,
  id: initialId,
  onDone,
  targetPicker,
}: {
  level: ActionLevel;
  id: string;
  name: string;
  onDone: () => void;
  // Replaces the locked Level/Value combos with the caller's own editable
  // picker (Action Tracking Dashboard, which has no fixed screen context).
  targetPicker?: React.ReactNode;
}) {
  const { data: geos = [] } = useGeos();
  const { data: accounts = [] } = useAccounts();
  const { data: projects = [] } = useProjects();
  const sessionUser = useSession((s) => s.user);

  // Level/Value are locked to the screen's context (initialLevel/initialId),
  // not user-editable: the list/summary the user lands back on after creating
  // (ActionListView, via ActionTrackerDrawer) is always scoped to that same
  // fixed level+id, never to whatever the form's combos are set to. Letting
  // them diverge meant an action created for a different level/entity than
  // the screen's context would post under that other entity and never show
  // up in the list the user just came from. So both combos below render
  // disabled, always reflecting the screen's own context.
  const geoOptions: ValueOption[] = geos.map((g) => ({ id: g.id, name: g.name }));
  const accountOptions: ValueOption[] = accounts.map((a) => ({ id: a.id, name: a.name }));
  const projectOptions: ValueOption[] = projects.map((p) => ({ id: p.id, name: p.project_name || p.project_code }));

  const optionsForLevel = (l: ActionLevel): ValueOption[] =>
    l === "GEO" ? geoOptions : l === "ACCOUNT" ? accountOptions : projectOptions;

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  // "" = follow derivedOwnerId; ownerTouched flips once the user picks someone.
  const [ownerId, setOwnerId] = React.useState("");
  const [ownerTouched, setOwnerTouched] = React.useState(false);
  const [dueDate, setDueDate] = React.useState("");
  const [priority, setPriority] = React.useState<ActionPriority>("HIGH");
  const [triggeredFrom, setTriggeredFrom] = React.useState<ActionTriggeredFrom | "">("");
  const [errors, setErrors] = React.useState<{ title?: string; due_date?: string; value?: string }>({});

  const currentOptions = optionsForLevel(initialLevel);
  const selectedValue = currentOptions.find((o) => o.id === initialId);

  const { data: project } = useProject(initialLevel === "PROJECT" ? initialId || null : null);
  const { data: geoHead } = useGeoHead(initialLevel === "GEO" ? initialId || null : null);
  const { data: accountHead } = useAccountHead(initialLevel === "ACCOUNT" ? initialId || null : null);
  const createAction = useCreateAction(initialLevel, initialId || null);
  const showError = usePageBanner((s) => s.showError);
  const showSuccess = usePageBanner((s) => s.showSuccess);

  // action_by_id is mandatory (design-reference/action-table-design.md): no
  // blank "Unassigned" option. Default the owner from the entity itself —
  // Geo Owner (GEO) / Account Head (ACCOUNT) / Project Manager (PROJECT) —
  // falling back to the creator when that role isn't mapped yet. Overridable.
  const derivedOwnerId =
    (initialLevel === "PROJECT"
      ? project?.project_manager_id
      : initialLevel === "GEO"
        ? geoHead?.id
        : accountHead?.id) ||
    sessionUser?.id ||
    "";

  // Commit the derived default into the actual select value once it resolves
  // (the lookups above are async) so the "Assign To" combo is always
  // populated — never left blank while project / geo-head / account-head load.
  React.useEffect(() => {
    if (!ownerTouched && derivedOwnerId) setOwnerId(derivedOwnerId);
  }, [derivedOwnerId, ownerTouched]);

  const submit = () => {
    const nextErrors: typeof errors = {};
    if (!title.trim()) nextErrors.title = "Title is required.";
    if (!dueDate) nextErrors.due_date = "Due date is required.";
    if (!initialId) nextErrors.value = `Pick a ${LEVEL_LABEL[initialLevel]} entity.`;
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    createAction.mutate(
      {
        title: title.trim(),
        description: description.trim() || null,
        priority,
        triggered_from: triggeredFrom || null,
        action_by_id: ownerId || derivedOwnerId || null,
        due_date: dueDate,
      },
      {
        onSuccess: () => {
          showSuccess("Action created.");
          onDone();
        },
        onError: (err) => showError(err instanceof Error ? err.message : "Failed to create action."),
      }
    );
  };

  // Compact layout (with a caller-supplied targetPicker, i.e. the wide Action
  // Tracking Dashboard drawer): fields paired two per row and the buttons
  // pinned to the drawer bottom so they're always visible.
  const compact = targetPicker !== undefined;

  return (
    <div className={compact ? "flex flex-col gap-4 px-6 pt-5" : "flex flex-col gap-5 p-6"}>
      {compact ? null : (
        <p className="text-xs text-slate-400">
          Source: {LEVEL_LABEL[initialLevel]} <span className="mx-1">›</span> {selectedValue?.name ?? "—"}
        </p>
      )}

      {targetPicker ?? (
      <div className="grid grid-cols-2 gap-4">
        <Field label="Level" htmlFor="action-level" badge={<MandatoryBadge />}>
          <NativeSelect id="action-level" value={initialLevel} disabled>
            {LEVELS.map((l) => (
              <option key={l} value={l}>
                {l.charAt(0) + l.slice(1).toLowerCase()}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={LEVEL_LABEL[initialLevel].replace(" Review", "")} htmlFor="action-value" badge={<MandatoryBadge />} error={errors.value}>
          <NativeSelect id="action-value" value={initialId} disabled>
            {currentOptions.length === 0 ? <option value="">None available</option> : null}
            {currentOptions.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      )}
      {targetPicker && errors.value ? <p className="-mt-3 text-xs text-red-600">{errors.value}</p> : null}

      <Field label="Action Title" htmlFor="action-title" badge={<MandatoryBadge />} error={errors.title}>
        <Input id="action-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs to happen?" />
      </Field>

      <Field label="Description" htmlFor="action-description">
        <Textarea
          id="action-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={compact ? 2 : 3}
          placeholder="Add more detail (optional)"
        />
      </Field>

      <PairRow compact={compact}>
      <Field label="Assign To" htmlFor="action-owner" badge={<MandatoryBadge />}>
        <ResourcePicker
          id="action-owner"
          value={ownerId || derivedOwnerId || null}
          onChange={(id) => {
            setOwnerTouched(true);
            setOwnerId(id ?? "");
          }}
          // Only the session user's own name is known without a lookup; for
          // anyone else (a derived project PM / geo head, or a picked person)
          // let the picker resolve the name by id.
          initialLabel={
            (ownerId || derivedOwnerId) === sessionUser?.id
              ? sessionUser?.full_name
              : undefined
          }
          placeholder="Search people…"
        />
      </Field>

      <Field label="Due Date" htmlFor="action-due-date" badge={<MandatoryBadge />} error={errors.due_date}>
        <Input id="action-due-date" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
      </Field>
      </PairRow>

      <PairRow compact={compact}>
      <Field label="Priority">
        <Segmented options={PRIORITIES} value={priority} onChange={setPriority} className="w-full" />
      </Field>

      <Field label="Action Triggered From" htmlFor="action-triggered-from">
        <NativeSelect
          id="action-triggered-from"
          value={triggeredFrom}
          onChange={(e) => setTriggeredFrom(e.target.value as ActionTriggeredFrom | "")}
        >
          <option value="">Select…</option>
          {ACTION_TRIGGERED_FROM_OPTIONS.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </NativeSelect>
      </Field>
      </PairRow>

      <div
        className={
          compact
            ? "sticky bottom-0 -mx-6 mt-1 flex justify-end gap-3 border-t border-slate-200 bg-white px-6 py-4"
            : "mt-2 flex justify-end gap-3"
        }
      >
        <Button variant="outline" onClick={onDone} disabled={createAction.isPending}>
          Cancel
        </Button>
        <Button
          onClick={submit}
          disabled={createAction.isPending || !initialId}
          className="gap-2"
        >
          {createAction.isPending ? <ButtonSpinner /> : null}
          Create Action
        </Button>
      </div>
    </div>
  );
}

// Two fields side by side in the compact layout; stacked (unchanged) otherwise.
function PairRow({ compact, children }: { compact: boolean; children: React.ReactNode }) {
  return compact ? <div className="grid grid-cols-2 gap-4">{children}</div> : <>{children}</>;
}
