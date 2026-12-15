// Registry for fire-and-forget work (mails). The shutdown waits for it, so a SIGTERM does not drop mails mid-send.
const pending = new Set<Promise<unknown>>();

/** Registers a background task and returns it unchanged. A rejection stays the caller's to handle. */
export function track<T>(task: Promise<T>): Promise<T> {
  pending.add(task);
  const done = () => {
    pending.delete(task);
  };
  task.then(done, done);
  return task;
}

export function pendingCount(): number {
  return pending.size;
}

/** Waits until all tracked tasks have settled or `ms` has passed. Returns how many were still running. */
export async function drainBackground(ms: number): Promise<number> {
  if (!pending.size) return 0;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, Math.max(0, ms));
  });
  await Promise.race([Promise.allSettled([...pending]).then(() => undefined), timeout]);
  clearTimeout(timer);
  return pending.size;
}
