import { useState } from 'react';
import { LoaderCircle, ShieldCheck } from 'lucide-react';
import { PasswordInput } from '../components/PasswordInput.js';
import { login, type PortalUser } from '../lib/api.js';
import logoUrl from '../assets/kode-logo.png';
import { useLanguage } from '../lib/i18n.js';
import { LanguageSwitch } from '../components/LanguageSwitch.js';

export function LoginPage({ onLogin }: { onLogin: (user: PortalUser) => void }) {
  // Empty on purpose: pre-filling the Admin's address told anyone who opened the page which
  // account to try.
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { t } = useLanguage();
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try { onLogin(await login(email, password)); } catch (cause) { setError(cause instanceof Error ? cause.message : t('Sign-in failed.')); }
    finally { setBusy(false); }
  }
  return <main className="login-screen"><section className="login-card"><div className="login-brand"><img className="login-logo" src={logoUrl} alt="Kode Club" width={35} height={35} /><strong>{t('Card Portal')}</strong><LanguageSwitch /></div><div className="login-kicker"><ShieldCheck size={14} /> {t('STAFF CARD OPERATIONS')}</div><h1>{t('Welcome back')}</h1><p>{t('Sign in to manage Kode Club staff ID card requests.')}</p><form onSubmit={submit}><label className="field"><span>{t('Work email')}</span><input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label><label className="field"><span>{t('Password')}</span><PasswordInput autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>{error && <div className="form-error" role="alert">{t(error)}</div>}<button className="primary-btn login-button" disabled={busy}>{busy ? <LoaderCircle className="spin" size={16} /> : null}{busy ? t('Signing in…') : t('Sign in')}</button></form><small className="login-footnote">{t('Your account access is managed by the portal administrator.')}</small></section></main>;
}
