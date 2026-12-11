// Auswahlkarte (Radio) für Assistent und Einstellungen; ohne JavaScript voll bedienbar.
export function OptionCard({ name, value, checked, title, text, disabled, wizard, id }: {
  name: string; value: string; checked: boolean; title: string; text: string; disabled?: boolean; wizard?: boolean; id?: string;
}) {
  return (
    <label class={`card card-border bg-base-100 border-base-300 p-4 flex-row items-start gap-3 pointer-coarse:min-h-11 has-[input:checked:not(:focus-visible)]:outline-transparent has-focus-visible:outline-2 has-focus-visible:outline-primary ${disabled ? "opacity-70" : "cursor-pointer hover:border-primary"} has-checked:border-primary has-checked:bg-primary/5`}>
      <input type="radio" name={name} value={value} id={id} checked={checked} disabled={disabled} class="radio radio-sm mt-1" {...(wizard ? { "data-wizard-input": true } : {})} />
      <span class="flex flex-col"><span class="font-medium">{title}</span><span class="text-sm opacity-70">{text}</span></span>
    </label>
  );
}
