// Auswahlkarte (Radio) für Assistent und Einstellungen; ohne JavaScript voll bedienbar.
// `selected`: Inhalt, der bei gewählter Karte den Text ersetzt (z. B. Ergebnis mit „Ändern“).
export function OptionCard({
  name,
  value,
  checked,
  title,
  text,
  disabled,
  wizard,
  id,
  selected,
}: {
  name: string;
  value: string;
  checked: boolean;
  title: string;
  text: string;
  disabled?: boolean;
  wizard?: boolean;
  id?: string;
  selected?: unknown;
}) {
  return (
    <label
      class={`group/oc card card-border bg-base-100 border-base-300 p-4 flex-row items-start gap-3 pointer-coarse:min-h-11 has-[input:checked:not(:focus-visible)]:outline-transparent has-focus-visible:outline-2 has-focus-visible:outline-primary ${disabled ? "opacity-70" : "cursor-pointer hover:border-primary"} has-checked:border-primary has-checked:bg-primary/5`}
    >
      <input
        type="radio"
        name={name}
        value={value}
        id={id}
        checked={checked}
        disabled={disabled}
        class="radio radio-sm mt-1"
        {...(wizard ? { "data-wizard-input": true } : {})}
      />
      <span class="flex flex-col flex-1 min-w-0">
        <span class="font-medium">{title}</span>
        <span class={`text-sm opacity-70${selected ? " group-has-[input:checked]/oc:hidden" : ""}`}>
          {text}
        </span>
        {selected ? (
          <span class="hidden group-has-[input:checked]/oc:block">{selected as never}</span>
        ) : null}
      </span>
    </label>
  );
}
