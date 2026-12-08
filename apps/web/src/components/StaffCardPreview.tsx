import { useEffect, useState } from 'react';
import {
  BACK_COLORS, DEFAULT_LEVEL_COLOR_RULES, FRONT_TEMPLATES, cardTheme, renderCardBackSvg,
  renderCardFrontSvg, resolveCardTheme,
  type BackColor, type CardTheme, type FrontTemplate, type LevelColorRule,
} from '@kode/card-template';
import { api } from '../lib/api.js';
import { t } from '../lib/i18n.js';
import './staff-card-preview.css';

export type StaffCardPreviewData = {
  firstName: string;
  lastName: string;
  jobTitle: string;
  employeeId: string;
  staffLevel: string;
  /// Colours taken when the request was submitted. Without them the current rules are used, which
  /// is what a draft needs.
  frontTemplate?: string | null;
  backColor?: string | null;
};

/// The exact card that will be printed.
///
/// The drawing comes from the shared card template, the same code the print file uses, so what
/// HR and Marketing approve on screen is what comes out of the printer.
export function StaffCardPreview({ data, photoUrl }: { data: StaffCardPreviewData; photoUrl?: string }) {
  const rules = useLevelColorRules();
  const theme = themeFor(data, rules);
  const front = renderCardFrontSvg(
    { firstName: data.firstName, lastName: data.lastName, jobTitle: data.jobTitle, employeeId: data.employeeId, ...(photoUrl ? { photoUrl } : {}) },
    theme,
  );
  const back = renderCardBackSvg(theme);

  return <div className="staff-card-faces" aria-label={t('Two-sided employee card preview')}>
    <figure className="staff-card-preview-side">
      <div className="staff-card-preview-face" dangerouslySetInnerHTML={{ __html: front }} />
      <figcaption>{t('Front')}</figcaption>
    </figure>
    <figure className="staff-card-preview-side">
      <div className="staff-card-preview-face" dangerouslySetInnerHTML={{ __html: back }} />
      <figcaption>{t('Back')}</figcaption>
    </figure>
  </div>;
}

/// Only the front, for HR's review (addendum v2, section 5).
export function StaffCardFrontPreview({ data, photoUrl }: { data: StaffCardPreviewData; photoUrl?: string }) {
  const rules = useLevelColorRules();
  const front = renderCardFrontSvg(
    { firstName: data.firstName, lastName: data.lastName, jobTitle: data.jobTitle, employeeId: data.employeeId, ...(photoUrl ? { photoUrl } : {}) },
    themeFor(data, rules),
  );
  return <figure className="staff-card-preview-side staff-card-preview-single">
    <div className="staff-card-preview-face" dangerouslySetInnerHTML={{ __html: front }} />
    <figcaption>{t('Front')}</figcaption>
  </figure>;
}

function themeFor(data: StaffCardPreviewData, rules: readonly LevelColorRule[]): CardTheme {
  const front = data.frontTemplate as FrontTemplate | null | undefined;
  const back = data.backColor as BackColor | null | undefined;
  if (front && back && FRONT_TEMPLATES.includes(front) && BACK_COLORS.includes(back)) return cardTheme(front, back);
  return resolveCardTheme(data.staffLevel, rules);
}

let cachedRules: LevelColorRule[] | null = null;

/// The Admin's level colour rules, fetched once per page load.
export function useLevelColorRules(): readonly LevelColorRule[] {
  const [rules, setRules] = useState<readonly LevelColorRule[]>(cachedRules ?? DEFAULT_LEVEL_COLOR_RULES);
  useEffect(() => {
    if (cachedRules) return;
    let active = true;
    api<{ rules: LevelColorRule[] }>('/requests/card-theme')
      .then((result) => {
        if (!Array.isArray(result.rules) || !result.rules.length) return;
        cachedRules = result.rules;
        if (active) setRules(result.rules);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  return rules;
}
