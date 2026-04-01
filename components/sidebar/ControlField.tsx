type ControlFieldProps = {
  label: string;
  children: React.ReactNode;
};

export function ControlField({ label, children }: ControlFieldProps) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-medium text-[color:var(--muted)]">{label}</span>
      {children}
    </label>
  );
}
