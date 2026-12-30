import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';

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

export function ButtonLink({ children, ...props }: Pick<LinkProps, 'to' | 'state' | 'children'>) {
  return (
    <Link {...props} className={`${PRIMARY} inline-block`}>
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

interface FrameProps {
  label: string;
  hint?: ReactNode;
  error?: string;
}

interface ControlProps {
  id: string;
  className: string;
  'aria-invalid': true | undefined;
  'aria-describedby': string | undefined;
}

/** Puts a label, hint and error around a control, and connects them for screen readers. */
function Frame({
  label,
  hint,
  error,
  children,
}: FrameProps & { children: (props: ControlProps) => ReactNode }) {
  const id = useId();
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
        {children({
          id,
          className: `min-h-11 w-full rounded-lg border bg-white px-3 py-2 ${
            error ? 'border-2 border-problem' : 'border-edge'
          }`,
          'aria-invalid': error ? true : undefined,
          'aria-describedby': describedBy || undefined,
        })}
      </div>
      {error && (
        <p id={`${id}-error`} className="mt-1.5 font-semibold text-problem">
          {error}
        </p>
      )}
    </div>
  );
}

type FieldProps = FrameProps & ComponentProps<'input'> & { name: string };

export function Field({ label, hint, error, type = 'text', ...props }: FieldProps) {
  const [shown, setShown] = useState(false);
  const isPassword = type === 'password';

  return (
    <Frame label={label} hint={hint} error={error}>
      {({ className, ...control }) => (
        <>
          <input
            type={isPassword && shown ? 'text' : type}
            className={`${className} ${isPassword ? 'pr-20' : ''}`}
            {...control}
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
        </>
      )}
    </Frame>
  );
}

export function TextArea({
  label,
  hint,
  error,
  ...props
}: FrameProps & ComponentProps<'textarea'> & { name: string }) {
  return (
    <Frame label={label} hint={hint} error={error}>
      {(control) => <textarea rows={5} {...control} {...props} />}
    </Frame>
  );
}

export function Select({
  label,
  hint,
  error,
  children,
  ...props
}: FrameProps & ComponentProps<'select'> & { name: string }) {
  return (
    <Frame label={label} hint={hint} error={error}>
      {(control) => (
        <select {...control} {...props}>
          {children}
        </select>
      )}
    </Frame>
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
