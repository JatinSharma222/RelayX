import type { ServerRole } from './types/server';

/**
 * What each server role may do. The API and gateway enforce this; the web
 * client only uses it to decide which controls to show.
 */
const ALLOWED = {
  /** Create, edit and delete channels. */
  MANAGE_CHANNELS: ['OWNER', 'ADMIN'],
  /** See and reset the invite code. */
  MANAGE_INVITES: ['OWNER', 'ADMIN'],
  /** Delete other people's messages. */
  MODERATE_MESSAGES: ['OWNER', 'ADMIN'],
  /** Promote to admin, demote, and hand the server to someone else. */
  MANAGE_ROLES: ['OWNER'],
  DELETE_SERVER: ['OWNER'],
} as const satisfies Record<string, readonly ServerRole[]>;

export type ServerPermission = keyof typeof ALLOWED;

export function can(role: ServerRole | null | undefined, permission: ServerPermission): boolean {
  return role != null && (ALLOWED[permission] as readonly ServerRole[]).includes(role);
}

/** Roles that `role` may remove from the server: always below its own. */
export function kickableRoles(role: ServerRole | null | undefined): ServerRole[] {
  if (role === 'OWNER') return ['ADMIN', 'MEMBER'];
  if (role === 'ADMIN') return ['MEMBER'];
  return [];
}
