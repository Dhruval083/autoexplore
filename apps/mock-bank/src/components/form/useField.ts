import { useCallback, useState } from 'react';
import { useI18n } from '../../app/i18n';
import type { FieldRule } from '../../data/fieldRules';
import type { StringKey } from '../../i18n/strings';

export interface Field {
  value: string;
  setValue: (value: string) => void;
  /** Empties the field and hides its error again. */
  reset: () => void;
  /** What the rule says about the current value, whether or not it is shown yet. */
  errorKey: StringKey | null;
  valid: boolean;
  /** Props for DsTextField. The error text appears once the field was typed in or left. */
  bind: {
    value: string;
    onChange: (value: string) => void;
    onBlur: () => void;
    error: string | null;
  };
}

/**
 * State of one text field: its value, its rule and whether its error is visible yet.
 * The rule is evaluated on every render, so it may depend on other fields of the same form.
 */
export function useField(rule: FieldRule, initial = '', transform?: (value: string) => string): Field {
  const { t } = useI18n();
  const [value, setValue] = useState(initial);
  const [touched, setTouched] = useState(false);
  const errorKey = rule(value);

  const onChange = useCallback(
    (next: string) => {
      setValue(transform ? transform(next) : next);
      setTouched(true);
    },
    [transform],
  );
  const onBlur = useCallback(() => setTouched(true), []);
  const reset = useCallback(() => {
    setValue(initial);
    setTouched(false);
  }, [initial]);

  return {
    value,
    setValue,
    reset,
    errorKey,
    valid: errorKey === null,
    bind: { value, onChange, onBlur, error: touched && errorKey ? t(errorKey) : null },
  };
}
