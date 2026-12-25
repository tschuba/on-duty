// Schneefall und Schneedecke (Saison-Dekoration, siehe src/lib/seasons.ts und Layout).
// Das Layout liefert nur die leeren Hüllen (#snow, .snow-cover); Form und Flocken entstehen hier.
// Nutzer-Opt-out: localStorage "decoration" = "off" (setzt das Layout vorab als <html data-decoration="off">).

export {}; // Modul, damit Tests es importieren können; im Build wird es als IIFE gebündelt.

const root = document.documentElement;
const cover = document.querySelector<HTMLElement>(".snow-cover");
const path = document.getElementById("snow-cover-path");
const field = document.getElementById("snow");
const toggles = document.querySelectorAll<HTMLInputElement>("[data-decoration-toggle]");

try {
  for (const toggle of toggles) toggle.checked = localStorage.getItem("decoration") !== "off";
} catch {
  /* Speicher gesperrt */
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

function buildFlakes() {
  if (!field) return;
  const n = window.innerWidth < 768 ? 16 : 28;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < n; i++) {
    const far = Math.random() < 0.5;
    const f = document.createElement("i");
    f.className = "snow-flake";
    f.style.cssText =
      `--x:${rand(0, 100)}%;--s:${far ? rand(3, 4.5) : rand(5, 8)}px;--o:${far ? rand(0.55, 0.7) : rand(0.8, 0.95)};` +
      `--d:${far ? rand(14, 22) : rand(8, 13)}s;--dl:${-rand(0, 20)}s;--sw:${rand(3, 6)}s;--a:${rand(8, 28)}px;--bl:${far ? "0.4px" : "0"}`;
    frag.appendChild(f);
  }
  field.replaceChildren(frag);
}

// Kante der Schneedecke: abschnittsweise weiche Wellen (A) und Bogenreihen (B). Fester Startwert, damit die Form bei
// gleicher Breite stabil bleibt; Form und Maße entsprechen dem abgenommenen Mock (docs/mocks).
function buildCover() {
  if (!cover || !path) return;
  const svg = cover.querySelector("svg");
  const W = cover.clientWidth;
  const H = 32;
  const y = 8;
  if (!svg || !W) return;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  let seed = 5;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const R = (a: number, b: number) => a + rnd() * (b - a);
  let py = y;
  let x = -10;
  let d = `M-10 0V${y}`;
  let drift = rnd() < 0.5;
  while (x < W + 80) {
    // über den Rand hinaus, der Viewport schneidet ab
    if (drift) {
      const n = Math.round(R(4, 8));
      for (let i = 0; i < n; i++) {
        const w = R(30, 50);
        const ny = i % 2 === 0 ? R(y + 8, y + 19) : R(y + 1, y + 8);
        d += `C${x + w * 0.42} ${py} ${x + w * 0.58} ${ny} ${x + w} ${ny}`;
        py = ny;
        x += w;
      }
      const w = R(22, 50);
      d += `C${x + w * R(0.35, 0.5)} ${py} ${x + w * R(0.5, 0.65)} ${y} ${x + w} ${y}`;
      x += w;
      py = y;
    } else {
      const n = Math.round(R(3, 7));
      for (let i = 0; i < n; i++) {
        const edge = Math.min(i, n - 1 - i); // 0 = Randbogen: niedriger und breiter
        const k = edge === 0 ? R(0.3, 0.55) : edge === 1 ? R(0.6, 0.85) : R(0.9, 1.1);
        const w = R(16, 34) * (edge === 0 ? R(1.1, 1.5) : 1);
        const h = R(6, 13) * k;
        d += `A${w / 2} ${h} 0 0 0 ${x + w} ${y}`;
        x += w;
      }
      if (rnd() < 0.5) {
        const w = R(14, 30);
        const dy = y + R(1, 4);
        d += `C${x + w * 0.5} ${y} ${x + w * 0.5} ${dy} ${x + w} ${dy}`;
        x += w;
      }
      py = y;
    }
    drift = !drift;
  }
  path.setAttribute("d", `${d}V0Z`);
}

buildFlakes();
buildCover();
if (cover && "ResizeObserver" in window) new ResizeObserver(buildCover).observe(cover);
else addEventListener("resize", buildCover);

// Im Hintergrund-Tab nicht animieren.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) root.dataset.snowPaused = "";
  else delete root.dataset.snowPaused;
});
