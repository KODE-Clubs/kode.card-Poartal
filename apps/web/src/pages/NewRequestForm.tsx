import { useEffect, useState } from 'react';
import { ArrowRight, FileImage, Plus } from 'lucide-react';
import { EMPLOYEE_ID_PREFIX, STAFF_ID_DIGITS_MESSAGE, STAFF_NUMBER_LENGTH, bareEmployeeId, createCardRequestSchema } from '@kode/shared';
import { STAFF_LEVELS, STAFF_LEVEL_LABELS } from '@kode/card-template';
import { api } from '../lib/api.js';
import { t } from '../lib/i18n.js';

type FormData = { employeeId: string; firstName: string; lastName: string; jobTitleId: string; departmentId: string; staffLevel: string };
const empty: FormData = { employeeId: '', firstName: '', lastName: '', jobTitleId: '', departmentId: '', staffLevel: '' };
type Department = { id: number; name: string };
type JobTitle = { id: number; name: string };

export function NewRequestForm({ onAction }: { onAction: (message: string) => void }) {
  const [form, setForm] = useState(empty);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [departmentsLoaded, setDepartmentsLoaded] = useState(false);
  const [jobTitles, setJobTitles] = useState<JobTitle[]>([]);
  const [titlesLoading, setTitlesLoading] = useState(false);
  const [photoName, setPhotoName] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [draftId, setDraftId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ items: Department[] }>('/requests/departments')
      .then((data) => {
        setDepartments(data.items);
        // A coordinator who may file for just one department does not have to pick it.
        if (data.items.length === 1) setForm((current) => current.departmentId ? current : { ...current, departmentId: String(data.items[0]!.id) });
      })
      .catch((cause) => setError(cause.message))
      .finally(() => setDepartmentsLoaded(true));
  }, []);

  // A job title belongs to one department, so the list is fetched for the chosen department and
  // the field stays disabled until a department is picked (addendum v2, section 3).
  useEffect(() => {
    if (!form.departmentId) { setJobTitles([]); return; }
    let active = true;
    setTitlesLoading(true);
    api<{ items: JobTitle[] }>(`/requests/job-titles?departmentId=${encodeURIComponent(form.departmentId)}`)
      .then((data) => { if (active) setJobTitles(data.items); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : t('Could not load job titles.')); })
      .finally(() => { if (active) setTitlesLoading(false); });
    return () => { active = false; };
  }, [form.departmentId]);

  const put = (key: keyof FormData, value: string) => setForm((current) => ({ ...current, [key]: value }));
  /// Changing the department clears the job title, because the old one belongs to the old list.
  const putDepartment = (value: string) => setForm((current) => ({ ...current, departmentId: value, jobTitleId: '' }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    const parsed = createCardRequestSchema.safeParse(form);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? t('Check the employee details.')); return; }
    if (!photo && !draftId) { setError('Choose a clear employee photo before submitting.'); return; }
    setBusy(true);
    try {
      let id = draftId;
      let version = 1;
      if (!id) {
        const created = await api<{ item: { id: number; version: number } }>('/requests', { method: 'POST', body: JSON.stringify(parsed.data) });
        id = created.item.id;
        version = created.item.version;
        setDraftId(id);
      }
      if (photo) {
        const body = new FormData();
        body.append('photo', photo);
        const uploaded = await api<{ item: { version: number } }>(`/requests/${id}/photo`, { method: 'POST', body });
        version = uploaded.item.version;
      }
      await api(`/requests/${id}/submit`, { method: 'POST', body: JSON.stringify({ version }) });
      onAction(t(`Request #${id} submitted to HR.`));
      setForm(empty);
      setPhotoName('');
      setPhoto(null);
      setDraftId(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not submit request.'));
    } finally {
      setBusy(false);
    }
  }

  return <section className="staff-card-request-grid">
    <article className="panel form-panel">
      <div className="section-title"><span className="section-number">01</span><div><h2>{t('Employee details')}</h2><p>{t('Enter the information exactly as it should appear on the card.')}</p></div></div>
      <form onSubmit={submit}>
        <div className="form-grid">
          <Field label={t('Staff ID')} placeholder={t('e.g. 2050')} prefix={EMPLOYEE_ID_PREFIX} required numeric value={form.employeeId} onChange={(value) => put('employeeId', bareEmployeeId(value))}/>
          <Field label={t('First name')} placeholder={t('First name')} required value={form.firstName} onChange={(value) => put('firstName', value)}/>
          <Field label={t('Last name')} placeholder={t('Last name')} required value={form.lastName} onChange={(value) => put('lastName', value)}/>
          <label className="field"><span>{t('Department')} <b>*</b></span><select required value={form.departmentId} onChange={(event) => putDepartment(event.target.value)}><option value="" disabled>{t('Select department')}</option>{departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>{departmentsLoaded && !departments.length && <small className="field-hint-error" role="status">{t('No department is set up for you to open requests for. Ask the Admin.')}</small>}</label>
          <label className="field"><span>{t('Job title')} <b>*</b></span><select required disabled={!form.departmentId || titlesLoading} value={form.jobTitleId} onChange={(event) => put('jobTitleId', event.target.value)}><option value="" disabled>{jobTitleHint(form.departmentId, titlesLoading, jobTitles.length)}</option>{jobTitles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="field"><span>{t('Staff level')} <b>*</b></span><select required value={form.staffLevel} onChange={(event) => put('staffLevel', event.target.value)}><option value="" disabled>{t('Select level')}</option>{STAFF_LEVELS.map((level) => <option key={level} value={level}>{STAFF_LEVEL_LABELS[level]}</option>)}</select></label>
        </div>
        <label className="photo-upload">
          <span className="upload-icon"><FileImage size={19}/></span>
          <span className="upload-copy"><strong>{t('Employee photo')}</strong><span>{t('JPG or PNG, up to 5 MB. Minimum 470 × 500 pixels; crop is 47:50.')}</span><small>{photoName || t('Choose the photo that will be printed on the card.')}</small></span>
          <span className="outline-btn"><Plus size={14}/> {t('Choose photo')}<input type="file" accept="image/jpeg,image/png,image/webp" required={!draftId} onChange={(event) => { const selected = event.target.files?.[0] ?? null; setPhotoName(selected?.name ?? ''); setPhoto(selected); setError(''); }}/></span>
        </label>
        {error && <div className="form-error" role="alert">{t(error)}</div>}
        <div className="form-end"><span>{t('Fields marked with')} <b>*</b> {t('are required')}</span><div><button type="button" className="outline-btn" onClick={() => { localStorage.setItem('kode-request-draft', JSON.stringify(form)); onAction('Draft saved in this browser.'); }}>{t('Save draft')}</button><button className="primary-btn" type="submit" disabled={busy}>{busy ? t('Submitting…') : t('Submit to HR')} <ArrowRight size={16}/></button></div></div>
      </form>
    </article>
  </section>;
}

/// What the closed job title list says before one can be chosen.
function jobTitleHint(departmentId: string, loading: boolean, count: number): string {
  if (!departmentId) return t('Choose a department first');
  if (loading) return t('Loading job titles…');
  return count ? 'Select job title' : t('This department has no job titles yet');
}

/// `prefix` is a fixed piece of the value the person does not type, such as the `ID#` every staff
/// number carries. It sits inside the box so what they see is the whole value, not half of it.
/// `numeric` keeps the box to digits 0-9 (the Staff ID rule): any other character is dropped as it
/// is typed or pasted, and a short message says why, instead of failing later on submit. The box
/// also stops at four digits, because that is the whole staff number (owner's instruction,
/// 25 November 2026); a number that is too short is caught on submit, where the message can say so.
function Field({ label, placeholder, prefix, required, numeric, value, onChange }: { label: string; placeholder: string; prefix?: string; required?: boolean; numeric?: boolean; value: string; onChange: (value: string) => void }) {
  const [rejected, setRejected] = useState(false);
  const change = (raw: string) => {
    if (!numeric) return onChange(raw);
    const bare = bareEmployeeId(raw);
    const digits = bare.replace(/\D/g, '');
    setRejected(digits !== bare);
    onChange(digits.slice(0, STAFF_NUMBER_LENGTH));
  };
  const input = <input required={required} value={value} placeholder={placeholder} onChange={(event) => change(event.target.value)} {...(numeric ? { inputMode: 'numeric' as const, pattern: '[0-9]*', maxLength: STAFF_NUMBER_LENGTH, title: STAFF_ID_DIGITS_MESSAGE } : {})}/>;
  return <label className="field"><span>{label}{required && <b> *</b>}</span>
    {prefix ? <span className="prefixed-input"><span className="input-prefix" aria-hidden="true">{prefix}</span>{input}</span> : input}
    {rejected && <small className="field-hint-error" role="status">{STAFF_ID_DIGITS_MESSAGE}</small>}
  </label>;
}
