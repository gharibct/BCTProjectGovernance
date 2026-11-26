import type { RoleCode } from "@/lib/api/auth";
import type { Action, ActionLevel } from "@/lib/api/actions";

// Mirrors backend/app/api/v1/endpoints/actions.py's per-level write gate —
// client-side gating is defense in depth only, the server enforces this for
// real. Kept here (not duplicated per component) since v1 had this literal
// array copy-pasted across list/create/detail views.
const WRITE_ROLES: Record<ActionLevel, readonly RoleCode[]> = {
  GEO: ["GEO_HEAD", "CXO", "ADMIN"],
  ACCOUNT: ["ACCOUNT_MANAGER", "GEO_HEAD", "ADMIN"],
  PROJECT: ["PROJECT_MANAGER", "ACCOUNT_MANAGER", "ADMIN"],
};

// Editing an existing action (PUT) — the server's per-level write gate.
export function canEditAction(level: ActionLevel, roleCode: RoleCode | undefined): boolean {
  return !!roleCode && WRITE_ROLES[level].includes(roleCode);
}

// Raising a new action. The server leaves creation open to any signed-in user;
// in the UI it's the level's write roles plus Delivery Excellence, which may
// raise actions at any level but not edit others' (see canEditAction).
export function canCreateAction(level: ActionLevel, roleCode: RoleCode | undefined): boolean {
  return canEditAction(level, roleCode) || roleCode === "DELIVERY_EXCELLENCE";
}

// Which Levels the Action Tracking Dashboard (frontend/src/components/actions/
// action-tracking-drawer.tsx) offers per role — separate from WRITE_ROLES above (that
// gates creating/editing at a level; this gates which levels are even
// browsable). PM only ever deals with their own Projects; Delivery Manager
// adds Account; Geo Head and CXO get all three. Delivery Excellence also
// gets all three: DE can browse and raise actions (canCreateAction) but is
// absent from WRITE_ROLES, so canEditAction stays false for DE — it can still
// transition actions assigned to it (owner bypass). Admin isn't in
// this map — no standalone Actions entry (no operational allocation to act
// under).
const LEVELS_BY_ROLE: Partial<Record<RoleCode, readonly ActionLevel[]>> = {
  PROJECT_MANAGER: ["PROJECT"],
  ACCOUNT_MANAGER: ["ACCOUNT", "PROJECT"],
  GEO_HEAD: ["GEO", "ACCOUNT", "PROJECT"],
  CXO: ["GEO", "ACCOUNT", "PROJECT"],
  DELIVERY_EXCELLENCE: ["GEO", "ACCOUNT", "PROJECT"],
};

export function actionLevelsForRole(roleCode: RoleCode | undefined): readonly ActionLevel[] {
  return (roleCode && LEVELS_BY_ROLE[roleCode]) || [];
}

// A transition (start/complete/close/cancel/comment) is allowed for the
// action's own assignee regardless of role, or for anyone who'd pass the
// level's write gate — matches actions.py's _owner_or().
export function canTransitionAction(
  level: ActionLevel,
  action: Pick<Action, "action_by_id">,
  userId: string | undefined,
  roleCode: RoleCode | undefined
): boolean {
  if (!!userId && userId === action.action_by_id) return true;
  return canEditAction(level, roleCode);
}
