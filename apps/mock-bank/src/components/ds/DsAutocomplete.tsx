import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';

export interface DsAutocompleteProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
  placeholder?: string;
  testId?: string;
  error?: string | null;
}

/** Material UI's Autocomplete with the sample bank's plain-text label above it. */
export function DsAutocomplete({ label, value, onChange, options, placeholder, testId, error }: DsAutocompleteProps) {
  return (
    <Box data-uds-component="Autocomplete">
      <Typography variant="body2" component="span" sx={{ display: 'block', mb: 0.5, fontWeight: 500 }}>
        {label}
      </Typography>
      <Autocomplete
        size="small"
        options={options}
        value={value === '' ? null : value}
        onChange={(_, selected) => onChange(selected ?? '')}
        renderInput={(params) => (
          <TextField
            {...params}
            placeholder={placeholder}
            error={Boolean(error)}
            helperText={error ?? undefined}
            inputProps={{ ...params.inputProps, 'data-testid': testId }}
          />
        )}
      />
    </Box>
  );
}
