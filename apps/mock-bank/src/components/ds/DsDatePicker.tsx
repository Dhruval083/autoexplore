import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';
import OutlinedInput from '@mui/material/OutlinedInput';
import Popover from '@mui/material/Popover';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useI18n } from '../../app/i18n';
import { formatDate, isSameDay, startOfDay } from '../../data/format';
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from './icons';

export interface DsDatePickerProps {
  label: string;
  value: Date;
  onChange: (date: Date) => void;
  /** Earliest day that can be chosen. Defaults to today. */
  minDate?: Date;
  testId?: string;
}

/**
 * The sample bank's own date picker: a read-only field with a calendar button that opens a
 * month grid. Every day button carries `data-timestamp` (milliseconds), so a day can be picked
 * without reading any text. Today is shown as "Immediate - <date>", like the real app.
 */
export function DsDatePicker({ label, value, onChange, minDate, testId }: DsDatePickerProps) {
  const { t, language } = useI18n();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [month, setMonth] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1));
  const today = startOfDay(new Date());
  const earliest = startOfDay(minDate ?? today);

  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const leadingBlanks = new Date(year, monthIndex, 1).getDay();
  const shown = isSameDay(value, today) ? `${t('date.immediate')} - ${formatDate(value, language)}` : formatDate(value, language);

  return (
    <Box data-uds-component="DatePicker">
      <Typography variant="body2" component="span" sx={{ display: 'block', mb: 0.5, fontWeight: 500 }}>
        {label}
      </Typography>
      <OutlinedInput
        size="small"
        fullWidth
        readOnly
        value={shown}
        inputProps={{ 'data-testid': testId }}
        endAdornment={
          <IconButton className="DsDatePicker-button" edge="end" onClick={(event) => setAnchor(event.currentTarget)}>
            <CalendarIcon fontSize="small" />
          </IconButton>
        }
      />
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <Box role="dialog" className="DsDatePicker-popup" sx={{ p: 2, width: 300 }}>
          <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
            <IconButton className="DsDatePicker-previous" size="small" onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}>
              <ChevronLeftIcon fontSize="small" />
            </IconButton>
            <Typography variant="subtitle2" data-month={`${year}-${String(monthIndex + 1).padStart(2, '0')}`}>
              {language === 'zh' ? `${year}年${monthIndex + 1}月` : formatDate(month, language).slice(3)}
            </Typography>
            <IconButton className="DsDatePicker-next" size="small" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}>
              <ChevronRightIcon fontSize="small" />
            </IconButton>
          </Stack>
          <Box role="grid" sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 0.5 }}>
            {Array.from({ length: leadingBlanks }, (_, index) => (
              <span key={`blank-${index}`} />
            ))}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const day = new Date(year, monthIndex, index + 1);
              const selected = isSameDay(day, value);
              return (
                <ButtonBase
                  key={day.getTime()}
                  role="gridcell"
                  className="DsDatePicker-day"
                  data-timestamp={day.getTime()}
                  aria-selected={selected}
                  disabled={day < earliest}
                  onClick={() => {
                    onChange(day);
                    setAnchor(null);
                  }}
                  sx={{
                    height: 34,
                    borderRadius: '50%',
                    bgcolor: selected ? 'primary.main' : 'transparent',
                    color: selected ? 'primary.contrastText' : 'text.primary',
                    '&.Mui-disabled': { color: 'text.disabled' },
                  }}
                >
                  {index + 1}
                </ButtonBase>
              );
            })}
          </Box>
        </Box>
      </Popover>
    </Box>
  );
}
