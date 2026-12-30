import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import { Link } from 'react-router';

const BUTTON = 'min-h-11 rounded-lg px-5 py-2.5 font-semibold aria-disabled:opacity-60';
const PRIMARY = `${BUTTON} bg-ink text-white hover:bg-ink-soft`;
const SECONDARY = `${BUTTON} border border-edge hover:bg-wash`;

interface ButtonProps extends ComponentProps<'button'> {
  secondary?: boolean;
  pending?: boolean;
}

export function Button({ secondary = false, pending = false, ...props }: ButtonProps) {
  // aria-disabled, unlike disabled, keeps keyboard focus on the button while it waits.
  return (
    <button
      type="button"
      aria-disabled={pending}
      className={secondary ? SECONDARY : PRIMARY}
      {...props}
    />
  );
}

export function ButtonLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className={`${PRIMARY} inline-block`}>
      {children}
    </Link>
  );
}

export function TextLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="font-semibold underline underline-offset-4 hover:decoration-2">
      {children}
    </Link>
  );
}

interface FieldProps extends ComponentProps<'input'> {
  label: string;
  name: string;
  hint?: string;
  error?: string;
}

export function Field({ label, hint, error, type = 'text', ...props }: FieldProps) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const isPassword = type === 'password';
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');

  return (
    <div>
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="text-ink-soft">
          {hint}
        </p>
      )}
      <div className="relative mt-1.5">
        <input
          id={id}
          type={isPassword && shown ? 'text' : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={`min-h-11 w-full rounded-lg border px-3 py-2 ${
            error ? 'border-2 border-problem' : 'border-edge'
          } ${isPassword ? 'pr-20' : ''}`}
          {...props}
        />
        {isPassword && (
          <button
            type="button"
            aria-label={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
            className="absolute inset-y-0 right-0 rounded-lg px-4 font-semibold underline underline-offset-4"
            onClick={() => setShown(!shown)}
          >
            {shown ? 'Hide' : 'Show'}
          </button>
        )}
      </div>
      {error && (
        <p id={`${id}-error`} className="mt-1.5 font-semibold text-problem">
          {error}
        </p>
      )}
    </div>
  );
}

/** Stays on the page while empty, so screen readers notice when a message appears. */
export function Problem({ children }: { children?: ReactNode }) {
  return (
    <div role="alert">
      {children && (
        <p className="rounded-lg border-2 border-problem px-4 py-3 font-semibold text-problem">
          {children}
        </p>
      )}
    </div>
  );
}
