import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LoaderCircle, X } from 'lucide-react';
import { PasswordInput } from './PasswordInput.js';
import './card-preview-dialog.css';
import { useDialogFocus } from '../lib/useDialogFocus.js';
import { isArabic, t } from '../lib/i18n.js';

/// One field of a prompt dialog. `kind` picks the control: a single line, a password box, or a
/// multi-line box for a message to another person.
export type PromptField = {
  name: string;
  label: string;
  kind?: 'text' | 'password' | 'textarea';
  value?: string;
  placeholder?: string;
  hint?: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
};

export type PromptValues = Record<string, string>;

/// A small modal that asks for one or more values, in place of `window.prompt`.
///
/// `window.prompt` was used for the return reason and for the Admin's rename actions. It is a bare
/// browser box: it cannot show a label per field, cannot show the rule a value must follow, cannot
/// be styled with the rest of the portal, and some browsers let a person switch it off entirely,
/// which silently broke those actions. This replaces it.
///
/// `onSubmit` may throw: the message is shown inside the dialog and the dialog stays open, so the
/// typed text is not lost.
export function PromptDialog({ title, description, before, fields, submitLabel = 'Save', onSubmit, onClose }: {
  title: string;
  description?: ReactNode;
  /// Anything shown above the fields, such as a choice the fields then depend on.
  before?: ReactNode;
  fields: PromptField[];
  submitLabel?: string;
  onSubmit: (values: PromptValues) => Promise<void> | void;
  onClose: () => void;
}) {
  const [values, setValues] = useState<PromptValues>(() => Object.fromEntries(fields.map((field) => [field.name, field.value ?? ''])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const firstField = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  // Escape closes the dialog, as it did the browser prompt this replaces.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  useEffect(() => { firstField.current?.focus(); }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const trimmed = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]));
      await onSubmit(trimmed);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That did not work. Try again.'));
      setBusy(false);
    }
  }

  const dialogRef = useDialogFocus<HTMLDivElement>();
  return <div className="card-preview-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <div ref={dialogRef} className="card-preview-modal card-preview-modal-single" role="dialog" aria-modal="true" aria-label={t(title)}>
      <header>
        <div>
          <h2>{t(title)}</h2>
          {description ? <p>{typeof description === 'string' ? t(description) : description}</p> : null}
        </div>
        <button className="icon-btn" onClick={onClose} aria-label={t('Close')} disabled={busy}><X size={18}/></button>
      </header>
      <form className="request-edit-form" onSubmit={(event) => void submit(event)}>
        {before}
        {fields.map((field, index) => <label className="field" key={field.name}>
          <span>{t(field.label)}{field.required === false ? '' : ' *'}</span>
          {field.kind === 'textarea'
            ? <textarea
                ref={index === 0 ? (element) => { firstField.current = element; } : undefined}
                className="prompt-textarea"
                rows={4}
                required={field.required !== false}
                minLength={field.minLength ?? 0}
                maxLength={field.maxLength ?? 1000}
                placeholder={t(field.placeholder ?? '')}
                value={values[field.name] ?? ''}
                onChange={(event) => setValues((current) => ({ ...current, [field.name]: event.target.value }))}
              />
            : field.kind === 'password'
              // A password (e.g. Reset password) gets the show/hide eye.
              ? <PasswordInput
                  ref={index === 0 ? (element) => { firstField.current = element; } : undefined}
                  autoComplete="new-password"
                  required={field.required !== false}
                  minLength={field.minLength ?? 0}
                  maxLength={field.maxLength ?? 254}
                  placeholder={t(field.placeholder ?? '')}
                  value={values[field.name] ?? ''}
                  onChange={(event) => setValues((current) => ({ ...current, [field.name]: event.target.value }))}
                />
              : <input
                  ref={index === 0 ? (element) => { firstField.current = element; } : undefined}
                  type="text"
                  required={field.required !== false}
                  minLength={field.minLength ?? 0}
                  maxLength={field.maxLength ?? 254}
                  placeholder={t(field.placeholder ?? '')}
                  value={values[field.name] ?? ''}
                  onChange={(event) => setValues((current) => ({ ...current, [field.name]: event.target.value }))}
                />}
          {field.hint ? <small className="prompt-hint">{t(field.hint)}</small> : null}
        </label>)}
        {error ? <div className="form-error" role="alert">{t(error)}</div> : null}
        <div className="request-edit-actions">
          <button type="button" className="outline-btn" onClick={onClose} disabled={busy}>{t('Cancel')}</button>
          <button type="submit" className="primary-btn small-btn" disabled={busy}>
            {busy ? <LoaderCircle size={14} className="spin"/> : null}{busy ? t('Saving…') : t(submitLabel)}
          </button>
        </div>
      </form>
    </div>
  </div>;
}

export type ReturnChoice = { value: string; label: string; hint?: string };

/// A choice's label starts a line of its own ("The coordinator"), so it carries a capital. Dropped
/// into the middle of a sentence it would read "Message to The coordinator", which is wrong.
function midSentence(label: string): string {
  return label.replace(/^The\b/, 'the');
}

/// Sending a request back: who it goes to, and why.
///
/// A reason is required, because whoever receives it cannot act on an empty return. When there is
/// more than one stage it can go back to, the person picks (owner's instruction, 24 November 2026);
/// with only one, the dialog says where it is going instead of asking a question with one answer.
export function ReasonDialog({ title, description, placeholder, submitLabel, targets, onSubmit, onClose }: {
  title: string;
  description?: ReactNode;
  placeholder?: string;
  submitLabel?: string;
  targets: ReturnChoice[];
  onSubmit: (reason: string, target: string) => Promise<void> | void;
  onClose: () => void;
}) {
  const [target, setTarget] = useState(targets[0]?.value ?? '');
  const chosen = targets.find((option) => option.value === target) ?? targets[0];
  // In Arabic the label is simply translated; the lower-casing is only for an English sentence.
  const who = isArabic() ? t(chosen?.label ?? 'them') : midSentence(chosen?.label ?? 'them');

  return <PromptDialog
    title={title}
    {...(description ? { description } : {})}
    submitLabel={submitLabel ?? t('Send it back')}
    before={targets.length > 1
      ? <fieldset className="return-targets">
          <legend>{t('Send it back to')}</legend>
          {targets.map((option) => <label className="return-target" key={option.value}>
            <input type="radio" name="returnTo" value={option.value} checked={target === option.value} onChange={() => setTarget(option.value)}/>
            <span><strong>{t(option.label)}</strong>{option.hint ? <small>{t(option.hint)}</small> : null}</span>
          </label>)}
        </fieldset>
      : <p className="return-single">{t('Going back to')} <strong>{who}</strong>.{chosen?.hint ? ` ${t(chosen.hint)}` : ''}</p>}
    fields={[{
      name: 'reason',
      label: t('Message to {who}').replace('{who}', who),
      kind: 'textarea',
      minLength: 3,
      maxLength: 1000,
      placeholder: placeholder ?? 'Say what needs to change, so it can be fixed in one go.',
      hint: t('They see this message on the request.'),
    }]}
    onSubmit={(values) => onSubmit(values['reason'] ?? '', target)}
    onClose={onClose}
  />;
}
