import { describe, expect, it, vi } from "vitest";

vi.mock("@hono/node-server/conninfo", () => ({
  getConnInfo: () => ({ remote: { address: "192.0.2.1" } }),
}));
const { clientIp } = await import("../lib/client-ip.js");

const ctx = (xff?: string) =>
  ({ req: { header: (n: string) => (n === "x-forwarded-for" ? xff : undefined) } }) as any;

describe("clientIp", () => {
  it("Edge → T2: Besucher + interne Proxy-Adresse", () => {
    expect(clientIp(ctx("93.205.59.164, 10.0.22.1"))).toBe("93.205.59.164");
  });
  it("nur ein Proxy: Besucher allein", () => {
    expect(clientIp(ctx("93.205.59.164"))).toBe("93.205.59.164");
  });
  it("beliebig viele interne Proxys", () => {
    expect(clientIp(ctx("93.205.59.164, 10.0.22.1, 172.18.0.2, 192.168.178.69"))).toBe(
      "93.205.59.164",
    );
  });
  it("vom Client vorangestellte Fälschung wird ignoriert", () => {
    expect(clientIp(ctx("6.6.6.6, 93.205.59.164, 10.0.22.1"))).toBe("93.205.59.164");
  });
  it("IPv6 und IPv4-mapped", () => {
    expect(clientIp(ctx("2003:ca:2709:c400::1, 10.0.22.1"))).toBe("2003:ca:2709:c400::1");
    expect(clientIp(ctx("93.205.59.164, ::ffff:10.0.22.1"))).toBe("93.205.59.164");
    expect(clientIp(ctx("93.205.59.164, fd00::2"))).toBe("93.205.59.164");
  });
  it("nur private Adressen (LAN): erster Eintrag", () => {
    expect(clientIp(ctx("192.168.178.20, 10.0.22.1"))).toBe("192.168.178.20");
  });
  it("Unsinn im Header zählt als privat und wird übersprungen", () => {
    expect(clientIp(ctx("93.205.59.164, unknown"))).toBe("93.205.59.164");
  });
  it("ohne Header: Socket-Adresse", () => {
    expect(clientIp(ctx())).toBe("192.0.2.1");
  });
});
