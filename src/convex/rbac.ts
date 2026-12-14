/**
 * Role-based access control for the whole app.
 *
 * One place decides what a role can do. The Convex mutations check these
 * permissions on the server (see `requirePermission` in helpers.ts) and the
 * dashboards use the same table to hide tabs and buttons, so a hidden button
 * and a refused call can never drift apart.
 *
 * This file must stay free of server-only imports: the browser imports it too.
 */

/** Every role an account can hold. */
export const ROLES = {
  /** Full control: people, roles, setup, pricing, payments, templates. */
  ADMIN: "admin",
  /** Runs the station day to day: guns, queue, walk-ins, payment proofs. */
  OPERATOR: "operator",
  /** Staff driver. Books slots like any driver. */
  MEMBER: "member",
  /** Driver. Books slots. */
  USER: "user",
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

/** Every action the server can require. */
export const PERMISSIONS = {
  /** View, promote, demote, trash, restore and purge accounts. */
  USERS_MANAGE: "users:manage",
  /** Open/close guns, set maintenance, station layout. */
  STATIONS_MANAGE: "stations:manage",
  /** Cancel, force-start, prioritise, clear bays, issue move codes, queue. */
  BOOKINGS_MANAGE: "bookings:manage",
  /** Opening hours, slot length, queue size, notifications toggles, pricing. */
  SETTINGS_MANAGE: "settings:manage",
  /** Review transfer proofs, credit wallets, read wallet ledgers. */
  PAYMENTS_MANAGE: "payments:manage",
  /** Email templates, branding, push keys, notification history. */
  NOTIFICATIONS_MANAGE: "notifications:manage",
  /** Analytics and ops reports. */
  REPORTS_VIEW: "reports:view",
  /** Book a slot, check in by QR, charge, use the wallet. */
  BOOKINGS_SELF: "bookings:self",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const ALL_PERMISSIONS = Object.values(PERMISSIONS) as Permission[];

/** What each role can do. Admin is the only role that manages people and setup. */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  [ROLES.ADMIN]: ALL_PERMISSIONS,
  [ROLES.OPERATOR]: [
    PERMISSIONS.STATIONS_MANAGE,
    PERMISSIONS.BOOKINGS_MANAGE,
    PERMISSIONS.PAYMENTS_MANAGE,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.BOOKINGS_SELF,
  ],
  [ROLES.MEMBER]: [PERMISSIONS.BOOKINGS_SELF],
  [ROLES.USER]: [PERMISSIONS.BOOKINGS_SELF],
};

/** Human names for badges and role pickers. */
export const ROLE_LABELS: Record<Role, string> = {
  [ROLES.ADMIN]: "Admin",
  [ROLES.OPERATOR]: "Operator",
  [ROLES.MEMBER]: "Member",
  [ROLES.USER]: "Driver",
};

/** Short line under each role in the picker. */
export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  [ROLES.ADMIN]: "Everything, including people, roles and setup",
  [ROLES.OPERATOR]: "Runs the guns, queue, walk-ins and payment proofs",
  [ROLES.MEMBER]: "Staff driver: books and charges",
  [ROLES.USER]: "Driver: books and charges",
};

/** Roles in display order, most powerful first. */
export const ROLE_ORDER: Role[] = [
  ROLES.ADMIN,
  ROLES.OPERATOR,
  ROLES.MEMBER,
  ROLES.USER,
];

/** Narrow an arbitrary value (a DB string, a form value) to a role. */
export function isRole(value: unknown): value is Role {
  return ROLE_ORDER.includes(value as Role);
}

/** Role for a user row; accounts created before roles existed count as drivers. */
export function roleOf(role: string | null | undefined): Role {
  return isRole(role) ? role : ROLES.USER;
}

/** Every permission a role holds, as a plain list the browser can compare. */
export function permissionsFor(role: string | null | undefined): Permission[] {
  return [...ROLE_PERMISSIONS[roleOf(role)]];
}

/** True when the role holds the permission. */
export function can(
  role: string | null | undefined,
  permission: Permission,
): boolean {
  return ROLE_PERMISSIONS[roleOf(role)].includes(permission);
}

/** Admin or operator: both open the control dashboard. */
export function isStaffRole(role: string | null | undefined): boolean {
  const r = roleOf(role);
  return r === ROLES.ADMIN || r === ROLES.OPERATOR;
}
