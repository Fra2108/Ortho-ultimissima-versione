import { useEffect, useId, useRef } from 'react';

interface AnimatedCheckboxProps {
  id?: string;
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel?: string;
  className?: string;
  label?: React.ReactNode;
  testId?: string;
}

/**
 * Shared accessible animated square checkbox (Consegna 02 §4):
 * - Native <input type="checkbox"> underneath for keyboard Space & screen readers
 * - Center-out fill expansion (180 ms) + progressive checkmark stroke
 * - Static outer square, mixed/indeterminate dash state, prefers-reduced-motion safe
 */
export function AnimatedCheckbox({
  id,
  checked,
  indeterminate = false,
  disabled = false,
  onChange,
  ariaLabel,
  className = '',
  label,
  testId,
}: AnimatedCheckboxProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  const stateClass = indeterminate
    ? 'is-indeterminate'
    : checked
      ? 'is-checked'
      : '';

  const control = (
    <span className={`ol-cb-root ${stateClass} ${disabled ? 'is-disabled' : ''}`}>
      <input
        ref={inputRef}
        id={inputId}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={label ? undefined : ariaLabel}
        data-testid={testId}
        onChange={(e) => onChange(e.target.checked)}
        className="ol-cb-input"
      />
      <span className="ol-cb-box" aria-hidden="true">
        <span className="ol-cb-fill" />
        <svg viewBox="0 0 16 16" className="ol-cb-svg">
          <path d="M3.5 8.4L6.7 11.4L12.6 4.8" className="ol-cb-check" />
          <line x1="4" y1="8" x2="12" y2="8" className="ol-cb-dash" />
        </svg>
      </span>
    </span>
  );

  if (!label) {
    return <span className={`inline-flex items-center ${className}`}>{control}</span>;
  }

  return (
    <label
      htmlFor={inputId}
      className={`inline-flex items-center gap-2 select-none ${
        disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
      } ${className}`}
    >
      {control}
      <span className="min-w-0 flex-1">{label}</span>
    </label>
  );
}
