/**
 * CONTACT SUPPORT — what happens when somebody in the portal is stuck.
 *
 * The button used to show a toast telling the person to "contact your portal administrator",
 * which told them nothing they could act on. This asks the portal who support actually is (the IT
 * stage address the Admin set in the Admin console, falling back to the Admin's own address) and
 * then hands the person a message that is ready to send.
 *
 * The send itself goes through the person's own email program with a `mailto:` link, rather than
 * the portal sending it. That is deliberate: a mail the portal sends needs the automation and the
 * shared mailbox to be working, and if either is down the message disappears with nobody knowing.
 * Their own mail program always works, keeps a copy in their Sent folder and lets IT reply
 * straight back to them. The address is also shown as text, so it can be copied if a mail program
 * does not open.
 */
import { useEffect, useState } from 'react';
import { Copy, LoaderCircle, Mail, X } from 'lucide-react';
import { api } from '../lib/api.js';
import { useLanguage } from '../lib/i18n.js';
import './card-preview-dialog.css';
import { useDialogFocus } from '../lib/useDialogFocus.js';

type Contact = { email: string; stage: 'it' | 'admin' | 'none' };

export function SupportDialog({ user, page, onClose, onAction }: {
  user: { name: string; email: string; role: string };
  /// Which screen they were on, so IT does not have to ask.
  page: string;
  onClose: () => void;
  onAction: (message: string) => void;
}) {
  const [contact, setContact] = useState<Contact | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const { t } = useLanguage();

  useEffect(() => {
    let active = true;
    api<Contact>('/support/contact')
      .then((data) => { if (active) setContact(data); })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : t('Could not look up the support address.')); });
    return () => { active = false; };
  }, []);

  const subject = `Card portal: help needed on ${page}`;
  const body = [
    message.trim() || '(describe what went wrong here)',
    '',
    '---',
    `Reported by: ${user.name} (${user.email})`,
    `Role: ${user.role}`,
    `Screen: ${page}`,
    `Address: ${window.location.href}`,
    `Time: ${new Date().toLocaleString()}`,
  ].join('\n');
  const mailto = contact?.email ? `mailto:${encodeURIComponent(contact.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : '';

  async function copyAddress() {
    if (!contact?.email) return;
    try { await navigator.clipboard.writeText(contact.email); onAction(t('Support address copied.')); }
    catch { setError(t('Could not copy the address. Please select it and copy it by hand.')); }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  const dialogRef = useDialogFocus<HTMLDivElement>();
  return <div className="card-preview-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={dialogRef} className="card-preview-modal" role="dialog" aria-modal="true" aria-label={t('Contact support')}>
      <header>
        <div><h2>{t('Contact support')}</h2><p>{t('Your message goes to the team that looks after this portal.')}</p></div>
        <button className="icon-btn" onClick={onClose} aria-label={t('Close')}><X size={18}/></button>
      </header>

      {!contact && !error && <p className="prompt-hint support-loading"><LoaderCircle className="spin" size={15}/> {t('Looking up the support address…')}</p>}
      {error && <div className="form-error" role="alert">{t(error)}</div>}

      {contact?.stage === 'none' && <div className="form-error" role="alert">
        {t('No support address has been set yet. Ask your portal administrator to fill in the IT address in the Admin console, under the stage addresses.')}
      </div>}

      {contact && contact.stage !== 'none' && <div className="request-edit-form">
        <label className="field">
          <span>{t('What went wrong?')}</span>
          <textarea className="prompt-textarea" rows={5} value={message} onChange={(event) => setMessage(event.target.value)} placeholder={t('For example: the print queue will not open the card PDF.')}/>
        </label>
        <div className="support-address">
          <span>{t('Goes to')} <strong>{contact.email}</strong>{contact.stage === 'admin' ? ` — ${t('the portal administrator, because no IT address is set')}` : ''}</span>
          <button type="button" className="outline-btn small-btn" onClick={() => void copyAddress()}><Copy size={14}/> {t('Copy address')}</button>
        </div>
        <p className="prompt-hint">{t('Your name, your role and the screen you are on are added to the message, so nobody has to ask.')}</p>
        <div className="request-edit-actions">
          <button type="button" className="outline-btn" onClick={onClose}>{t('Cancel')}</button>
          <a className="primary-btn" href={mailto} onClick={() => { onAction(t('Opening your email program…')); onClose(); }}><Mail size={15}/> {t('Write the email')}</a>
        </div>
      </div>}
    </div>
  </div>;
}
