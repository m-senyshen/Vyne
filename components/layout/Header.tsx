export function Header() {
  return (
    <header className="border-b border-[color:var(--panel-border)] bg-white/70 px-6 py-4 backdrop-blur">
      <div className="mx-auto flex max-w-[1600px] items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-[color:var(--accent)]">
            Sunlight Mapping MVP
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Vyne</h1>
        </div>
      </div>
    </header>
  );
}
