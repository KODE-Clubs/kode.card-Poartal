import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { STAFF_LEVELS, STAFF_LEVEL_LABELS, type StaffLevel } from '@kode/card-template';
import { EMPLOYEE_ID_PREFIX, bareEmployeeId } from '@kode/shared';
import { api } from '../lib/api.js';
import './card-preview-dialog.css';
import { t } from '../lib/i18n.js';
import { useDialogFocus } from '../lib/useDialogFocus.js';

export type EditableRequest = {
  id: number;
  version: number;
  employeeId: string;
  firstName: string;
  lastName: string;
  jobTitle: string;
  staffLevel: string;
  departmentId: number;
  department: { name: string };
};

type JobTitle = { id: number; name: string };

/// HR's correction form (addendum v2, section 5). Only the fields printed on the card, and only
/// the job titles of the request's own department. A wrong department is a return, not an edit.
/// `as` picks which correction route the form posts to, because each one is open at a different
/// point in the request's life:
///   'hr'           leaves the request with HR            (HR and the Admin)
///   'it'           leaves the card in the print queue    (IT and the Admin)
///   'coordinator'  only while the request is a draft or has been returned to them
export function RequestEditDialog({ request, as = 'hr', onSaved, onClose }: { request: EditableRequest; as?: 'hr' | 'it' | 'coordinator'; onSaved: (message: string) => void; onClose: () => void }) {
  const [form, setForm] = useState({
    employeeId: request.employeeId,
    firstName: request.firstName,
    lastName: request.lastName,
    staffLevel: request.staffLevel,
    jobTitleId: '',
  });
  const [jobTitles, setJobTitles] = useState<JobTitle[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api<{ items: JobTitle[] }>(`/requests/job-titles?departmentId=${request.departmentId}`)
      .then((data) => {
        if (!active) return;
        setJobTitles(data.items);
        const current = data.items.find((item) => item.name === request.jobTitle);
        if (current) setForm((old) => ({ ...old, jobTitleId: String(current.id) }));
      })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : t('Could not load job titles.')); });
    return () => { active = false; };
  }, [request.departmentId, request.jobTitle]);

  const put = (key: keyof typeof form, value: string) => setForm((old) => ({ ...old, [key]: value }));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const patch: Record<string, unknown> = { version: request.version };
      if (form.employeeId.trim() !== request.employeeId) patch['employeeId'] = form.employeeId.trim();
      if (form.firstName.trim() !== request.firstName) patch['firstName'] = form.firstName.trim();
      if (form.lastName.trim() !== request.lastName) patch['lastName'] = form.lastName.trim();
      if (form.staffLevel !== request.staffLevel) patch['staffLevel'] = form.staffLevel;
      const chosen = jobTitles.find((item) => String(item.id) === form.jobTitleId);
      if (chosen && chosen.name !== request.jobTitle) patch['jobTitleId'] = chosen.id;
      if (Object.keys(patch).length === 1) { setError('Change something first, or close this form.'); setBusy(false); return; }
      const route = as === 'coordinator' ? `/requests/${request.id}` : `/requests/${request.id}/${as}`;
      await api(route, { method: 'PATCH', body: JSON.stringify(patch) });
      onSaved(as === 'coordinator'
        ? t(`Request #${request.id} updated. Send it on when you are ready.`)
        : t(`Request #${request.id} corrected by ${as === 'it' ? 'IT' : 'HR'}.`));
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not save the correction.'));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const dialogRef = useDialogFocus<HTMLElement>();
  return <div className="card-preview-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={dialogRef} className="card-preview-modal card-preview-modal-single" role="dialog" aria-modal="true" aria-label={t('Correct request')}>
      <header>
        <div><h2>{t(as === 'coordinator' ? t('Edit this request') : t('Correct this request'))}</h2><p>{request.department.name} · {t('the colours follow the staff level')}</p></div>
        <button type="button" className="icon-btn" aria-label={t('Close')} onClick={onClose}><X size={18}/></button>
      </header>
      <form onSubmit={save} className="request-edit-form">
        <label className="field"><span>{t('Staff ID')}</span><span className="prefixed-input"><span className="input-prefix" aria-hidden="true">{EMPLOYEE_ID_PREFIX}</span><input value={bareEmployeeId(form.employeeId)} inputMode="numeric" pattern="[0-9]*" title={t('Staff ID must contain numbers only (0-9).')} onChange={(event) => put('employeeId', bareEmployeeId(event.target.value).replace(/\D/g, ''))} required/></span></label>
        <label className="field"><span>{t('First name')}</span><input value={form.firstName} onChange={(event) => put('firstName', event.target.value)} required/></label>
        <label className="field"><span>{t('Last name')}</span><input value={form.lastName} onChange={(event) => put('lastName', event.target.value)} required/></label>
        <label className="field"><span>{t('Job title')}</span><select value={form.jobTitleId} onChange={(event) => put('jobTitleId', event.target.value)}><option value="" disabled>{t('Select job title')}</option>{jobTitles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label className="field"><span>{t('Staff level')}</span><select value={form.staffLevel} onChange={(event) => put('staffLevel', event.target.value)}>{STAFF_LEVELS.map((level: StaffLevel) => <option key={level} value={level}>{STAFF_LEVEL_LABELS[level]}</option>)}</select></label>
        {error && <div className="form-error" role="alert">{t(error)}</div>}
        <div className="request-edit-actions">
          <button type="button" className="outline-btn" onClick={onClose}>{t('Cancel')}</button>
          <button className="primary-btn" disabled={busy}>{busy ? t('Saving…') : t('Save correction')}</button>
        </div>
      </form>
    </section>
  </div>;
}
