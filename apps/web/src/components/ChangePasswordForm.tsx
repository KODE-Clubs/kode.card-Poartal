import { useState } from 'react';
import { KeyRound, LoaderCircle } from 'lucide-react';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@kode/shared';
import { PasswordInput } from './PasswordInput.js';
import { changePassword } from '../lib/api.js';
import { useLanguage } from '../lib/i18n.js';

/// The person's own password change: current password, new one, and the new one again.
///
/// Used in two places: the full-screen gate a person sees after signing in with a temporary
/// password (a new account, or one an Admin reset), and the Settings page any time later. The
/// minimum length comes from @kode/shared, the same constant the API enforces.
export function ChangePasswordForm({ onChanged, submitLabel }: { onChanged: () => void; submitLabel?: string }) {
  const { t } = useLanguage();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    if (next.length < PASSWORD_MIN_LENGTH) { setError(t(`The password must have at least ${PASSWORD_MIN_LENGTH} characters.`)); return; }
    if (next !== confirm) { setError(t('The two new passwords do not match.')); return; }
    if (next === current) { setError(t('Choose a new password that is different from the current one.')); return; }
    setBusy(true);
    try {
      await changePassword(current, next);
      setCurrent(''); setNext(''); setConfirm('');
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not change the password.'));
    } finally { setBusy(false); }
  }

  return <form className="change-password-form" onSubmit={submit}>
    <label className="field"><span>{t('Current password')}</span><PasswordInput autoComplete="current-password" required maxLength={PASSWORD_MAX_LENGTH} value={current} onChange={(e) => setCurrent(e.target.value)} /></label>
    <label className="field"><span>{t('New password')}</span><PasswordInput autoComplete="new-password" required minLength={PASSWORD_MIN_LENGTH} maxLength={PASSWORD_MAX_LENGTH} value={next} onChange={(e) => setNext(e.target.value)} aria-describedby="password-rule" /></label>
    <label className="field"><span>{t('Confirm new password')}</span><PasswordInput autoComplete="new-password" required minLength={PASSWORD_MIN_LENGTH} maxLength={PASSWORD_MAX_LENGTH} value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
    <p className="password-rule" id="password-rule"><KeyRound size={14} /> {t(`At least ${PASSWORD_MIN_LENGTH} characters.`)}</p>
    {error && <div className="form-error" role="alert">{t(error)}</div>}
    <button className="primary-btn" disabled={busy}>{busy ? <LoaderCircle className="spin" size={16} /> : null}{busy ? t('Saving…') : (submitLabel ?? t('Change password'))}</button>
  </form>;
}

/// What a person sees after signing in with a temporary password: nothing but this form.
export function ForcedPasswordChange({ name, onChanged, onSignOut }: { name: string; onChanged: () => void; onSignOut: () => void }) {
  const { t } = useLanguage();
  return <main className="login-screen"><section className="login-card">
    <div className="login-kicker"><KeyRound size={14} /> {t('FIRST SIGN-IN')}</div>
    <h1>{t('Choose your own password')}</h1>
    <p>{t(`Welcome, ${name}. You signed in with a temporary password. Choose your own to continue.`)}</p>
    <ChangePasswordForm onChanged={onChanged} submitLabel={t('Save and continue')} />
    <button type="button" className="text-btn login-footnote" onClick={onSignOut}>{t('Sign out')}</button>
  </section></main>;
}
