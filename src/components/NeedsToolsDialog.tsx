/** Zamiast surowego błędu, gdy ktoś sięga po utwór z sieci bez skonfigurowanych narzędzi. */
export function NeedsToolsDialog({ reason, onConfigure, onClose }: { reason: string; onConfigure: () => void; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/70" onClick={onClose}>
      <div role="alertdialog" className="w-[28rem] space-y-3 rounded-xl border border-line bg-elevated p-4 text-sm" onClick={(e) => e.stopPropagation()}>
        <p className="font-semibold">{reason}</p>
        <p className="text-xs text-zinc-400">Pliki z dysku działają bez tego. Dodanie źródeł zewnętrznych zajmuje chwilę.</p>
        <div className="flex justify-end gap-2">
          <button className="btn" onClick={onClose}>Nie teraz</button>
          <button className="btn btn-on" autoFocus onClick={onConfigure}>Skonfiguruj źródła zewnętrzne</button>
        </div>
      </div>
    </div>
  );
}
