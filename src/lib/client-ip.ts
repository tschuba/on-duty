import { BlockList, isIP } from "node:net";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";

// Eigene Proxys liegen in privaten Netzen (Docker, LAN, Loopback). Öffentliche Adressen gelten als Besucher.
const PRIVATE = new BlockList();
for (const [net, prefix] of [
  ["10.0.0.0", 8],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["100.64.0.0", 10],
] as const)
  PRIVATE.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
] as const)
  PRIVATE.addSubnet(net, prefix, "ipv6");

const isPrivate = (ip: string): boolean => {
  const v4mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  const addr = v4mapped ?? ip;
  const kind = isIP(addr);
  return kind === 0 ? true : PRIVATE.check(addr, kind === 4 ? "ipv4" : "ipv6");
};

/**
 * Client-IP für Rate-Limits. `X-Forwarded-For` ist eine Liste: jeder Proxy hängt die Adresse seines
 * Absenders hinten an, Einträge links davon kann der Client selbst setzen. Deshalb von rechts nach links
 * lesen und die eigenen Proxys (private Adressen) überspringen; der erste öffentliche Eintrag ist der
 * Besucher. Das funktioniert unabhängig davon, wie viele Proxys davor stehen. Voraussetzung: der
 * äußerste Proxy überschreibt den Header des Besuchers (Traefik ohne `forwardedHeaders.trustedIPs`).
 * Ohne öffentlichen Eintrag (z. B. Aufruf aus dem LAN): ganz links, sonst die Socket-Adresse.
 */
export function clientIp(c: Context): string {
  const parts = (c.req.header("x-forwarded-for") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) if (!isPrivate(parts[i]!)) return parts[i]!;
  if (parts.length) return parts[0]!;
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown";
  }
}
