import { useEffect, useState } from 'react';

type Estimate = typeof import('./estimate-password-strength').estimatePasswordStrength;
const labels = ['Weak', 'Weak', 'Fair', 'Strong', 'Very strong'] as const;

export function PasswordStrengthMeter({
  password,
  minimumLength,
}: {
  password: string;
  minimumLength: number;
}) {
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  useEffect(() => {
    let mounted = true;
    // Load dictionaries for this form only. Reset still works if the meter cannot load.
    void import('./estimate-password-strength').then(
      ({ estimatePasswordStrength }) => {
        if (mounted) setEstimate(() => estimatePasswordStrength);
      },
      () => undefined,
    );
    return () => {
      mounted = false;
    };
  }, []);

  const tooShort = [...password].length < minimumLength;
  let score: ReturnType<Estimate> | null = null;
  if (password)
    score = tooShort || /^\s*\d+\s*$/.test(password) ? 0 : (estimate?.(password) ?? null);
  return (
    <div className="email-password-strength" data-weak={score !== null && score < 2}>
      <p role="status">Password strength{score === null ? '' : ': ' + labels[score]}</p>
      <div className="email-password-strength-track" aria-hidden="true">
        <span style={{ width: score === null ? '0%' : `${(score + 1) * 20}%` }} />
      </div>
      {!tooShort && score !== null && score < 3 && <p>Try adding a few unrelated words.</p>}
    </div>
  );
}
