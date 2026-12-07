import Breadcrumbs from '@mui/material/Breadcrumbs';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import { Link as RouterLink } from 'react-router';

export interface Crumb {
  label: string;
  /** Address of an earlier page. The last crumb has none. */
  to?: string;
}

/** Breadcrumb plus page heading. Routes are flat, so the breadcrumb is what shows the area. */
export function PageHeader({ crumbs, title }: { crumbs?: Crumb[]; title: string }) {
  return (
    <>
      {crumbs && crumbs.length > 0 && (
        <Breadcrumbs sx={{ mb: 1 }}>
          {crumbs.map((crumb) =>
            crumb.to ? (
              <Link key={crumb.label} component={RouterLink} to={crumb.to} underline="hover" color="inherit">
                {crumb.label}
              </Link>
            ) : (
              <Typography key={crumb.label} color="text.primary">
                {crumb.label}
              </Typography>
            ),
          )}
        </Breadcrumbs>
      )}
      <Typography variant="h1" sx={{ mb: 3 }}>
        {title}
      </Typography>
    </>
  );
}
