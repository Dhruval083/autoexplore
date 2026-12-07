import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import OutlinedInput from '@mui/material/OutlinedInput';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../app/i18n';
import { CloseIcon } from './icons';

const BOXES = 6;
const emptyBoxes = () => Array.from({ length: BOXES }, () => '');

export interface OtpDialogProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (code: string) => void;
}

/**
 * One-time password dialog: six single-digit boxes. Any six digits are accepted. Like the
 * bank's own (Checkpoint A, SITE_NOTES section 6), the boxes ask for a numeric keyboard but
 * set no maxlength and no `autocomplete`: the tool must know them by their shape.
 */
export function OtpDialog({ open, onClose, onSubmit }: OtpDialogProps) {
  const { t } = useI18n();
  const [digits, setDigits] = useState<string[]>(emptyBoxes);
  const inputs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (open) setDigits(emptyBoxes());
  }, [open]);

  const setDigit = (index: number, raw: string) => {
    const digit = raw.replace(/\D/g, '').slice(-1);
    setDigits((current) => current.map((value, position) => (position === index ? digit : value)));
    if (digit && index < BOXES - 1) inputs.current[index + 1]?.focus();
  };

  const complete = digits.every((digit) => digit !== '');

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ pr: 6 }}>
        {t('otp.title')}
        <IconButton className="OtpDialog-close" onClick={onClose} sx={{ position: 'absolute', right: 8, top: 8 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ mb: 2 }}>
          {t('otp.help')}
        </Typography>
        <Stack direction="row" spacing={1} className="OtpDialog-boxes">
          {digits.map((digit, index) => (
            <OutlinedInput
              key={index}
              value={digit}
              inputRef={(element: HTMLInputElement | null) => {
                inputs.current[index] = element;
              }}
              onChange={(event) => setDigit(index, event.target.value)}
              inputProps={{ inputMode: 'numeric', style: { textAlign: 'center' } }}
              sx={{ width: 44 }}
            />
          ))}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button variant="contained" data-testid="otp-submit" disabled={!complete} onClick={() => onSubmit(digits.join(''))}>
          {t('common.submit')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
