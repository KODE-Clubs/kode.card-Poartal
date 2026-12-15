import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowRight, Check, Eye, LoaderCircle, MessageSquareWarning, Pencil, Printer, Search, SendHorizontal, Undo2, UploadCloud } from 'lucide-react';
import { STAFF_LEVEL_LABELS, isStaffLevel } from '@kode/card-template';
import { api, apiDownload, portalPath } from '../lib/api.js';
import { CardPreviewDialog } from '../components/CardPreviewDialog.js';
import { RequestEditDialog } from '../components/RequestEditDialog.js';
import { ReasonDialog } from '../components/PromptDialog.js';
import { formatDate, t, useLanguage } from '../lib/i18n.js';

type RequestItem = { id: number; employeeId: string; firstName: string; lastName: string; jobTitle: string; staffLevel: string; departmentId: number; frontTemplate: string | null; backColor: string | null; status: string; version: number; returnReason?: string | null; hasEditedPhoto?: boolean; createdAt: string; updatedAt: string; department: { name: string } };
type Props = { onAction: (message: string) => void };

export function LiveDashboard({ query, setQuery, role, onNavigate, onAction }: Props & { query: string; setQuery: (query: string) => void; role: string; onNavigate: (page: 'New request' | 'My requests') => void }) {
  const q = useRequests();
  const { lang } = useLanguage();
  const attention = q.items.filter((item) => item.status === 'PENDING_HR').length;
  const progress = q.items.filter((item) => ['PENDING_HR', 'PENDING_MARKETING', 'CARD_BUILDING'].includes(item.status)).length;
  const ready = q.items.filter((item) => item.status === 'READY_TO_PRINT').length;
  const countLabel = role === 'ADMIN' ? 'Total requests' : role === 'HR' ? 'HR review queue' : role === 'MARKETING' ? 'Photo queue' : role === 'IT' ? 'IT card queue' : 'My requests';
  const filtered = q.items.filter((item) => `${item.firstName} ${item.lastName} ${item.employeeId} ${item.department.name}`.toLowerCase().includes(query.toLowerCase())).slice(0, 6);
  return <><section className="metrics-grid"><LiveMetric label={t(countLabel)} value={String(q.items.length)} note={t('Requests available to your role')}/><LiveMetric label={t('In progress')} value={String(progress)} note={t('Moving through the workflow')}/><LiveMetric label={t('Ready to print')} value={String(ready)} note={t('Validated card files')}/><LiveMetric label={t('Needs HR review')} value={String(attention)} note={t('Waiting for approval')}/></section><section className="panel table-panel"><div className="table-heading"><div><h2>{t('Recent card requests')}</h2><p>{t('Live requests available to your role')}</p></div><div className="table-actions"><label className="search-box"><Search size={16}/><input aria-label={t('Search requests')} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Search requests...')}/></label><button className="subtle-btn" onClick={() => onNavigate('My requests')}>{t('View my requests')} <ArrowRight size={14}/></button></div></div>{q.error && <div className="form-error">{t(q.error)}</div>}<div className="table-scroll"><table><thead><tr><th>{t('EMPLOYEE')}</th><th>{t('DEPARTMENT')}</th><th>{t('STATUS')}</th><th>{t('UPDATED')}</th><th/></tr></thead><tbody>{filtered.map((item) => <tr key={item.id}><td><div className="employee-cell"><div className="employee-avatar">{item.firstName[0]}{item.lastName[0]}</div><div><strong>{item.firstName} {item.lastName}</strong><small>{item.employeeId}</small></div></div></td><td>{item.department.name}</td><td><StatusPill status={item.status}/></td><td className="date-cell">{formatDate(item.updatedAt, lang)}</td><td><button className="row-open" aria-label={t('View request')} onClick={() => onAction(`Request #${item.id} · ${statusView(item.status).label}`)}><ArrowRight size={16}/></button></td></tr>)}{!filtered.length && !q.error && <tr><td colSpan={5} className="empty-state">{t('No requests to show yet. Create the first card request.')}</td></tr>}</tbody></table></div><div className="form-end"><span>{t('Data loads from the portal API.')}</span>{role === 'COORDINATOR' || role === 'ADMIN' ? <button className="primary-btn" onClick={() => onNavigate('New request')}>{t('New card request')} <ArrowRight size={15}/></button> : <button className="primary-btn" onClick={() => onNavigate('My requests')}>{t('Open my queue')} <ArrowRight size={15}/></button>}</div></section></>;
}
function LiveMetric({ label, value, note }: { label: string; value: string; note: string }) { return <article className="metric-card live-metric"><div className="metric-label">{label}</div><strong>{value}</strong><small>{note}</small></article>; }


/// What the coordinator is shown for each status (addendum v2, section 2). The four steps the
/// person follows are HR Review, Marketing Review, Sent to Print and Printed; the other statuses
/// are shown as what they mean for the coordinator.
const WORKFLOW_STEPS = ['HR Review', 'Marketing Review', 'Sent to Print', 'Printed'] as const;

type StatusView = { label: string; tone: 'grey' | 'blue' | 'violet' | 'orange' | 'green' | 'red'; step: number };

export function statusView(status: string): StatusView {
  switch (status) {
    case 'DRAFT': return { label: t('Draft'), tone: 'grey', step: 0 };
    case 'PENDING_HR': return { label: t('HR Review'), tone: 'blue', step: 1 };
    case 'RETURNED': return { label: t('Returned to you'), tone: 'red', step: 1 };
    case 'PENDING_MARKETING': return { label: t('Marketing Review'), tone: 'violet', step: 2 };
    case 'CARD_BUILDING': return { label: t('Sent to Print'), tone: 'orange', step: 3 };
    case 'READY_TO_PRINT': return { label: t('Sent to Print'), tone: 'orange', step: 3 };
    case 'BUILD_FAILED': return { label: t('Needs attention'), tone: 'red', step: 3 };
    case 'PRINTED': return { label: t('Printed'), tone: 'green', step: 4 };
    default: return { label: t(status.replaceAll('_', ' ')), tone: 'grey', step: 0 };
  }
}

export function StatusPill({ status }: { status: string }) {
  const view = statusView(status);
  return <span className={`status-pill ${view.tone}`}><i/>{view.label}</span>;
}

/// The four steps of the card, with the one the request has reached marked as current.
function StatusTracker({ status }: { status: string }) {
  const view = statusView(status);
  return <ol className="status-tracker" aria-label={`${t('Card progress')}: ${view.label}`}>
    {WORKFLOW_STEPS.map((step, index) => {
      const position = index + 1;
      const state = view.step > position ? 'done' : view.step === position ? 'current' : 'todo';
      return <li key={step} className={`status-step ${state} ${state === 'current' ? view.tone : ''}`}><i/><span>{t(step)}</span></li>;
    })}
  </ol>;
}

function useRequests() {
  const [items, setItems] = useState<RequestItem[]>([]); const [error, setError] = useState(''); const [busyId, setBusyId] = useState<number | null>(null); const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => { try { const data = await api<{ items: RequestItem[] }>('/requests'); setItems(data.items); setError(''); } catch (cause) { setError(cause instanceof Error ? cause.message : t('Could not load requests.')); } finally { setLoading(false); } }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { items, error, loading, busyId, setBusyId, reload, setError };
}

export function LiveReviewQueue({ onAction }: Props) {
  const q = useRequests(); const items = q.items.filter((item) => item.status === 'PENDING_HR');
  const [preview, setPreview] = useState<RequestItem | null>(null);
  const [editing, setEditing] = useState<RequestItem | null>(null);
  const [returning, setReturning] = useState<RequestItem | null>(null);
  const [mayEdit, setMayEdit] = useState(false);
  // The Admin decides whether HR corrects a request or only returns it (addendum v2, section 5).
  useEffect(() => { api<{ hrMayEdit: boolean }>('/requests/options').then((data) => setMayEdit(data.hrMayEdit)).catch(() => setMayEdit(false)); }, []);
  async function act(item: RequestItem, action: 'approve' | 'return', reason?: string, returnTo?: string) {
    q.setBusyId(item.id); q.setError('');
    try {
      await api(`/requests/${item.id}/hr/${action}`, { method: 'POST', body: JSON.stringify({ version: item.version, ...(reason ? { reason } : {}), ...(returnTo ? { returnTo } : {}) }) });
      await q.reload();
      onAction(action === 'approve' ? t(`Request #${item.id} approved. Marketing was notified.`) : t(`Request #${item.id} returned to its coordinator.`));
    }
    finally { q.setBusyId(null); }
  }
  return <><Queue loading={q.loading} title={t('Waiting for HR review')} subtitle={t('Check the employee details and the front of the card, then approve, correct, or return with a reason.')} error={t(q.error)} items={items} empty={t('No requests are waiting for HR review.')} render={(item) => <>
    <Photo item={item}/>
    <div className="queue-person"><strong>{item.firstName} {item.lastName}</strong><span>{item.employeeId} · {item.jobTitle} · {item.department.name}</span></div>
    <span className="queue-time">{levelLabel(item.staffLevel)}</span>
    <button className="outline-btn" onClick={() => setPreview(item)}><Eye size={14}/> {t('Preview card')}</button>
    {mayEdit && <button className="outline-btn" disabled={q.busyId === item.id} onClick={() => setEditing(item)}><Pencil size={14}/> {t('Edit')}</button>}
    <button className="outline-btn" disabled={q.busyId === item.id} onClick={() => setReturning(item)}>{t('Return')}</button>
    <button className="primary-btn small-btn" disabled={q.busyId === item.id} onClick={() => void act(item, 'approve').catch((cause: unknown) => q.setError(cause instanceof Error ? cause.message : 'Could not update request.'))}>{q.busyId === item.id ? <LoaderCircle size={14}/> : <Check size={14}/>} {t('Approve')}</button>
    <ReturnNote item={item}/>
  </>}/>
  {preview && <CardPreviewDialog data={preview} photoUrl={portalPath(`/api/requests/${preview.id}/photo`)} onClose={() => setPreview(null)}/>}
  {editing && <RequestEditDialog request={editing} onSaved={async (message) => { await q.reload(); onAction(message); }} onClose={() => setEditing(null)}/>}
  {returning && <ReasonDialog
    title={t(`Return request #${returning.id}`)}
    description={`${returning.firstName} ${returning.lastName} · ${returning.employeeId}`}
    targets={[{ value: 'COORDINATOR', label: 'The coordinator', hint: t('They can correct the details and send it to you again.') }]}
    onSubmit={async (reason, target) => { const item = returning; setReturning(null); await act(item, 'return', reason, target); }}
    onClose={() => setReturning(null)}
  />}
  </>;
}

export function LivePhotoBench({ onAction }: Props) {
  const q = useRequests();
  const [preview, setPreview] = useState<RequestItem | null>(null);
  const [returning, setReturning] = useState<RequestItem | null>(null);

  /// Marketing saves the retouched photo first. Sending the card on is a separate, deliberate
  /// click (addendum v2, section 6), so a photo can be replaced as often as needed first.
  async function upload(item: RequestItem, file?: File) {
    if (!file) return; q.setBusyId(item.id); q.setError('');
    try {
      const body = new FormData();
      body.append('photo', file);
      const saved = await api<{ photo: { belowPrintSize?: boolean } }>(`/requests/${item.id}/photo`, { method: 'POST', body });
      await q.reload();
      // Every photo is accepted, so a small one is a warning rather than a refusal.
      onAction(saved.photo.belowPrintSize
        ? t(`Edited photo saved for request #${item.id}, but it is smaller than 556 × 591 pixels and may print soft.`)
        : t(`Edited photo saved for request #${item.id}. Press Send when it is ready.`));
    }
    catch (cause) { q.setError(cause instanceof Error ? cause.message : t('Could not upload the photo.')); }
    finally { q.setBusyId(null); }
  }

  async function send(item: RequestItem) {
    q.setBusyId(item.id); q.setError('');
    try {
      await api(`/requests/${item.id}/marketing/send`, { method: 'POST', body: JSON.stringify({ version: item.version }) });
      await q.reload();
      onAction(t(`Request #${item.id} sent on. IT can print the card.`));
    }
    catch (cause) { q.setError(cause instanceof Error ? cause.message : t('Could not send the card on.')); }
    finally { q.setBusyId(null); }
  }

  async function sendBack(item: RequestItem, reason: string, returnTo: string) {
    q.setBusyId(item.id); q.setError('');
    try {
      await api(`/requests/${item.id}/marketing/return`, { method: 'POST', body: JSON.stringify({ version: item.version, reason, returnTo }) });
      await q.reload();
      onAction(returnTo === 'HR' ? t(`Request #${item.id} sent back to HR.`) : t(`Request #${item.id} returned to its coordinator.`));
    }
    finally { q.setBusyId(null); }
  }

  const items = q.items.filter((item) => item.status === 'PENDING_MARKETING');
  return <><Queue loading={q.loading} title={t('Photo workbench')} subtitle={t('Download the original, retouch it if it needs it, upload it back, then send the card on. Retouching is optional: Send works either way, and the card crops the photo to 47:50 itself.')} error={t(q.error)} items={items} empty={t('No photos are waiting for Marketing.')} render={(item) => <>
    <Photo item={item}/>
    <div className="queue-person"><strong>{item.firstName} {item.lastName}</strong><span>{item.employeeId} · {item.jobTitle} · {item.department.name}</span></div>
    {item.hasEditedPhoto ? <span className="status-pill green"><i/>{t('Edited photo saved')}</span> : <span className="status-pill grey"><i/>{t('Original photo')}</span>}
    <button className="outline-btn" onClick={() => setPreview(item)}><Eye size={14}/> {t('Preview card')}</button>
    <a className="outline-btn" href={portalPath(`/api/requests/${item.id}/photo?kind=original&download=1`)}>{t('Download original')}</a>
    <label className="outline-btn upload-control"><UploadCloud size={14}/> {q.busyId === item.id ? t('Working…') : item.hasEditedPhoto ? t('Replace photo') : t('Upload edited photo')}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={q.busyId === item.id} onChange={(event) => void upload(item, event.target.files?.[0])}/></label>
    <button className="outline-btn" disabled={q.busyId === item.id} onClick={() => setReturning(item)}>{t('Return')}</button>
    <button className="primary-btn small-btn" disabled={q.busyId === item.id} title={item.hasEditedPhoto ? t('Send this card on') : t('Send the card on with the coordinator\'s photo as it is')} onClick={() => void send(item)}>{q.busyId === item.id ? <LoaderCircle size={14}/> : <SendHorizontal size={14}/>} {t('Send')}</button>
    <ReturnNote item={item}/>
  </>}/>{preview && <CardPreviewDialog data={preview} photoUrl={portalPath(`/api/requests/${preview.id}/photo`)} onClose={() => setPreview(null)}/>}
  {returning && <ReasonDialog
    title={t(`Return request #${returning.id}`)}
    description={`${returning.firstName} ${returning.lastName} · ${returning.employeeId}`}
    placeholder={t('Say what needs to change, so it can be fixed in one go.')}
    targets={[
      { value: 'COORDINATOR', label: t('The coordinator'), hint: t('For a problem with the photo, or with the person.') },
      { value: 'HR', label: t('HR'), hint: t('For a problem with the details HR approved.') },
    ]}
    onSubmit={async (reason, target) => { const item = returning; setReturning(null); await sendBack(item, reason, target); }}
    onClose={() => setReturning(null)}
  />}</>;
}

export function LivePrintQueue({ onAction }: Props) {
  const q = useRequests();
  const [preview, setPreview] = useState<RequestItem | null>(null);
  const [editing, setEditing] = useState<RequestItem | null>(null);
  const [returning, setReturning] = useState<RequestItem | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<number[]>([]);
  const [building, setBuilding] = useState(false);
  /// IT may correct a card waiting to print, unless the Admin has turned that off. Until the
  /// answer arrives the button stays hidden, so it never appears and then disappears again.
  const [mayEdit, setMayEdit] = useState(false);
  useEffect(() => { api<{ itMayEdit: boolean }>('/requests/options').then((data) => setMayEdit(data.itMayEdit)).catch(() => setMayEdit(false)); }, []);

  const items = q.items
    .filter((item) => item.status === 'READY_TO_PRINT')
    .filter((item) => matchesSearch(item, query));
  const chosen = selected.filter((id) => items.some((item) => item.id === id));
  const allChosen = chosen.length > 0 && chosen.length === items.length;

  const toggle = (id: number) => setSelected((old) => old.includes(id) ? old.filter((value) => value !== id) : [...old, id]);
  const toggleAll = () => setSelected(allChosen ? [] : items.map((item) => item.id));

  /// The PDF is built when it is asked for, so nothing is stored and the file always matches the
  /// data in the portal (addendum v2, section 7).
  async function download(ids: number[]) {
    if (!ids.length) return;
    setBuilding(true); q.setError('');
    try {
      if (ids.length === 1) await apiDownload(`/requests/${ids[0]}/print`, {}, `card-${ids[0]}.pdf`);
      else await apiDownload('/requests/print-file', { method: 'POST', body: JSON.stringify({ ids }) }, `staff-cards-${ids.length}.pdf`);
      onAction(ids.length === 1 ? t('Card PDF downloaded.') : `${ids.length} ${t('cards downloaded in one PDF.')}`);
    }
    catch (cause) { q.setError(cause instanceof Error ? cause.message : t('Could not build the card file.')); }
    finally { setBuilding(false); }
  }

  /// IT sends a card back instead of printing it. IT is the last pair of eyes on the
  /// card: if the photo is not good enough, or the details are wrong and the Admin has turned
  /// IT's own editing off, the card goes back rather than being printed and thrown away.
  async function sendBack(item: RequestItem, reason: string, returnTo: string) {
    q.setBusyId(item.id); q.setError('');
    try {
      await api(`/requests/${item.id}/it/return`, { method: 'POST', body: JSON.stringify({ version: item.version, reason, returnTo }) });
      await q.reload();
      onAction(returnTo === 'HR' ? t(`Request #${item.id} sent back to HR.`) : returnTo === 'MARKETING' ? t(`Request #${item.id} sent back to Marketing.`) : t(`Request #${item.id} returned to its coordinator.`));
    }
    catch (cause) { q.setError(cause instanceof Error ? cause.message : t('Could not send the card back.')); }
    finally { q.setBusyId(null); }
  }

  async function markPrinted(ids: number[]) {
    q.setError('');
    for (const id of ids) {
      const item = q.items.find((candidate) => candidate.id === id);
      if (!item) continue;
      q.setBusyId(id);
      try { await api(`/requests/${id}/print`, { method: 'POST', body: JSON.stringify({ version: item.version }) }); }
      catch (cause) { q.setError(cause instanceof Error ? cause.message : t('Could not mark the card printed.')); break; }
      finally { q.setBusyId(null); }
    }
    setSelected([]);
    await q.reload();
    onAction(ids.length === 1 ? t('Card marked printed.') : `${ids.length} cards marked printed.`);
  }

  return <><section className="panel queue-panel">
    <div className="panel-heading">
      <div><h2>{t('Ready to print')}</h2><p>{t('Search by name or staff ID, pick the cards you are printing, and download them as one PDF. A wrong name or staff ID can be corrected here before the card is printed.')}</p></div>
      <label className="search-box"><Search size={15}/><input aria-label={t('Search cards')} placeholder={t('Name or staff ID')} value={query} onChange={(event) => setQuery(event.target.value)}/></label>
    </div>
    {q.error && <div className="form-error" role="alert">{t(q.error)}</div>}
    <div className="print-toolbar">
      <label className="print-select-all"><input type="checkbox" checked={allChosen} onChange={toggleAll} aria-label={t('Select every card in this list')}/><span>{chosen.length ? `${chosen.length} ${t('selected')}` : `${t('Select all')} ${items.length}`}</span></label>
      <button className="outline-btn" disabled={!chosen.length || building} onClick={() => void download(chosen)}>{building ? <LoaderCircle size={14}/> : <Printer size={14}/>} {t('Download')} {chosen.length || ''} {t('as one PDF')}</button>
      <button className="primary-btn small-btn" disabled={!chosen.length || q.busyId !== null} onClick={() => void markPrinted(chosen)}><Check size={14}/> {t('Mark selected printed')}</button>
    </div>
    {items.map((item) => <div className="queue-row live-queue-row" key={item.id}>
      <input type="checkbox" className="print-check" checked={chosen.includes(item.id)} onChange={() => toggle(item.id)} aria-label={t(`Select the card for ${item.firstName} ${item.lastName}`)}/>
      <Photo item={item}/>
      <div className="queue-person"><strong>{item.firstName} {item.lastName}</strong><span>{item.employeeId} · {item.jobTitle} · {item.department.name}</span></div>
      <button className="outline-btn" onClick={() => setPreview(item)}><Eye size={14}/> {t('Preview card')}</button>
      {mayEdit && <button className="outline-btn" disabled={q.busyId === item.id} onClick={() => setEditing(item)}><Pencil size={14}/> {t('Edit')}</button>}
      <button className="outline-btn" disabled={building} onClick={() => void download([item.id])}><Printer size={14}/> {t('Download PDF')}</button>
      <button className="outline-btn" disabled={q.busyId === item.id} onClick={() => setReturning(item)}><Undo2 size={14}/> {t('Send back')}</button>
      <button className="primary-btn small-btn" disabled={q.busyId === item.id} onClick={() => void markPrinted([item.id])}><Check size={14}/> {t('Mark printed')}</button>
    </div>)}
    {!q.loading && !items.length && !q.error && <div className="archive-empty">{query ? t('No cards match your search.') : t('No cards are ready to print.')}</div>}
  </section>
  {preview && <CardPreviewDialog data={preview} photoUrl={portalPath(`/api/requests/${preview.id}/photo`)} onClose={() => setPreview(null)}/>}
  {editing && <RequestEditDialog request={editing} as="it" onSaved={async (message) => { await q.reload(); onAction(message); }} onClose={() => setEditing(null)}/>}
  {returning && <ReasonDialog
    title={`${t('Send back request')} #${returning.id}`}
    description={`${returning.firstName} ${returning.lastName} · ${returning.employeeId}`}
    placeholder={t('Say what is wrong with the card, so it can be fixed in one go.')}
    targets={[
      { value: 'COORDINATOR', label: t('The coordinator'), hint: t('For a problem with the photo: they can upload a better one.') },
      { value: 'MARKETING', label: t('Marketing'), hint: t('For a photo that needs another edit.') },
      { value: 'HR', label: t('HR'), hint: t('For a problem with the details HR approved.') },
    ]}
    onSubmit={async (reason, target) => { const item = returning; setReturning(null); await sendBack(item, reason, target); }}
    onClose={() => setReturning(null)}
  />}
  </>;
}

/// Name, staff ID, job title or department, so IT can find a card the way they remember it.
function matchesSearch(item: RequestItem, query: string): boolean {
  const text = `${item.firstName} ${item.lastName} ${item.employeeId} ${item.jobTitle} ${item.department.name}`.toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

export function LiveArchive({ onAction }: Props) {
  const q = useRequests(); const [query, setQuery] = useState(''); const items = q.items.filter((item) => item.status === 'PRINTED' && `${item.firstName} ${item.lastName} ${item.employeeId} ${item.department.name}`.toLowerCase().includes(query.toLowerCase()));
  return <section className="panel queue-panel"><div className="panel-heading"><div><h2>{t('Printed card archive')}</h2><p>{t('Search a printed card. IT can rebuild the PDF for an authorized reprint.')}</p></div><label className="search-box"><Search size={15}/><input aria-label={t('Search archive')} placeholder={t('Name, staff ID or department')} value={query} onChange={(e) => setQuery(e.target.value)}/></label></div>{q.error && <div className="form-error">{t(q.error)}</div>}{items.map((item) => <div className="queue-row" key={item.id}><Photo item={item}/><div className="queue-person"><strong>{item.firstName} {item.lastName}</strong><span>{item.employeeId} · {item.department.name}</span></div><span className="status-pill green"><i/>{t('Printed')}</span><button className="outline-btn" onClick={() => void apiDownload(`/requests/${item.id}/print`, {}, `card-${item.id}.pdf`).then(() => onAction(`Rebuilt the card PDF for ${item.firstName} ${item.lastName}.`)).catch((cause: unknown) => q.setError(cause instanceof Error ? cause.message : t('Could not build the card file.')))}><Printer size={14}/> {t('Reprint')}</button></div>)}{!q.error && !items.length && <div className="archive-empty">{query ? t('No printed cards match your search.') : t('No printed cards are in the archive yet.')}</div>}</section>;
}

export function LiveMyRequests({ onAction }: Props) {
  const q = useRequests();
  const { lang } = useLanguage();
  const [editing, setEditing] = useState<RequestItem | null>(null);
  const [preview, setPreview] = useState<RequestItem | null>(null);

  /// A draft, or a request that came back, is the coordinator's to fix and send on again. Anything
  /// else is with someone else and is read-only (owner's instruction, 24 November 2026: a returned
  /// request must not be stuck).
  const mine = (item: RequestItem) => item.status === 'DRAFT' || item.status === 'RETURNED';

  async function resubmit(item: RequestItem) {
    q.setBusyId(item.id); q.setError('');
    try {
      await api(`/requests/${item.id}/submit`, { method: 'POST', body: JSON.stringify({ version: item.version }) });
      await q.reload();
      onAction(`Request #${item.id} sent to HR.`);
    }
    catch (cause) { q.setError(cause instanceof Error ? cause.message : t('Could not send this request on.')); }
    finally { q.setBusyId(null); }
  }

  async function replacePhoto(item: RequestItem, file?: File) {
    if (!file) return; q.setBusyId(item.id); q.setError('');
    try {
      const body = new FormData();
      body.append('photo', file);
      const saved = await api<{ photo: { belowPrintSize?: boolean } }>(`/requests/${item.id}/photo`, { method: 'POST', body });
      await q.reload();
      onAction(saved.photo.belowPrintSize
        ? t(`New photo saved for request #${item.id}, but it is smaller than 556 × 591 pixels and may print soft.`)
        : t(`New photo saved for request #${item.id}.`));
    }
    catch (cause) { q.setError(cause instanceof Error ? cause.message : t('Could not upload the photo.')); }
    finally { q.setBusyId(null); }
  }

  return <><Queue loading={q.loading} title={t('Requests you submitted')} subtitle={t('Follow your staff card requests through each step. A request that comes back can be corrected here and sent on again.')} error={t(q.error)} items={q.items} empty={t('You have not submitted any requests yet.')} render={(item) => <>
    <Photo item={item}/>
    <div className="queue-person"><strong>{item.firstName} {item.lastName}</strong><span>{item.employeeId} · {item.jobTitle} · {item.department.name}</span></div>
    <StatusTracker status={item.status}/>
    <StatusPill status={item.status}/>
    <span className="queue-time">{formatDate(item.updatedAt, lang)}</span>
    <button className="outline-btn" onClick={() => setPreview(item)}><Eye size={14}/> {t('Preview card')}</button>
    {mine(item) && <>
      <button className="outline-btn" disabled={q.busyId === item.id} onClick={() => setEditing(item)}><Pencil size={14}/> {t('Edit')}</button>
      <label className="outline-btn upload-control"><UploadCloud size={14}/> {q.busyId === item.id ? t('Working…') : t('Replace photo')}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={q.busyId === item.id} onChange={(event) => void replacePhoto(item, event.target.files?.[0])}/></label>
      <button className="primary-btn small-btn" disabled={q.busyId === item.id} onClick={() => void resubmit(item)}>{q.busyId === item.id ? <LoaderCircle size={14}/> : <SendHorizontal size={14}/>} {item.status === 'RETURNED' ? 'Send again' : t('Send to HR')}</button>
    </>}
    {!mine(item) && <button className="row-open" aria-label={t('Open request')} onClick={() => onAction(`Request #${item.id} · ${statusView(item.status).label}`)}><ArrowRight size={16}/></button>}
    <ReturnNote item={item}/>
  </>}/>
  {preview && <CardPreviewDialog data={preview} photoUrl={portalPath(`/api/requests/${preview.id}/photo`)} onClose={() => setPreview(null)}/>}
  {editing && <RequestEditDialog request={editing} as="coordinator" onSaved={async (message) => { await q.reload(); onAction(message); }} onClose={() => setEditing(null)}/>}
  </>;
}

function Queue({ title, subtitle, error, items, empty, render, loading = false }: { loading?: boolean; title: string; subtitle: string; error: string; items: RequestItem[]; empty: string; render: (item: RequestItem) => ReactNode }) { return <section className="panel queue-panel"><div className="panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div><span className="count-pill">{items.length} {items.length === 1 ? t('request') : t('requests')}</span></div>{error && <div className="form-error" role="alert">{t(error)}</div>}{items.map((item) => <div className="queue-row live-queue-row" key={item.id}>{render(item)}</div>)}{loading && !items.length && !error && <div className="skeleton-list" role="status" aria-label={t('Loading…')}><div className="skeleton-row" /><div className="skeleton-row" /><div className="skeleton-row" /></div>}{!loading && !items.length && !error && <div className="archive-empty">{empty}</div>}</section>; }

function Photo({ item }: { item: RequestItem }) { return <img className="queue-photo" src={portalPath(`/api/requests/${item.id}/photo`)} alt=""/>; }

/// Why a request came back. Without this whoever receives it saw only a status and had to guess
/// what to change, even though the reason was typed, stored and sent in the email.
///
/// A Return now names the stage it goes back to, so this note belongs on HR's and Marketing's
/// rows as well as the coordinator's. The note is cleared when a request moves forward, so a
/// request that carries one is a request that came back.
function ReturnNote({ item }: { item: RequestItem }) {
  if (!item.returnReason) return null;
  return <p className="return-note"><MessageSquareWarning size={15}/><span><strong>{t('Needs changes')}</strong>{item.returnReason}</span></p>;
}

/// The database keeps levels as BLUE_COLLAR; people read "Blue Collar".
function levelLabel(level: string): string {
  return isStaffLevel(level) ? STAFF_LEVEL_LABELS[level] : level.replaceAll('_', ' ').toLowerCase();
}
