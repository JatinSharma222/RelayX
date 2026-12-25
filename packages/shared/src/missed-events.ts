const RETRY_MS = 1_000;

/**
 * For when publishing a room event failed: tells the gateways, as soon as Redis
 * can be reached, that something is missing. They then re-read the database
 * rather than get the event again, so nothing is ever delivered twice.
 *
 * `announce` publishes EVENTS_MISSED. Returns a function to call after each failure.
 */
export function createMissedEventsNotice(announce: () => Promise<unknown>): () => void {
  let missed = false;
  let running = false;

  async function run(): Promise<void> {
    running = true;
    while (missed) {
      missed = false; // a failure from here on needs another announcement
      try {
        await announce();
      } catch {
        missed = true;
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    }
    running = false;
  }

  return () => {
    missed = true;
    if (!running) void run();
  };
}
