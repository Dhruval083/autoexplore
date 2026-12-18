// The form page script: the fields of the form on screen, its main button and its alerts
// (docs/ARCHITECTURE.md, 7.14). It runs inside the page, so it is self-contained: no imports
// other than types, and it is injected as text (asPageScript). It builds on the core's page
// scripts and on the explorer's own (window.__autoexploreRegion).
//
// Hints (helper text, error text, placeholder) are page text. They are used in memory by the
// value ladder and are never saved.
import type { ElementDescription, InPageApi, InPageTools } from '../../core/inpage/types.js';
import type { Kind } from '../../core/selectors/kinds.js';

export interface FieldLimits {
  type: string | null;
  inputMode: string | null;
  maxLength: number | null;
  minLength: number | null;
  pattern: string | null;
  min: string | null;
  max: string | null;
}

export interface FormField {
  kind: Kind;
  /** Label for people and checked targets, from the core's ladder. */
  description: ElementDescription;
  /** The field's own test id, name and id, when the app wrote them (made-up ids are left out). */
  ids: { testId: string | null; name: string | null; id: string | null };
  /** True when the field holds a value: text typed, an option chosen, a box ticked, a file attached. */
  filled: boolean;
  invalid: boolean;
  required: boolean;
  enabled: boolean;
  readOnly: boolean;
  limits: FieldLimits;
  /** Helper text, error text, placeholder and the text beside the value. Page text: never saved. */
  hints: string[];
  /** A radio group: how many options it has, and which one is chosen (from 1), if any. */
  options: number | null;
  chosen: number | null;
  /** What a dropdown, autocomplete or radio group shows as chosen, for naming a variant. Page text. */
  shown: string | null;
}

export interface FormAlert {
  severity: 'success' | 'error' | 'warning' | 'info' | null;
  /** Text-free targets that find it, best first. Empty when nothing finds it. */
  targets: ElementDescription['targets'];
}

/**
 * A link in the form's region that leads to no other page, such as the title of a document a
 * person must open before the main button turns on (B-61).
 */
export interface FormDocument {
  description: ElementDescription;
  /** The link's own test id, name and id, when the app wrote them. */
  ids: FormField['ids'];
}

export interface FormLook {
  region: 'overlay' | 'main';
  fields: FormField[];
  /** Links that lead to no other page, in page order (B-61). Left out by stand-ins in tests: none. */
  documents?: FormDocument[];
  /** The last `contained` or submit button of the region. Null: the region holds no form. */
  main: { description: ElementDescription; enabled: boolean } | null;
  alerts: FormAlert[];
  /** The last item of the page's breadcrumb, for the name of a journey. Page text. */
  breadcrumb: string | null;
  /** True when a box of text in the region is not scrolled to its end (B-55). Left out by stand-ins in tests: false. */
  unread?: boolean;
}

export function formMain(): void {
  const host = window as unknown as {
    __autoexplore?: InPageApi;
    __autoexploreTools?: InPageTools;
    __autoexploreRegion?: () => { element: Element; region: 'overlay' | 'main' } | null;
    __autoexploreForm?: () => FormLook | null;
  };

  const SHELL = 'header, nav, footer, [role="banner"], [role="navigation"], [role="contentinfo"]';
  const FIELD_KINDS = new Set(['textbox', 'password', 'otp', 'autocomplete', 'date', 'select', 'checkbox', 'switch', 'radio', 'upload']);
  const FIELD_ROOT = '.MuiFormControl-root, .MuiTextField-root, .MuiInputBase-root, .MuiAutocomplete-root, .MuiInputAdornment-root';
  const ALERT = '.MuiAlert-root, [role="alert"]';

  const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim();

  function ownId(tools: InPageTools, value: string | null): string | null {
    if (value === null || value.trim() === '' || tools.looksGenerated(value)) return null;
    return value;
  }

  function idsOf(tools: InPageTools, element: Element): FormField['ids'] {
    return {
      testId: ownId(tools, tools.testIdOf(element)),
      name: ownId(tools, element.getAttribute('name')),
      id: ownId(tools, element.getAttribute('id')),
    };
  }

  /**
   * An <a> that leads to no other page: no address, an empty one, or a spot on the same page.
   * What its click does is the app's own code, such as opening a document (B-61).
   */
  function leadsNowhere(element: Element): boolean {
    if (element.tagName !== 'A') return false;
    const href = element.getAttribute('href');
    if (href === null) return true;
    const where = href.trim();
    return (where === '' || where.startsWith('#')) && (element.getAttribute('target') ?? '').toLowerCase() !== '_blank';
  }

  function numberOf(value: string | null): number | null {
    if (value === null || value.trim() === '') return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : null;
  }

  function limitsOf(element: Element): FieldLimits {
    const input = element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' ? element : element.parentElement?.querySelector('input');
    const read = (name: string): string | null => input?.getAttribute(name) ?? null;
    const maxLength = numberOf(read('maxlength'));
    return {
      type: read('type')?.toLowerCase() ?? null,
      inputMode: read('inputmode')?.toLowerCase() ?? null,
      // A maxlength of 1 is a box of a one-time password, not a limit of the field.
      maxLength: maxLength !== null && maxLength > 0 && maxLength < 100_000 ? maxLength : null,
      minLength: numberOf(read('minlength')),
      pattern: read('pattern'),
      min: read('min'),
      max: read('max'),
    };
  }

  function hintsOf(element: Element): string[] {
    const hints: string[] = [];
    const add = (text: string | null | undefined): void => {
      const clean = tidy(text ?? '');
      if (clean !== '' && clean.length <= 300 && !hints.includes(clean)) hints.push(clean);
    };
    const control = element.closest('.MuiFormControl-root, .MuiTextField-root');
    if (control) for (const helper of Array.from(control.querySelectorAll('.MuiFormHelperText-root'))) add(helper.textContent);
    // The text beside the value, like "SGD" or "S$": it tells an amount apart (B-42).
    if (control) for (const adornment of Array.from(control.querySelectorAll('.MuiInputAdornment-root'))) add(adornment.textContent);
    for (const id of (element.getAttribute('aria-describedby') ?? '').split(/\s+/)) {
      if (id !== '') add(document.getElementById(id)?.textContent);
    }
    add(element.getAttribute('placeholder'));
    return hints;
  }

  function isRequired(element: Element): boolean {
    if ((element as HTMLInputElement).required === true || element.getAttribute('aria-required') === 'true') return true;
    const control = element.closest('.MuiFormControl-root, .MuiTextField-root, fieldset, [role="radiogroup"]');
    return Boolean(control?.querySelector('.MuiFormLabel-asterisk'));
  }

  function inShell(element: Element, root: Element): boolean {
    const shell = element.closest(SHELL);
    return shell !== null && !shell.contains(root);
  }

  function radiosOf(radio: Element): Element[] {
    const group = radio.closest('[role="radiogroup"]');
    const name = radio.getAttribute('name');
    let radios: Element[];
    if (name) radios = Array.from((radio.closest('form') ?? document).querySelectorAll('input[type="radio"]')).filter((other) => other.getAttribute('name') === name);
    else radios = Array.from((group ?? radio.parentElement ?? document).querySelectorAll('input[type="radio"], [role="radio"]'));
    return radios;
  }

  function severityOf(alert: Element): FormAlert['severity'] {
    const classes = alert.className.toString();
    for (const severity of ['Success', 'Error', 'Warning', 'Info'] as const) {
      if (new RegExp(`MuiAlert-(standard|filled|outlined|color)${severity}`).test(classes)) return severity.toLowerCase() as FormAlert['severity'];
    }
    return null;
  }

  host.__autoexploreForm = () => {
    const tools = host.__autoexploreTools;
    const api = host.__autoexplore;
    const region = host.__autoexploreRegion?.();
    if (!tools || !api || !region) return null;
    tools.newPass();
    const root = region.element;

    const fields: FormField[] = [];
    const documents: FormDocument[] = [];
    const groups = new Set<Element>();
    const buttons: Element[] = [];
    for (const element of Array.from(root.querySelectorAll('*'))) {
      if (region.region === 'main' && inShell(element, root)) continue;
      const kind = tools.kindOf(element);
      if (kind === null) continue;
      if (kind === 'button') {
        if (tools.isVisible(element) && !element.closest(FIELD_ROOT)) buttons.push(element);
        continue;
      }
      if (kind === 'link') {
        if (leadsNowhere(element) && tools.isVisible(element) && tools.isEnabled(element) && !element.closest(FIELD_ROOT)) {
          const description = api.describe(element, 'click');
          if (description) documents.push({ description, ids: idsOf(tools, element) });
        }
        continue;
      }
      if (!FIELD_KINDS.has(kind)) continue;
      if (kind === 'upload') {
        // The file input is hidden inside its button: the button must be seen.
        const holder = element.closest('label, button, .MuiButton-root') ?? element;
        if (!tools.isVisible(holder)) continue;
      } else if (!tools.isVisible(element)) {
        // A radio or checkbox input is drawn by an icon next to it: the label must be seen.
        const label = element.closest('label, .MuiFormControlLabel-root');
        if (!(kind === 'radio' || kind === 'checkbox' || kind === 'switch') || !label || !tools.isVisible(label)) continue;
      }
      if (element.closest('[role="listbox"]')) continue;
      // The month and year parts of an open calendar belong to its date field.
      const popup = element.closest('[role="dialog"], .MuiPopover-root, .MuiPopper-root');
      if (popup && popup !== root && tools.holdsCalendar(popup)) continue;

      let options: number | null = null;
      let chosen: number | null = null;
      let shown: string | null = null;
      let filled: boolean;
      let purpose: 'type' | 'choose' | 'check' | 'upload' | 'date' = 'type';
      if (kind === 'radio') {
        const radios = radiosOf(element);
        const group = radios[0] ?? element;
        if (groups.has(group)) continue;
        groups.add(group);
        if (group !== element) continue;
        options = radios.length;
        const index = radios.findIndex((radio) => tools.isChecked(radio));
        chosen = index >= 0 ? index + 1 : null;
        filled = chosen !== null;
        const picked = radios[index];
        shown = picked ? tidy(picked.closest('label, .MuiFormControlLabel-root')?.textContent ?? '') || null : null;
        purpose = 'choose';
      } else if (kind === 'checkbox' || kind === 'switch') {
        filled = tools.isChecked(element);
        purpose = 'check';
      } else if (kind === 'upload') {
        filled = ((element as HTMLInputElement).files?.length ?? 0) > 0;
        purpose = 'upload';
      } else {
        filled = (tools.valueOf(element) ?? '').trim() !== '';
        if (kind === 'select' || kind === 'autocomplete') {
          purpose = 'choose';
          shown = tidy(kind === 'select' ? tools.shownText(element) : (tools.valueOf(element) ?? '')) || null;
        }
        if (kind === 'date') purpose = 'date';
      }

      const description = api.describe(element, purpose);
      if (!description) continue;
      fields.push({
        kind,
        description,
        ids: idsOf(tools, element),
        filled,
        invalid: tools.isInvalid(element),
        required: isRequired(element),
        enabled: tools.isEnabled(element),
        readOnly: (element as HTMLInputElement).readOnly === true && kind !== 'date',
        limits: limitsOf(element),
        hints: hintsOf(element),
        options,
        chosen,
        shown,
      });
    }

    const primary = buttons.filter((button) => button.classList.contains('MuiButton-contained') || (button.tagName === 'BUTTON' && (button.getAttribute('type') ?? '').toLowerCase() === 'submit'));
    const last = primary[primary.length - 1];
    const mainDescription = last ? api.describe(last, 'click') : null;

    const alerts: FormAlert[] = [];
    for (const alert of Array.from(document.querySelectorAll(ALERT))) {
      if (!tools.isVisible(alert) || alert.parentElement?.closest(ALERT)) continue;
      if (region.region === 'main' && inShell(alert, root)) continue;
      alerts.push({ severity: severityOf(alert), targets: api.describe(alert, 'any')?.targets ?? [] });
    }

    const crumbs = Array.from(document.querySelectorAll('.MuiBreadcrumbs-li, nav[aria-label*="readcrumb" i] li')).filter((crumb) => tools.isVisible(crumb));
    const crumb = crumbs[crumbs.length - 1];

    return {
      region: region.region,
      fields,
      documents,
      main: last && mainDescription ? { description: mainDescription, enabled: tools.isEnabled(last) } : null,
      alerts,
      breadcrumb: crumb ? tidy(crumb.textContent ?? '') || null : null,
      unread: api.unread(null, false) > 0,
    };
  };
}
