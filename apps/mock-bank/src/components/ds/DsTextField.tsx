import FormControl from '@mui/material/FormControl';
import FormHelperText from '@mui/material/FormHelperText';
import OutlinedInput from '@mui/material/OutlinedInput';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

export interface DsTextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  name?: string;
  testId?: string;
  type?: string;
  placeholder?: string;
  /** Error text. When set, the field is marked invalid. */
  error?: string | null;
  helperText?: string;
  maxLength?: number;
  inputMode?: 'text' | 'numeric' | 'decimal' | 'tel' | 'email';
  required?: boolean;
  startAdornment?: ReactNode;
  endAdornment?: ReactNode;
}

/**
 * The sample bank's own text field. Like the real app's design layer, the visible label is
 * plain text above the input: there is no <label>, no aria-label and no generated id, so
 * nothing in the DOM links the label to the input (SITE_NOTES section 1).
 */
export function DsTextField(props: DsTextFieldProps) {
  const { label, value, onChange, onBlur, name, testId, type, placeholder, error, helperText, maxLength, inputMode, required } = props;
  return (
    <FormControl fullWidth error={Boolean(error)} data-uds-component="TextField">
      <Typography variant="body2" component="span" sx={{ mb: 0.5, fontWeight: 500 }}>
        {label}
      </Typography>
      <OutlinedInput
        size="small"
        value={value}
        type={type ?? 'text'}
        name={name}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        startAdornment={props.startAdornment}
        endAdornment={props.endAdornment}
        inputProps={{ 'data-testid': testId, maxLength, inputMode, 'aria-required': required || undefined }}
      />
      {(error || helperText) && <FormHelperText>{error ?? helperText}</FormHelperText>}
    </FormControl>
  );
}
