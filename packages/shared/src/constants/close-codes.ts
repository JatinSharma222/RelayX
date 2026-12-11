/** Why the gateway closed a connection (4000–4999 are free for applications to use). */
export const CloseCodes = {
  /** The session ended: signed out here or from another device, or expired. */
  SESSION_ENDED: 4001,
} as const;
