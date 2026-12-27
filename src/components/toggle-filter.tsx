export type ToggleItem = { label: string; checked: boolean; disabled?: boolean; href: string };

export function ToggleFilter({ items }: { items: ToggleItem[] }) {
  return (
    <>
      {items.map((i) => (
        <label key={i.label} class="flex items-center gap-2 min-h-11 cursor-pointer">
          <input
            type="checkbox"
            class="toggle toggle-primary"
            checked={i.checked}
            disabled={i.disabled}
            data-href={i.href}
          />
          <span class="text-sm">{i.label}</span>
        </label>
      ))}
      <script src="/js/toggle-filter.min.js" defer />
    </>
  );
}
