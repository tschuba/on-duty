// Verleih lesen: lending:manage schließt lending:read ein (wie cash:manage das Lesen der Kasse).
export const LENDING_READ = ["lending:read", "lending:manage"] as const;
export const canReadLending = (perms: Set<string>): boolean =>
  LENDING_READ.some((p) => perms.has(p));
