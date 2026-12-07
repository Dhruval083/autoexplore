import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import FormHelperText from '@mui/material/FormHelperText';
import MenuItem from '@mui/material/MenuItem';
import MenuList from '@mui/material/MenuList';
import Popover from '@mui/material/Popover';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { ArrowDropDownIcon } from './icons';

export interface DsSelectOption {
  value: string;
  label: string;
}

export interface DsSelectProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: DsSelectOption[];
  placeholder?: string;
  testId?: string;
  name?: string;
  error?: string | null;
}

/**
 * The sample bank's own dropdown. It is NOT the stock Material UI Select: it is a button that
 * opens a popover with a list, the way a bank's design layer might build it. It keeps the
 * standard roles (combobox, listbox, option) and puts the untranslated value on each option in
 * `data-value`, so an option can be picked without reading its text.
 */
export function DsSelect({ label, value, onChange, options, placeholder, testId, name, error }: DsSelectProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const selected = options.find((option) => option.value === value);
  const open = Boolean(anchor);

  return (
    <Box data-uds-component="Select">
      <Typography variant="body2" component="span" sx={{ display: 'block', mb: 0.5, fontWeight: 500 }}>
        {label}
      </Typography>
      <ButtonBase
        className="DsSelect-trigger"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={error ? true : undefined}
        data-testid={testId}
        data-name={name}
        data-value={value}
        onClick={(event) => setAnchor(event.currentTarget)}
        sx={{
          width: '100%',
          justifyContent: 'space-between',
          border: 1,
          borderColor: error ? 'error.main' : 'grey.400',
          borderRadius: 1,
          px: 1.5,
          py: 1,
          bgcolor: 'background.paper',
          fontSize: '1rem',
          textAlign: 'left',
        }}
      >
        <Box component="span" sx={{ color: selected ? 'text.primary' : 'text.secondary' }}>
          {selected ? selected.label : (placeholder ?? '')}
        </Box>
        <ArrowDropDownIcon fontSize="small" />
      </ButtonBase>
      <Popover
        open={open}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { className: 'DsSelect-popup', sx: { minWidth: anchor?.clientWidth } } }}
      >
        <MenuList role="listbox" autoFocusItem>
          {options.map((option) => (
            <MenuItem
              key={option.value}
              role="option"
              aria-selected={option.value === value}
              selected={option.value === value}
              data-value={option.value}
              onClick={() => {
                onChange(option.value);
                setAnchor(null);
              }}
            >
              {option.label}
            </MenuItem>
          ))}
        </MenuList>
      </Popover>
      {error && <FormHelperText error>{error}</FormHelperText>}
    </Box>
  );
}
