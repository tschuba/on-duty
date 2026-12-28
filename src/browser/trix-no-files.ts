// Keine Dateianhänge in Trix-Feldern: Drop/Paste per trix-file-accept blockieren (der Button ist per CSS ausgeblendet).

export {};

type TrixWindow = Window & { __trixNoFilesBound?: boolean };

const w = window as TrixWindow;
if (!w.__trixNoFilesBound) {
  w.__trixNoFilesBound = true;
  document.addEventListener("trix-file-accept", (e) => e.preventDefault());
}
