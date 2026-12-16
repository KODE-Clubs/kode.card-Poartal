import { useEffect, useState } from 'react';
import { PasswordInput } from '../components/PasswordInput.js';
import { DepartmentChecklist } from '../components/DepartmentChecklist.js';
import { Activity, BriefcaseBusiness, Palette, Pencil, Plus, Save, ShieldCheck, UserRoundCog } from 'lucide-react';
import {
  BACK_COLOR_VALUES, DEFAULT_LEVEL_COLOR_RULES, FRONT_TEMPLATE_COLORS, STAFF_LEVELS, STAFF_LEVEL_LABELS,
  type BackColor, type FrontTemplate, type LevelColorRule, type StaffLevel,
} from '@kode/card-template';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@kode/shared';
import { api } from '../lib/api.js';
import { AdminDashboard } from './AdminDashboard.js';
import { PromptDialog, type PromptField, type PromptValues } from '../components/PromptDialog.js';
import './admin-card-colors.css';
import { t } from '../lib/i18n.js';

type Settings = {
  recipients: { hr: string; marketing: string; it: string; admin: string };
  mailFrom: string;
  publicBaseUrl: string;
  notificationsEnabled: boolean;
  remindersEnabled: boolean;
  reminderHours: number;
  hrMayEdit: boolean;
  itMayEdit: boolean;
  workflowEndpoints: { eventRouter: string };
};
type Department = { id: number; name: string; active: boolean };
type JobTitle = { id: number; name: string; departmentId: number; active: boolean; department: { name: string } | null };
type AdminUser = { id: number; name: string; email: string; role: string; departmentId: number | null; allowedDepartmentIds: number[]; department: { name: string } | null; active: boolean; mustChangePassword?: boolean; createdAt: string };
type ActivityItem = { id: string; source: 'request' | 'admin' | 'email'; action: string; actorId?: number | null; actorRole?: string; status?: string; attempts?: number; lastError?: string | null; createdAt: string; entity?: string; entityId?: string | null; requestId?: number; request?: { id?: number; employeeId: string; firstName: string; lastName: string }; reason?: string | null };
type CreateUser = { name: string; email: string; password: string; role: string; departmentId: string; allowedDepartmentIds: number[] };

const initial: Settings = {
  recipients: { hr: '', marketing: '', it: '', admin: '' },
  mailFrom: '', publicBaseUrl: `${window.location.origin}${import.meta.env.BASE_URL}`.replace(/\/$/, ''),
  notificationsEnabled: true, remindersEnabled: true, reminderHours: 48, hrMayEdit: true, itMayEdit: true,
  workflowEndpoints: { eventRouter: '/webhook/portal-events' },
};
const roles = ['COORDINATOR', 'HR', 'MARKETING', 'IT', 'ADMIN'];
type RecipientStage = keyof Settings['recipients'];
/// One address per stage, in the order a request passes through them (addendum v2, section 4).
const RECIPIENT_FIELDS: [RecipientStage, string, string][] = [
  ['hr', t('HR review address'), 'hr-cards@company.com'],
  ['marketing', t('Marketing address'), 'design@company.com'],
  ['it', t('IT print address'), 'it-print@company.com'],
  ['admin', t('Administrator address · alerts and escalations'), 'admin@company.com'],
];

function mergeSettings(old: Settings, incoming: Partial<Settings>): Settings {
  return {
    ...old, ...incoming,
    recipients: { ...old.recipients, ...incoming.recipients },
    workflowEndpoints: { ...old.workflowEndpoints, ...incoming.workflowEndpoints },
  };
}
const emptyUser: CreateUser = { name: '', email: '', password: '', role: 'COORDINATOR', departmentId: '', allowedDepartmentIds: [] };

export function AdminSettings({ onAction }: { onAction: (message: string) => void }) {
  const [settings, setSettings] = useState(initial);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [newDepartment, setNewDepartment] = useState('');
  const [jobTitles, setJobTitles] = useState<JobTitle[]>([]);
  const [newJobTitle, setNewJobTitle] = useState({ name: '', departmentId: '' });
  const [newUser, setNewUser] = useState(emptyUser);
  const [busy, setBusy] = useState(false);
  const [busyUserId, setBusyUserId] = useState<number | null>(null);
  // One dialog serves every rename and reset on this page, in place of window.prompt.
  const [prompt, setPrompt] = useState<{ title: string; description?: string; submitLabel?: string; fields: PromptField[]; onSubmit: (values: PromptValues) => Promise<void> } | null>(null);
  const [levelColors, setLevelColors] = useState<LevelColorRule[]>(orderRules(DEFAULT_LEVEL_COLOR_RULES));
  const [savingColors, setSavingColors] = useState(false);
  const [error, setError] = useState('');
  const [createdNote, setCreatedNote] = useState('');

  async function refreshManagement() {
    try {
      const [userResult, departmentResult, jobTitleResult, activityResult] = await Promise.all([
        api<{ items: AdminUser[] }>('/admin/users'),
        api<{ items: Department[] }>('/admin/departments'),
        api<{ items: JobTitle[] }>('/admin/job-titles'),
        api<{ items: ActivityItem[] }>('/admin/activity?limit=40'),
      ]);
      setUsers(userResult.items);
      setDepartments(departmentResult.items);
      setJobTitles(jobTitleResult.items);
      setActivity(activityResult.items);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not load Admin data.'));
    }
  }

  useEffect(() => {
    api<{ settings: Partial<Settings> }>('/admin/settings')
      .then((data) => setSettings((old) => mergeSettings(old, data.settings)))
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : t('Could not load portal settings.')));
    api<{ rules: LevelColorRule[] }>('/admin/level-colors')
      .then((data) => setLevelColors(orderRules(data.rules)))
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : t('Could not load the level colours.')));
    void refreshManagement();
  }, []);

  const update = <K extends keyof Settings>(key: K, value: Settings[K]) => setSettings((old) => ({ ...old, [key]: value }));
  const updateRecipient = (stage: RecipientStage, value: string) => setSettings((old) => ({ ...old, recipients: { ...old.recipients, [stage]: value } }));
  const updateEndpoint = (key: keyof Settings['workflowEndpoints'], value: string) => setSettings((old) => ({ ...old, workflowEndpoints: { ...old.workflowEndpoints, [key]: value } }));
  const updateLevelColor = (level: StaffLevel, patch: Partial<LevelColorRule>) =>
    setLevelColors((old) => old.map((rule) => rule.level === level ? { ...rule, ...patch } : rule));

  async function saveLevelColors() {
    setSavingColors(true); setError('');
    try {
      const result = await api<{ rules: LevelColorRule[] }>('/admin/level-colors', { method: 'PUT', body: JSON.stringify({ rules: levelColors }) });
      setLevelColors(orderRules(result.rules));
      onAction('Card colours for each staff level saved. Cards already approved keep their colours.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not save the level colours.'));
    } finally { setSavingColors(false); }
  }

  async function saveSettings(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const result = await api<{ settings: Settings }>('/admin/settings', { method: 'PATCH', body: JSON.stringify(settings) });
      setSettings((old) => mergeSettings(old, result.settings));
      onAction('Admin portal and notification settings saved.');
      await refreshManagement();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not save settings.'));
    } finally { setBusy(false); }
  }

  async function createDepartment(event: React.FormEvent) {
    event.preventDefault(); setError('');
    try {
      await api('/admin/departments', { method: 'POST', body: JSON.stringify({ name: newDepartment }) });
      setNewDepartment(''); await refreshManagement(); onAction('Department added.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('Could not add department.')); }
  }

  async function updateDepartment(department: Department, name: string) {
    await api(`/admin/departments/${department.id}`, { method: 'PATCH', body: JSON.stringify({ name }) });
    await refreshManagement(); onAction('Department name updated.');
  }

  async function toggleDepartment(department: Department) {
    try {
      await api(`/admin/departments/${department.id}`, { method: 'PATCH', body: JSON.stringify({ active: !department.active }) });
      await refreshManagement(); onAction(department.active ? t('Department deactivated for new requests.') : t('Department activated.'));
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('Could not update department.')); }
  }

  async function createJobTitle(event: React.FormEvent) {
    event.preventDefault(); setError('');
    if (!newJobTitle.departmentId) { setError('Choose the department this job title belongs to.'); return; }
    try {
      await api('/admin/job-titles', { method: 'POST', body: JSON.stringify({ name: newJobTitle.name, departmentId: Number(newJobTitle.departmentId) }) });
      setNewJobTitle({ name: '', departmentId: newJobTitle.departmentId });
      await refreshManagement();
      onAction('Job title added.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('Could not add the job title.')); }
  }

  async function updateJobTitle(title: JobTitle, patch: { name?: string; departmentId?: number; active?: boolean }) {
    setError('');
    try {
      await api(`/admin/job-titles/${title.id}`, { method: 'PATCH', body: JSON.stringify(patch) });
      await refreshManagement();
      onAction('Job title updated.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('Could not update the job title.')); }
  }

  /// Renaming a job title from the dialog. It rethrows, so the dialog shows the message and keeps
  /// what was typed, instead of closing and dropping it into the page banner.
  async function renameJobTitle(title: JobTitle, name: string) {
    await api(`/admin/job-titles/${title.id}`, { method: 'PATCH', body: JSON.stringify({ name }) });
    await refreshManagement();
    onAction('Job title updated.');
  }



  async function createUser(event: React.FormEvent) {
    event.preventDefault(); setError(''); setCreatedNote('');
    try {
      if (newUser.password && newUser.password.length < PASSWORD_MIN_LENGTH) { setError(`The password must have at least ${PASSWORD_MIN_LENGTH} characters.`); return; }
      // An empty password box means "use the portal's default initial password".
      const result = await api<{ initialPassword: string | null }>('/admin/users', { method: 'POST', body: JSON.stringify({ ...newUser, departmentId: newUser.departmentId ? Number(newUser.departmentId) : null }) });
      setNewUser(emptyUser); await refreshManagement();
      onAction('Portal account created.');
      // Stays on screen (unlike the toast) so the Admin can pass the password on.
      setCreatedNote(result.initialPassword
        ? `Account created. Initial password: ${result.initialPassword}. They will choose their own at first sign-in.`
        : 'Account created. They will choose their own password at first sign-in.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('Could not create the account.')); }
  }

  async function updateUser(user: AdminUser, patch: { name?: string; email?: string; role?: string; departmentId?: number | null; allowedDepartmentIds?: number[]; active?: boolean; password?: string }) {
    setBusyUserId(user.id); setError('');
    try {
      await api(`/admin/users/${user.id}`, { method: 'PATCH', body: JSON.stringify(patch) });
      await refreshManagement(); onAction('Account settings updated.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('Could not update the account.')); }
    finally { setBusyUserId(null); }
  }

  async function editUser(user: AdminUser, name: string, email: string) {
    setBusyUserId(user.id);
    try {
      await api(`/admin/users/${user.id}`, { method: 'PATCH', body: JSON.stringify({ name, email }) });
      await refreshManagement(); onAction('Account settings updated.');
    } finally { setBusyUserId(null); }
  }

  async function resetPassword(user: AdminUser, password: string) {
    if (password.length < PASSWORD_MIN_LENGTH) throw new Error(`The password must have at least ${PASSWORD_MIN_LENGTH} characters.`);
    setBusyUserId(user.id);
    try {
      await api(`/admin/users/${user.id}`, { method: 'PATCH', body: JSON.stringify({ password }) });
      await refreshManagement(); onAction(`Temporary password set for ${user.name}.`);
    } finally { setBusyUserId(null); }
  }

  return <>
    <section className="admin-banner"><div className="admin-shield"><ShieldCheck size={22}/></div><div><strong>{t('Administrator workspace')}</strong><p>{t('Manage the people, workflow routing, and notifications for the portal.')}</p></div><span className="admin-only">{t('ADMIN ONLY')}</span></section>
    {error && <div className="form-error admin-global-error" role="alert">{t(error)}</div>}
    <AdminDashboard onAction={onAction}/>
    <div className="settings-admin-grid">
      <form className="panel admin-settings-form" onSubmit={saveSettings}>
        <div className="panel-heading"><div><h2>{t('Notifications and workflow')}</h2><p>{t('Changes are included in new portal events.')}</p></div><Activity size={18} className="muted"/></div>
        <p className="admin-field-note">{t('Each stage has its own address. Leave one empty and that stage gets no email until you fill it in.')}</p>
        {RECIPIENT_FIELDS.map(([stage, label, placeholder]) =>
          <AdminField key={stage} label={label} type="email" value={settings.recipients[stage]} onChange={(value) => updateRecipient(stage, value)} placeholder={placeholder}/>)}
        <AdminField label={t('Sender address · the shared mailbox')} type="email" value={settings.mailFrom} onChange={(value) => update('mailFrom', value)} placeholder="cards@kodesportsclub.com"/>
        <AdminField label={t('Public portal URL')} type="url" value={settings.publicBaseUrl} onChange={(value) => update('publicBaseUrl', value)} placeholder="https://cards.company.com"/>
        <label className="field admin-field"><span>{t('Remind after (hours)')}</span><input type="number" min="1" max="720" value={settings.reminderHours} onChange={(event) => update('reminderHours', Number(event.target.value))}/></label>
        <AdminField label={t('WF1 event-router webhook path')} type="text" value={settings.workflowEndpoints.eventRouter} onChange={(value) => updateEndpoint('eventRouter', value)} placeholder="/webhook/portal-events"/>
        
        <div className="admin-toggles"><Toggle label={t('Email workflow notifications')} checked={settings.notificationsEnabled} onChange={(value) => update('notificationsEnabled', value)}/><Toggle label={t('Daily reminder workflow')} checked={settings.remindersEnabled} onChange={(value) => update('remindersEnabled', value)}/><Toggle label={t('HR may correct a request instead of returning it')} checked={settings.hrMayEdit} onChange={(value) => update('hrMayEdit', value)}/><Toggle label={t('IT may correct a card waiting to print')} checked={settings.itMayEdit} onChange={(value) => update('itMayEdit', value)}/></div>
        <button className="primary-btn save-settings" disabled={busy}><Save size={15}/>{busy ? t('Saving…') : t('Save settings')}</button>
      </form>
      <aside className="panel admin-settings-note"><h2>{t('Workflow status')}</h2><p>Email events go to n8n over a signed private route. The card PDF is built inside the portal when IT asks for it, so there is no build workflow to watch. SMTP credentials and signing keys stay in deployment secrets.</p><div className="workflow-status"><i/> WF1 · Event email routing</div><div className="workflow-status"><i/> WF2 · Daily reminders</div><div className="workflow-status"><i/> WF3 · Failure alerts</div><p className="admin-secret-note">{t('The stage addresses, the sender and the reminder rules apply to new events. Mail passwords and signing keys live in the deployment environment, never here.')}</p></aside>
    </div>

    <section className="panel admin-management-section level-colors-panel">
      <div className="panel-heading"><div><h2>{t('Card colours by staff level')}</h2><p>{t('The level a coordinator picks decides the printed colours. A card that is already with HR, Marketing or IT keeps the colours it was submitted with.')}</p></div><Palette size={19} className="muted"/></div>
      <div className="level-color-grid">
        {levelColors.map((rule) => <article className="level-color-card" key={rule.level}>
          <header><strong>{STAFF_LEVEL_LABELS[rule.level]}</strong></header>
          <label className="field"><span>{t('Front template')}</span><select value={rule.frontTemplate} onChange={(event) => updateLevelColor(rule.level, { frontTemplate: event.target.value as FrontTemplate })}>{(Object.keys(FRONT_TEMPLATE_COLORS) as FrontTemplate[]).map((value) => <option key={value} value={value}>{FRONT_TEMPLATE_COLORS[value].label}</option>)}</select></label>
          <label className="field"><span>{t('Back colour')}</span><select value={rule.backColor} onChange={(event) => updateLevelColor(rule.level, { backColor: event.target.value as BackColor })}>{(Object.keys(BACK_COLOR_VALUES) as BackColor[]).map((value) => <option key={value} value={value}>{BACK_COLOR_VALUES[value].label}</option>)}</select></label>
          <div className="level-color-swatches">
            <span className="level-color-swatch" style={{ background: '#FFFFFF', color: FRONT_TEMPLATE_COLORS[rule.frontTemplate].name, borderColor: FRONT_TEMPLATE_COLORS[rule.frontTemplate].jobTitle }}>{t('Front')}</span>
            <span className="level-color-swatch" style={{ background: BACK_COLOR_VALUES[rule.backColor].background, color: BACK_COLOR_VALUES[rule.backColor].logo, borderColor: BACK_COLOR_VALUES[rule.backColor].logo }}>{t('Back')}</span>
          </div>
        </article>)}
      </div>
      <button type="button" className="primary-btn save-settings" disabled={savingColors} onClick={() => void saveLevelColors()}><Save size={15}/>{savingColors ? t('Saving…') : t('Save level colours')}</button>
    </section>

    <section className="panel admin-management-section">
      <div className="panel-heading"><div><h2>{t('Portal accounts')}</h2><p>{t('Add people, set their work role, assign a department, or temporarily disable access.')}</p></div><UserRoundCog size={19} className="muted"/></div>
      <form className="admin-create-form" onSubmit={createUser}>
        <AdminInput label={t('Full name')} value={newUser.name} onChange={(value) => setNewUser({ ...newUser, name: value })} required/>
        <AdminInput label={t('Email address')} type="email" value={newUser.email} onChange={(value) => setNewUser({ ...newUser, email: value })} required/>
        <AdminInput label={t(`Initial password · optional, at least ${PASSWORD_MIN_LENGTH} characters`)} type="password" value={newUser.password} onChange={(value) => setNewUser({ ...newUser, password: value })} placeholder={t('Empty = the default initial password')}/>
        <label className="field"><span>{t('Portal role')}</span><select value={newUser.role} onChange={(event) => setNewUser({ ...newUser, role: event.target.value })}>{roles.map((role) => <option key={role}>{role}</option>)}</select></label>
        <label className="field"><span>{t('Department')}</span><select value={newUser.departmentId} onChange={(event) => setNewUser({ ...newUser, departmentId: event.target.value })}><option value="">{t('No department')}</option>{departments.filter((department) => department.active).map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
        {newUser.role === 'COORDINATOR' && <DepartmentChecklist departments={departments} selected={newUser.allowedDepartmentIds} onChange={(allowedDepartmentIds) => setNewUser({ ...newUser, allowedDepartmentIds })} label={t('Allowed departments')} hint={t('Tick every department this coordinator may open requests for. Leave all unticked to allow only their home department.')}/>}
        <button className="primary-btn"><Plus size={15}/> {t('Add account')}</button>
      </form>
      {createdNote && <div className="form-success" role="status"><span>{t(createdNote)}</span><button type="button" className="text-btn" onClick={() => setCreatedNote('')}>{t('Dismiss')}</button></div>}
      <div className="table-scroll"><table><thead><tr><th>{t('PERSON')}</th><th>{t('ROLE')}</th><th>{t('DEPARTMENT')}</th><th>{t('ALLOWED DEPARTMENTS')}</th><th>{t('ACCESS')}</th><th></th></tr></thead><tbody>
        {users.map((user) => <tr key={user.id}><td><div className="employee-cell"><div className="employee-avatar">{user.name.split(' ').map((part) => part[0]).join('').slice(0, 2)}</div><div><strong>{user.name}</strong><small>{user.email}</small></div></div></td>
          <td><select aria-label={t(`Role for ${user.name}`)} value={user.role} disabled={busyUserId === user.id} onChange={(event) => void updateUser(user, { role: event.target.value })}>{roles.map((role) => <option key={role}>{role}</option>)}</select></td>
          <td><select aria-label={t(`Department for ${user.name}`)} value={user.departmentId ?? ''} disabled={busyUserId === user.id} onChange={(event) => void updateUser(user, { departmentId: event.target.value ? Number(event.target.value) : null })}><option value="">{t('No department')}</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}{department.active ? '' : ' · inactive'}</option>)}</select></td>
          <td>{user.role === 'COORDINATOR'
            ? <details className="dept-details"><summary>{user.allowedDepartmentIds.length ? t(`${user.allowedDepartmentIds.length} departments`) : t('Home department only')}</summary>
                <DepartmentChecklist departments={departments} selected={user.allowedDepartmentIds} disabled={busyUserId === user.id} label={t(`Allowed departments for ${user.name}`)} onChange={(allowedDepartmentIds) => void updateUser(user, { allowedDepartmentIds })}/></details>
            : <span className="muted">—</span>}</td>
          <td><span className={`status-pill ${user.active ? 'green' : 'orange'}`}><i/>{t(user.active ? 'Active' : 'Disabled')}</span>{user.mustChangePassword && <span className="status-pill blue password-pending" title={t('Signs in with a temporary password and must choose their own.')}><i/>{t('Temporary password')}</span>}</td>
          <td><div className="admin-row-actions"><button className="outline-btn" disabled={busyUserId === user.id} onClick={() => setPrompt({ title: 'Edit account', description: user.email, submitLabel: t('Save account'), fields: [{ name: 'name', label: 'Full name', value: user.name, minLength: 2, maxLength: 160 }, { name: 'email', label: 'Email address', value: user.email, maxLength: 254 }], onSubmit: (values) => editUser(user, values['name'] ?? '', values['email'] ?? '') })}>{t('Edit account')}</button><button className="outline-btn" disabled={busyUserId === user.id} onClick={() => setPrompt({ title: 'Reset password', description: t(`A temporary password for ${user.name}. They will be signed out and asked to choose their own at the next sign-in.`), submitLabel: t('Set password'), fields: [{ name: 'password', label: t('Temporary password'), kind: 'password', minLength: PASSWORD_MIN_LENGTH, maxLength: PASSWORD_MAX_LENGTH, hint: `At least ${PASSWORD_MIN_LENGTH} characters.` }], onSubmit: (values) => resetPassword(user, values['password'] ?? '') })}>{t('Reset password')}</button><button className="outline-btn" disabled={busyUserId === user.id} onClick={() => void updateUser(user, { active: !user.active })}>{user.active ? 'Disable' : 'Enable'}</button></div></td></tr>)}
        {!users.length && <tr><td colSpan={6} className="empty-state">{t('No accounts are available yet.')}</td></tr>}
      </tbody></table></div>
    </section>

    <section className="panel admin-management-section">
      <div className="panel-heading"><div><h2>{t('Departments')}</h2><p>{t('Only active departments can be selected for new requests.')}</p></div></div>
      <form className="admin-create-department" onSubmit={createDepartment}><AdminInput label={t('Department name')} value={newDepartment} onChange={setNewDepartment} required/><button className="outline-btn"><Plus size={14}/> {t('Add department')}</button></form>
      <div className="department-list">{departments.map((department) => <div className="department-row" key={department.id}><strong>{department.name}</strong><span className={`status-pill ${department.active ? 'green' : 'orange'}`}><i/>{department.active ? 'Active' : 'Inactive'}</span><button className="outline-btn" onClick={() => setPrompt({ title: 'Rename department', submitLabel: t('Save name'), fields: [{ name: 'name', label: 'Department name', value: department.name, minLength: 2, maxLength: 120 }], onSubmit: (values) => updateDepartment(department, values['name'] ?? '') })}><Pencil size={13}/> {t('Rename')}</button><button className="outline-btn" onClick={() => void toggleDepartment(department)}>{department.active ? 'Deactivate' : 'Activate'}</button></div>)}{!departments.length && <div className="archive-empty">{t('No departments have been added yet.')}</div>}</div>
    </section>

    <section className="panel admin-management-section">
      <div className="panel-heading"><div><h2>{t('Job titles')}</h2><p>{t('Every job title belongs to one department. Coordinators can only choose the titles of the department they pick.')}</p></div><BriefcaseBusiness size={19} className="muted"/></div>
      <form className="admin-create-form" onSubmit={createJobTitle}>
        <AdminInput label={t('Job title')} value={newJobTitle.name} onChange={(value) => setNewJobTitle({ ...newJobTitle, name: value })} required/>
        <label className="field"><span>{t('Department')} <b>*</b></span><select required value={newJobTitle.departmentId} onChange={(event) => setNewJobTitle({ ...newJobTitle, departmentId: event.target.value })}><option value="" disabled>{t('Select department')}</option>{departments.filter((department) => department.active).map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
        <button className="primary-btn"><Plus size={15}/> {t('Add job title')}</button>
      </form>
      <div className="table-scroll"><table><thead><tr><th>{t('JOB TITLE')}</th><th>{t('DEPARTMENT')}</th><th>{t('IN USE')}</th><th></th></tr></thead><tbody>
        {jobTitles.map((title) => <tr key={title.id}>
          <td><strong>{title.name}</strong></td>
          <td><select aria-label={t(`Department for ${title.name}`)} value={title.departmentId} onChange={(event) => void updateJobTitle(title, { departmentId: Number(event.target.value) })}>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}{department.active ? '' : ' · inactive'}</option>)}</select></td>
          <td><span className={`status-pill ${title.active ? 'green' : 'orange'}`}><i/>{title.active ? 'Active' : 'Hidden'}</span></td>
          <td><div className="admin-row-actions"><button className="outline-btn" onClick={() => setPrompt({ title: t('Rename job title'), description: title.department?.name ?? '', submitLabel: t('Save name'), fields: [{ name: 'name', label: 'Job title', value: title.name, minLength: 2, maxLength: 120 }], onSubmit: (values) => renameJobTitle(title, values['name'] ?? '') })}><Pencil size={13}/> {t('Rename')}</button><button className="outline-btn" onClick={() => void updateJobTitle(title, { active: !title.active })}>{title.active ? 'Hide' : 'Show'}</button></div></td>
        </tr>)}
        {!jobTitles.length && <tr><td colSpan={4} className="empty-state">{t('No job titles have been added yet.')}</td></tr>}
      </tbody></table></div>
    </section>

    <section className="panel admin-management-section">
      <div className="panel-heading"><div><h2>{t('Portal activity and email delivery')}</h2><p>{t('Recent workflow transitions, Admin changes, and notification delivery attempts.')}</p></div><Activity size={18} className="muted"/></div>
      <div className="admin-activity-list">{activity.map((item) => <article className="admin-activity-row" key={item.id}><div className={`admin-activity-icon ${item.source}`}>{item.source === 'email' ? '✉' : item.source === 'admin' ? '⚙' : '↗'}</div><div className="admin-activity-copy"><strong>{activityLabel(item)}</strong><span>{item.request ? `${item.request.firstName} ${item.request.lastName} · ${item.request.employeeId}` : item.entity ? `${item.entity}${item.entityId ? ` #${item.entityId}` : ''}` : item.actorRole ? `By ${item.actorRole}${item.actorId ? ` · account ${item.actorId}` : ''}` : t('Portal workflow')}</span>{item.reason && <small>Reason: {item.reason}</small>}{item.status === 'FAILED' && item.lastError && <small className="activity-error">{item.lastError}</small>}</div><time>{new Date(item.createdAt).toLocaleString()}</time></article>)}{!activity.length && <div className="archive-empty">{t('No portal activity has been recorded yet.')}</div>}</div>
    </section>

    {prompt && <PromptDialog
      title={prompt.title}
      {...(prompt.description ? { description: prompt.description } : {})}
      {...(prompt.submitLabel ? { submitLabel: prompt.submitLabel } : {})}
      fields={prompt.fields}
      onSubmit={async (values) => { await prompt.onSubmit(values); setPrompt(null); }}
      onClose={() => setPrompt(null)}
    />}
  </>;
}

function activityLabel(item: ActivityItem) {
  if (item.source === 'email') return `${item.action.replaceAll('.', ' ')} · ${item.status ?? 'PENDING'}${item.attempts ? ` · ${item.attempts} attempts` : ''}`;
  return item.action.replaceAll('_', ' ').toLowerCase();
}

function AdminField({ label, type, value, onChange, placeholder }: { label: string; type: string; value: string; onChange: (value: string) => void; placeholder: string }) {
  return <label className="field admin-field"><span>{label}</span><input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder}/></label>;
}

/// A password field gets the show/hide eye; every other type is a plain input.
function AdminInput({ label, value, onChange, type = 'text', required, placeholder }: { label: string; value: string; onChange: (value: string) => void; type?: string; required?: boolean; placeholder?: string }) {
  const props = { value, required, placeholder, onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChange(event.target.value) };
  return <label className="field"><span>{label}</span>{type === 'password' ? <PasswordInput {...props} autoComplete="new-password"/> : <input type={type} {...props}/>}</label>;
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <label className="toggle-row"><span>{label}</span><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)}/></label>;
}

/// Levels are shown from the most senior down, whatever order the API returns.
function orderRules(rules: readonly LevelColorRule[]): LevelColorRule[] {
  const order = [...STAFF_LEVELS].reverse();
  const byLevel = new Map(rules.map((rule) => [rule.level, rule]));
  return order.map((level) => byLevel.get(level) ?? DEFAULT_LEVEL_COLOR_RULES.find((rule) => rule.level === level)!);
}
