interface PasswordRequirementsProps {
  password: string;
}

export function PasswordRequirements({ password }: PasswordRequirementsProps) {
  const rules = [
    { label: 'At least 8 characters', met: password.length >= 8 },
    { label: 'One lowercase letter (a–z)', met: /[a-z]/.test(password) },
    { label: 'One uppercase letter (A–Z)', met: /[A-Z]/.test(password) },
    { label: 'One number (0–9)', met: /[0-9]/.test(password) },
    { label: 'One special character', met: /[^A-Za-z0-9]/.test(password) },
  ];

  return (
    <div className="rounded-xl border border-border/80 bg-background/80 px-3.5 py-2.5 shadow-neu-inset">
      <p className="font-sratome text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
        Password Requirements
      </p>
      <ul className="mt-1.5 grid grid-cols-1 gap-1 text-[11px] font-sans sm:grid-cols-2">
        {rules.map((rule) => (
          <li
            key={rule.label}
            className={
              rule.met
                ? 'font-semibold text-[#2E7D5E] dark:text-[#3EB386]'
                : 'text-muted-foreground'
            }
          >
            {rule.met ? '✓ ' : '• '}
            {rule.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
