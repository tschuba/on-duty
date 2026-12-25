import { t } from "../i18n/index.js";
import { Icon } from "./icon.js";

// Gemeinsam für Konto-Popover (Desktop) und Drawer (Mobil). Zustand steckt in <html data-theme> bzw. data-decoration.
export const ThemeSwitch = () => (
  <div class="join" role="group" aria-label={t("common.theme")}>
    {(
      [
        ["light", "icon-[tabler--sun]"],
        ["auto", "icon-[tabler--device-desktop]"],
        ["dark", "icon-[tabler--moon]"],
      ] as const
    ).map(([m, icon]) => (
      <button
        type="button"
        data-theme-opt={m}
        title={t(`common.theme.${m}`)}
        aria-label={t(`common.theme.${m}`)}
        class="theme-opt join-item btn btn-sm btn-outline border-base-300"
        onclick={`var m="${m}",d=document.documentElement;try{m==="auto"?(localStorage.removeItem("theme"),delete d.dataset.theme):(localStorage.setItem("theme",m),d.dataset.theme=m)}catch(e){}`}
      >
        <Icon name={icon} class="h-5 w-5" />
      </button>
    ))}
  </div>
);

export const DecorationToggle = () => (
  <input
    type="checkbox"
    class="toggle toggle-sm"
    data-decoration-toggle
    checked
    onchange="try{this.checked?localStorage.removeItem('decoration'):localStorage.setItem('decoration','off')}catch(e){};document.documentElement.dataset.decoration=this.checked?'':'off'"
  />
);
