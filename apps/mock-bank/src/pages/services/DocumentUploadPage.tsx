import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormHelperText from '@mui/material/FormHelperText';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type ChangeEvent } from 'react';
import { useI18n } from '../../app/i18n';
import { DsSelect } from '../../components/ds/DsSelect';
import { PageHeader } from '../../components/ds/PageHeader';
import { FormActions, FormCard } from '../../components/form/FormCard';
import { newReference } from '../../data/format';
import { documentTypes } from '../../data/mockData';
import { translateOptions } from '../../data/options';
import { fileError, UPLOAD_EXTENSIONS } from '../../data/validation';

/**
 * Upload a document: one dropdown and one file field. The real file input is hidden and sits
 * inside the "Choose file" button, which is the usual Material UI pattern. Nothing is sent
 * anywhere: the file never leaves the browser.
 */
export default function DocumentUploadPage() {
  const { t } = useI18n();
  const [type, setType] = useState('');
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [reference, setReference] = useState<string | null>(null);

  const problem = file ? fileError(file.name, file.size) : null;
  const valid = type !== '' && file !== null && problem === null;

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    setFile(chosen ? { name: chosen.name, size: chosen.size } : null);
    setReference(null);
  };

  const upload = () => {
    if (!valid) return;
    setReference(newReference());
    setFile(null);
    setType('');
  };

  return (
    <>
      <PageHeader crumbs={[{ label: t('nav.services'), to: '/servicesHome' }, { label: t('services.upload') }]} title={t('services.upload')} />
      {reference && (
        <Alert severity="success" sx={{ mb: 2, maxWidth: 640 }} data-testid="upload-done">
          {t('upload.done')} <span data-testid="upload-reference">{reference}</span>
        </Alert>
      )}
      <FormCard onSubmit={upload}>
        <DsSelect label={t('upload.type')} value={type} onChange={setType} options={translateOptions(documentTypes, t)} placeholder={t('common.select')} testId="upload-type" />
        <Box>
          <Typography variant="body2" component="span" sx={{ display: 'block', mb: 0.5, fontWeight: 500 }}>
            {t('upload.file')}
          </Typography>
          <Stack direction="row" spacing={2} alignItems="center">
            <Button variant="outlined" component="label">
              {t('upload.choose')}
              <input
                // A new input after every upload, so the same file can be chosen again.
                key={reference ?? 'first'}
                type="file"
                hidden
                accept={UPLOAD_EXTENSIONS.map((extension) => `.${extension}`).join(',')}
                data-testid="upload-input"
                onChange={choose}
              />
            </Button>
            <Typography variant="body2" color="text.secondary" className="DemoUpload-fileName">
              {file ? file.name : t('upload.none')}
            </Typography>
          </Stack>
          <FormHelperText error={Boolean(problem)}>{problem ? t(problem) : t('upload.help')}</FormHelperText>
        </Box>
        <FormActions backTo="/servicesHome" primaryLabel={t('upload.submit')} primaryDisabled={!valid} primaryTestId="upload-submit" />
      </FormCard>
    </>
  );
}
