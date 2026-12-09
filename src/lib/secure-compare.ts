import { timingSafeEqual } from "node:crypto";

// Constant-time string comparison. Both sides are padded to the same length so timingSafeEqual accepts them;
// the length check is folded in afterwards, so the comparison time does not depend on where inputs differ.
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  const len = Math.max(x.length, y.length, 1);
  const px = Buffer.alloc(len);
  const py = Buffer.alloc(len);
  x.copy(px);
  y.copy(py);
  return timingSafeEqual(px, py) && x.length === y.length;
}
