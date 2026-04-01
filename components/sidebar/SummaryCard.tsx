type SummaryCardProps = {
  eyebrow: string;
  title: string;
  description?: string;
};

export function SummaryCard({ eyebrow, title, description }: SummaryCardProps) {
  return (
    <article className="rounded-2xl border border-[color:var(--panel-border)] bg-white/88 p-4 shadow-sm">
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--muted)]">
        {eyebrow}
      </p>
      <p className="mt-3 text-base font-semibold text-slate-900">{title}</p>
      {description ? (
        <p className="mt-2 text-sm leading-6 text-[color:var(--muted)]">{description}</p>
      ) : null}
    </article>
  );
}
