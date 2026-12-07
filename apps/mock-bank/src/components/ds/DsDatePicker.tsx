import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ClickAwayListener from '@mui/material/ClickAwayListener';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import OutlinedInput from '@mui/material/OutlinedInput';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useState, type CSSProperties } from 'react';
import { useI18n } from '../../app/i18n';
import { formatDate, isSameDay, months, startOfDay } from '../../data/format';
import { ArrowDropDownIcon, CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from './icons';

export interface DsDatePickerProps {
  label: string;
  value: Date;
  onChange: (date: Date) => void;
  /** Earliest day that can be chosen. Defaults to today. */
  minDate?: Date;
  testId?: string;
}

type View = 'days' | 'months' | 'years';

const cellStyle: CSSProperties = { height: 34, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', userSelect: 'none' };

/**
 * One day of the calendar. Like the bank's own picker, a day is an option of a list box with
 * no date attribute: the day it stands for is only in this component's `day` prop (B-35).
 */
function DayCell({ day, selected, disabled, onPick }: { day: Date; selected: boolean; disabled: boolean; onPick: (day: Date) => void }) {
  return (
    <div
      role="option"
      className="DsDatePicker-day"
      aria-selected={selected}
      aria-disabled={disabled}
      onClick={disabled ? undefined : () => onPick(day)}
      style={{ ...cellStyle, cursor: disabled ? 'default' : 'pointer', color: disabled ? '#9e9e9e' : selected ? '#fff' : 'inherit', background: selected ? '#1565c0' : 'transparent' }}
    >
      {day.getDate()}
    </div>
  );
}

/** A month or a year in the grid the month or year dropdown opens: like the bank's, only a clickable box. Holds no date. */
function PickCell({ label, className, selected, onPick }: { label: string; className: string; selected: boolean; onPick: () => void }) {
  return (
    <div className={className} onClick={onPick} style={{ ...cellStyle, borderRadius: 16, cursor: 'pointer', fontWeight: selected ? 600 : 400 }}>
      {label}
    </div>
  );
}

/**
 * The sample bank's own date picker, built like the bank's (Checkpoint A, SITE_NOTES section
 * 6): a read-only field that asks for no keyboard, with a clickable calendar icon at its end
 * (an input adornment, not a button), and nothing around it named "date". The icon opens a
 * calendar above the page: a dialog with a month dropdown and a year dropdown (each opens a
 * grid of its own in place of the days: twelve months, or this year and the two after), arrows to the months before and after, and the days as options of a list
 * box. Picking a day closes it; so do Escape and a click elsewhere. No day carries a date
 * attribute. Today is shown as "Immediate - <date>", like the real app.
 */
export function DsDatePicker({ label, value, onChange, minDate, testId }: DsDatePickerProps) {
  const { t, language } = useI18n();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>('days');
  const [month, setMonth] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1));
  const today = startOfDay(new Date());
  const earliest = startOfDay(minDate ?? today);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const leadingBlanks = new Date(year, monthIndex, 1).getDay();
  const shown = isSameDay(value, today) ? `${t('date.immediate')} - ${formatDate(value, language)}` : formatDate(value, language);
  const monthName = (index: number) => (language === 'zh' ? `${index + 1}月` : (months[index] ?? ''));
  // Like the bank's: this year and the two after.
  const years = Array.from({ length: 3 }, (_, index) => today.getFullYear() + index);

  const openCalendar = () => {
    setMonth(new Date(value.getFullYear(), value.getMonth(), 1));
    setView('days');
    setOpen(true);
  };
  const pick = (day: Date) => {
    onChange(day);
    setOpen(false);
  };

  return (
    <Box sx={{ position: 'relative' }}>
      <Typography variant="body2" component="span" sx={{ display: 'block', mb: 0.5, fontWeight: 500 }}>
        {label}
      </Typography>
      <OutlinedInput
        size="small"
        fullWidth
        readOnly
        value={shown}
        inputProps={{ 'data-testid': testId, inputMode: 'none' }}
        endAdornment={
          <InputAdornment position="end" className="DsInput-end" onClick={openCalendar} sx={{ cursor: 'pointer' }}>
            <CalendarIcon fontSize="small" />
          </InputAdornment>
        }
      />
      {open && (
        <ClickAwayListener onClickAway={() => setOpen(false)}>
          <Paper
            role="dialog"
            aria-modal="true"
            aria-label={t('date.choose')}
            className="DsDatePicker-popup"
            elevation={8}
            sx={{ position: 'absolute', zIndex: 1300, top: '100%', left: 0, mt: 1, p: 2, width: 300 }}
          >
            <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
              <Button size="small" variant="outlined" className="DsDatePicker-month" endIcon={<ArrowDropDownIcon />} onClick={() => setView(view === 'months' ? 'days' : 'months')}>
                {monthName(monthIndex)}
              </Button>
              <Button size="small" variant="outlined" className="DsDatePicker-year" endIcon={<ArrowDropDownIcon />} onClick={() => setView(view === 'years' ? 'days' : 'years')}>
                {year}
              </Button>
              <Box sx={{ flexGrow: 1 }} />
              <IconButton className="DsDatePicker-previous" size="small" onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}>
                <ChevronLeftIcon fontSize="small" />
              </IconButton>
              <IconButton className="DsDatePicker-next" size="small" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}>
                <ChevronRightIcon fontSize="small" />
              </IconButton>
            </Stack>
            {view === 'days' && (
              <div role="listbox" aria-label={`${monthName(monthIndex)} ${year}`} style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
                {Array.from({ length: leadingBlanks }, (_, index) => (
                  <span key={`blank-${index}`} />
                ))}
                {Array.from({ length: daysInMonth }, (_, index) => {
                  const day = new Date(year, monthIndex, index + 1);
                  return <DayCell key={day.getTime()} day={day} selected={isSameDay(day, value)} disabled={day < earliest} onPick={pick} />;
                })}
              </div>
            )}
            {view === 'months' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                {Array.from({ length: 12 }, (_, index) => (
                  <PickCell
                    key={index}
                    label={monthName(index)}
                    className="DsDatePicker-monthOption"
                    selected={index === monthIndex}
                    onPick={() => {
                      setMonth(new Date(year, index, 1));
                      setView('days');
                    }}
                  />
                ))}
              </div>
            )}
            {view === 'years' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                {years.map((entry) => (
                  <PickCell
                    key={entry}
                    label={String(entry)}
                    className="DsDatePicker-yearOption"
                    selected={entry === year}
                    onPick={() => {
                      setMonth(new Date(entry, monthIndex, 1));
                      setView('days');
                    }}
                  />
                ))}
              </div>
            )}
          </Paper>
        </ClickAwayListener>
      )}
    </Box>
  );
}
