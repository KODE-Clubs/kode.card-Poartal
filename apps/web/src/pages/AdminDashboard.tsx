import { useCallback, useEffect, useState } from 'react';
import { Gauge, Mail, RefreshCw, TriangleAlert } from 'lucide-react';
import { api } from '../lib/api.js';
import './admin-dashboard.css';
import { t } from '../lib/i18n.js';

type Queue = { status: string; label: string; count: number; oldestHours: number | null; recipient: string | null };
type Failure = { id: number; requestId: number; event: string; attempts: number; lastError: string | null; createdAt: string; request: { employeeId: string; firstName: string; lastName: string } | null };
type Dashboard = {
  generatedAt: string;
  queues: Queue[];
  totals: { requests: number; printed: number; printedLast30Days: number };
  email: {
    notificationsEnabled: boolean; remindersEnabled: boolean; mailFrom: string;
    pending: number; failed: number; sent: number; sentLast24Hours: number;
    oldestPendingHours: number | null; missingRecipients: string[]; failures: Failure[];
  };
};

const STAGE_LABELS: Record<string, string> = { hr: 'HR', marketing: 'Marketing', it: t('IT'), admin: 'Administrator' };

function waitingText(hours: number | null): string {
  if (hours === null) return 'nothing waiting';
  if (hours < 1) return 'oldest under an hour';
  if (hours < 48) return `oldest ${Math.round(hours)} h`;
  return `oldest ${Math.round(hours / 24)} days`;
}

/// The Admin's first screen (addendum v2, section 9): where work is piling up, and whether the
/// portal's email is actually going out. The numbers come from one endpoint so they always agree.
export function AdminDashboard({ onAction }: { onAction: (message: string) => void }) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api<Dashboard>('/admin/dashboard'));
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not load the dashboard.'));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function retry(id: number) {
    setBusy(true);
    try {
      await api(`/admin/notifications/${id}/retry`, { method: 'POST' });
      onAction(`Email #${id} is back in the queue. The worker sends it within a minute.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not queue that email again.'));
    } finally { setBusy(false); }
  }

  async function retryAll() {
    setBusy(true);
    try {
      const result = await api<{ retried: number }>('/admin/notifications/retry-failed', { method: 'POST' });
      onAction(result.retried ? `${result.retried} failed email(s) are back in the queue.` : t('There were no failed emails to send again.'));
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not queue the failed emails again.'));
    } finally { setBusy(false); }
  }

  if (error && !data) return <div className="form-error admin-global-error" role="alert">{t(error)}</div>;
  if (!data) return <section className="panel admin-management-section"><p className="muted">{t('Loading the dashboard…')}</p></section>;

  const mail = data.email;
  const mailTone = mail.failed ? 'orange' : 'green';

  return <>
    {error && <div className="form-error admin-global-error" role="alert">{t(error)}</div>}
    <section className="panel admin-management-section">
      <div className="panel-heading">
        <div><h2>{t('Where the work is')}</h2><p>Counted when this page loaded, {new Date(data.generatedAt).toLocaleTimeString()}. {data.totals.requests} requests in total, {data.totals.printedLast30Days} printed in the last 30 days.</p></div>
        <button type="button" className="outline-btn" onClick={() => void load()}><RefreshCw size={14}/> {t('Refresh')}</button>
      </div>
      <div className="dashboard-queue-grid">
        {data.queues.map((queue) => <article className="metric-card live-metric dashboard-queue" key={queue.status}>
          <div className="metric-label">{queue.label}</div>
          <strong>{queue.count}</strong>
          <small>{waitingText(queue.oldestHours)}</small>
          {queue.recipient !== null && <small className={queue.recipient ? 'muted' : 'dashboard-missing'}>{queue.recipient || 'no email address set'}</small>}
        </article>)}
      </div>
    </section>

    <section className="panel admin-management-section">
      <div className="panel-heading">
        <div><h2>{t('Email delivery')}</h2><p>{t('Every portal email is queued first, then sent by the worker, so a mail outage delays email but never loses it.')}</p></div>
        <Mail size={19} className="muted"/>
      </div>
      <div className="dashboard-mail-row">
        <span className={`status-pill ${mailTone}`}><i/>{mail.failed ? `${mail.failed} failed` : 'nothing failed'}</span>
        <span className="status-pill blue"><i/>{mail.pending} waiting{mail.oldestPendingHours !== null ? ` · oldest ${mail.oldestPendingHours < 1 ? 'under an hour' : `${Math.round(mail.oldestPendingHours)} h`}` : ''}</span>
        <span className="status-pill green"><i/>{mail.sentLast24Hours} sent in 24 h</span>
        <span className="status-pill blue"><i/>{mail.sent} sent in total</span>
        {!mail.notificationsEnabled && <span className="status-pill orange"><i/>{t('notifications are switched off')}</span>}
        {!mail.remindersEnabled && <span className="status-pill orange"><i/>{t('daily reminders are switched off')}</span>}
        {mail.failed > 0 && <button type="button" className="outline-btn" disabled={busy} onClick={() => void retryAll()}><RefreshCw size={14}/> {t('Send all failed again')}</button>}
      </div>
      {!mail.mailFrom && <p className="dashboard-warning"><TriangleAlert size={15}/> {t('No sender address is set, so the workflow falls back to the address configured in n8n.')}</p>}
      {mail.missingRecipients.length > 0 && <p className="dashboard-warning"><TriangleAlert size={15}/> No address yet for {mail.missingRecipients.map((stage) => STAGE_LABELS[stage] ?? stage).join(', ')}. Those stages get no email until you fill them in below.</p>}
      {mail.failures.length > 0 && <div className="table-scroll"><table><thead><tr><th>{t('EMAIL')}</th><th>{t('EMPLOYEE')}</th><th>{t('TRIES')}</th><th>{t('LAST ERROR')}</th><th></th></tr></thead><tbody>
        {mail.failures.map((failure) => <tr key={failure.id}>
          <td><div className="user-info"><strong>{failure.event.replaceAll('.', ' ').replaceAll('_', ' ')}</strong><small>#{failure.id} · {new Date(failure.createdAt).toLocaleString()}</small></div></td>
          <td>{failure.request ? `${failure.request.firstName} ${failure.request.lastName} · ${failure.request.employeeId}` : t(`Request #${failure.requestId}`)}</td>
          <td>{failure.attempts}</td>
          <td className="dashboard-error-cell">{failure.lastError ?? t('No error recorded.')}</td>
          <td><button type="button" className="outline-btn" disabled={busy} onClick={() => void retry(failure.id)}><RefreshCw size={13}/> {t('Send again')}</button></td>
        </tr>)}
      </tbody></table></div>}
      {!mail.failures.length && <p className="dashboard-ok"><Gauge size={15}/> {t('No email has given up. Anything waiting is retried on its own for up to eight attempts.')}</p>}
    </section>
  </>;
}
