import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Box from '@mui/material/Box';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControl from '@mui/material/FormControl';
import FormHelperText from '@mui/material/FormHelperText';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import MenuItem from '@mui/material/MenuItem';
import MenuList from '@mui/material/MenuList';
import OutlinedInput from '@mui/material/OutlinedInput';
import Select from '@mui/material/Select';
import Typography from '@mui/material/Typography';
import { useState, type HTMLAttributes } from 'react';
import type { DsSelectOption } from './DsSelect';
import { BuildingIcon, CloseIcon, ExpandMoreIcon, SearchIcon } from './icons';

export interface DsPickerGroup {
  id: string;
  label: string;
  options: DsSelectOption[];
}

export interface DsPickerProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  groups: DsPickerGroup[];
  placeholder: string;
  dialogTitle: string;
  searchPlaceholder: string;
  /** Shown in the dialog when the search matches nothing. */
  noMatch: string;
  /** The name of the dialog's close button, for screen readers. */
  closeLabel: string;
  testId?: string;
  error?: string | null;
}

/**
 * A dropdown that opens a dialog to pick from instead of a list, like the owner's "billing
 * organisation" field (DECISIONS B-56). The field is a stock Material UI Select whose own list
 * never opens: it calls `onOpen` when the mouse button goes down, and that opens the dialog.
 * The dialog has a search box on top and the options in groups that open and close, the first
 * one open at first. The options are menu items with no value of their own; only the field
 * holds the value. While a search is typed, every group with a match is open.
 */
export function DsPicker({ label, value, onChange, groups, placeholder, dialogTitle, searchPlaceholder, noMatch, closeLabel, testId, error }: DsPickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [openGroups, setOpenGroups] = useState<string[]>(groups[0] ? [groups[0].id] : []);

  const every = groups.flatMap((group) => group.options);
  const selected = every.find((option) => option.value === value);
  const words = search.trim().toLowerCase();
  const searching = words !== '';
  const shown = groups
    .map((group) => ({ ...group, options: group.options.filter((option) => option.label.toLowerCase().includes(words)) }))
    .filter((group) => group.options.length > 0);
  // The test id goes on the element that opens the dialog, as on the sample bank's own dropdown.
  const displayProps: HTMLAttributes<HTMLDivElement> & Record<string, string | undefined> = { 'data-testid': testId };

  const close = () => setOpen(false);
  const pick = (option: DsSelectOption) => {
    onChange(option.value);
    close();
  };
  const toggle = (id: string, isOpen: boolean) => setOpenGroups((now) => (isOpen ? [...now.filter((entry) => entry !== id), id] : now.filter((entry) => entry !== id)));

  // The dialog sits outside the FormControl: React context crosses its portal, and its search
  // box would otherwise count as a second input of the field.
  return (
    <>
      <FormControl fullWidth error={Boolean(error)} data-uds-component="Picker">
        <Typography variant="body2" component="span" sx={{ mb: 0.5, fontWeight: 500 }}>
          {label}
        </Typography>
        <Select
          size="small"
          value={value}
          open={false}
          onOpen={() => {
            setSearch('');
            setOpen(true);
          }}
          displayEmpty
          renderValue={() =>
            selected ? (
              selected.label
            ) : (
              <Box component="span" sx={{ color: 'text.secondary' }}>
                {placeholder}
              </Box>
            )
          }
          IconComponent={BuildingIcon}
          SelectDisplayProps={displayProps}
          inputProps={{ placeholder }}
        >
          {/* Never shown: the dialog is the list. They let the Select know its values. */}
          {every.map((option) => (
            <MenuItem key={option.value} value={option.value}>
              {option.label}
            </MenuItem>
          ))}
        </Select>
        {error && <FormHelperText>{error}</FormHelperText>}
      </FormControl>
      <Dialog open={open} onClose={close} fullWidth maxWidth="sm" scroll="paper">
        <DialogTitle sx={{ pr: 6 }}>
          {dialogTitle}
          <IconButton aria-label={closeLabel} onClick={close} sx={{ position: 'absolute', right: 8, top: 8 }}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          <OutlinedInput
            size="small"
            fullWidth
            autoFocus
            placeholder={searchPlaceholder}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            endAdornment={
              <InputAdornment position="end">
                <SearchIcon fontSize="small" />
              </InputAdornment>
            }
            sx={{ mb: 2 }}
          />
          {shown.length === 0 && <Typography color="text.secondary">{noMatch}</Typography>}
          {shown.map((group) => (
            <Accordion
              key={group.id}
              disableGutters
              elevation={0}
              expanded={searching || openGroups.includes(group.id)}
              onChange={(_event, isOpen) => toggle(group.id, isOpen)}
            >
              <AccordionSummary expandIcon={<ExpandMoreIcon />} aria-controls={`${group.id}-options`} id={`${group.id}-group`}>
                {group.label}
              </AccordionSummary>
              <AccordionDetails sx={{ p: 0 }}>
                <MenuList dense>
                  {group.options.map((option) => (
                    <MenuItem key={option.value} onClick={() => pick(option)}>
                      {option.label}
                    </MenuItem>
                  ))}
                </MenuList>
              </AccordionDetails>
            </Accordion>
          ))}
        </DialogContent>
      </Dialog>
    </>
  );
}
