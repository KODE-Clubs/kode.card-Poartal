import { useEffect, useState } from 'react';
import { Activity, Archive, Check, CreditCard, FilePlus2, LayoutDashboard, LifeBuoy, LogOut, Menu, Moon, Plus, Printer, Settings2, ShieldCheck, Sun, X } from 'lucide-react';
import { api, logout, PASSWORD_CHANGE_EVENT, type PortalUser } from '../lib/api.js';
import { ChangePasswordForm, ForcedPasswordChange } from '../components/ChangePasswordForm.js';
import { LoginPage } from './LoginPage.js';
import { NewRequestForm } from './NewRequestForm.js';
import { AdminSettings } from './AdminSettings.js';
import { LiveArchive, LiveDashboard, LiveMyRequests, LivePhotoBench, LivePrintQueue, LiveReviewQueue } from './RequestQueues.js';
import { SupportDialog } from '../components/SupportDialog.js';
import logoUrl from '../assets/kode-logo.png';
import { useLanguage } from '../lib/i18n.js';
import { LanguageSwitch } from '../components/LanguageSwitch.js';

type Page = 'Dashboard' | 'New request' | 'My requests' | 'HR review' | 'Photo workbench' | 'Print queue' | 'Archive' | 'Admin console' | 'Settings';
const links: { label: Page; icon: typeof LayoutDashboard; group: 'workspace' | 'system' }[] = [
  { label: 'Dashboard', icon: LayoutDashboard, group: 'workspace' },
  { label: 'New request', icon: FilePlus2, group: 'workspace' },
  { label: 'My requests', icon: CreditCard, group: 'workspace' },
  { label: 'HR review', icon: ShieldCheck, group: 'workspace' },
  { label: 'Photo workbench', icon: Activity, group: 'workspace' },
  { label: 'Print queue', icon: Printer, group: 'workspace' },
  { label: 'Archive', icon: Archive, group: 'workspace' },
  { label: 'Admin console', icon: Settings2, group: 'system' },
  { label: 'Settings', icon: Settings2, group: 'system' },
];
export function App() {
  const [page, setPage] = useState<Page>('Dashboard');
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState(() => new URLSearchParams(window.location.search).get('request') ?? '');
  const [notice, setNotice] = useState('');
  const [user, setUser] = useState<PortalUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const { t } = useLanguage();
  useEffect(() => { api<{ user: PortalUser }>('/auth/me').then((data) => setUser(data.user)).catch(() => setUser(null)).finally(() => setAuthReady(true)); }, []);
  // An Admin can reset the password of someone who is signed in. Their next call is refused with
  // PASSWORD_CHANGE_REQUIRED, and this puts them on the change-password screen.
  useEffect(() => {
    const refresh = () => { api<{ user: PortalUser }>('/auth/me').then((data) => setUser(data.user)).catch(() => setUser(null)); };
    window.addEventListener(PASSWORD_CHANGE_EVENT, refresh);
    return () => window.removeEventListener(PASSWORD_CHANGE_EVENT, refresh);
  }, []);

  function go(next: Page) { setPage(next); setMenuOpen(false); window.setTimeout(() => document.getElementById('main')?.focus({ preventScroll: true }), 0); }
  async function signOut() { await logout().catch(() => undefined); setUser(null); }
  function action(message: string) { setNotice(t(message)); window.setTimeout(() => setNotice(''), 3200); }

  if (!authReady) return <main className="login-screen"><div className="login-card">{t('Loading secure portal…')}</div></main>;
  if (!user) return <LoginPage onLogin={setUser} />;
  // A new account, or one whose password an Admin reset, may do nothing else until the person
  // has chosen their own password. The API refuses every other call in this state as well.
  if (user.mustChangePassword) return <ForcedPasswordChange name={user.name} onSignOut={signOut} onChanged={() => { setUser({ ...user, mustChangePassword: false }); action('Your password has been changed.'); }} />;
  const rolePages: Record<string, Page[]> = {
    COORDINATOR: ['Dashboard', 'New request', 'My requests', 'Settings'],
    HR: ['Dashboard', 'HR review', 'Settings'],
    MARKETING: ['Dashboard', 'Photo workbench', 'Settings'],
    IT: ['Dashboard', 'Print queue', 'Archive', 'Settings'],
    // The Admin stands in for every role, so every page is theirs, including filing a request
    // (owner's instruction, 24 November 2026).
    ADMIN: links.map((link) => link.label),
  };
  const visibleLinks = links.filter((link) => (rolePages[user.role] ?? ['Dashboard']).includes(link.label));

  return <div className="app-shell">
    <a className="skip-link" href="#main" onClick={(event) => { event.preventDefault(); document.getElementById('main')?.focus(); }}>{t('Skip to main content')}</a>
    {menuOpen && <button className="mobile-scrim" aria-label={t('Close navigation')} onClick={() => setMenuOpen(false)} />}
    <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
      <div className="brand"><img className="brand-mark brand-logo" src={logoUrl} alt="" width={32} height={32} /><span>{t('Card Portal')}</span><button className="icon-btn close-menu" onClick={() => setMenuOpen(false)} aria-label={t('Close menu')}><X size={19} /></button></div>
      <div className="workspace-switch"><img className="workspace-icon workspace-logo" src={logoUrl} alt="" width={30} height={30} /><span className="workspace-copy"><strong>{t('Kode Club')}</strong><small>{t('Staff ID cards')}</small></span></div>
      <div className="nav-label">{t('WORKSPACE')}</div>
      <nav className="side-nav">{visibleLinks.filter((link) => link.group === 'workspace').map((link) => <button key={link.label} className={`nav-item ${page === link.label ? 'active' : ''}`} onClick={() => go(link.label)}><link.icon size={18} strokeWidth={1.8} /><span>{t(link.label)}</span></button>)}</nav>
      <div className="nav-label system-label">{t('SYSTEM')}</div>
      <nav className="side-nav">{visibleLinks.filter((link) => link.group === 'system').map((link) => <button key={link.label} className={`nav-item ${page === link.label ? 'active' : ''}`} onClick={() => go(link.label)}><link.icon size={18} strokeWidth={1.8} /><span>{t(link.label)}</span></button>)}</nav>
      <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><LifeBuoy size={17} /></div><strong>{t('Something not working?')}</strong><p>{t('Send the details straight to the team that looks after this portal.')}</p><button onClick={() => setSupportOpen(true)}><LifeBuoy size={13} /> {t('Contact support')}</button></div><button className="profile" onClick={signOut}><div className="profile-avatar">{user.name.split(' ').map((part) => part[0]).join('').slice(0, 2)}</div><span className="profile-copy"><strong>{user.name}</strong><small>{user.role}</small></span><span className="logout-label">{t('Sign out')}</span></button></div>
    </aside>
    <div className="main-column">
      <header className="topbar"><button className="icon-btn open-menu" onClick={() => setMenuOpen(true)} aria-label={t('Open menu')}><Menu size={21} /></button><div className="breadcrumbs"><span>{t('Portal')}</span><span className="crumb-slash">/</span><strong>{t(page)}</strong></div><div className="topbar-right"><span className="today-label">{t('Kode Club staff ID cards')}</span><LanguageSwitch /><ThemeSwitch /><div className="top-avatar">{user.name.split(' ').map((part) => part[0]).join('').slice(0, 2)}</div><div className="top-user"><strong>{user.name}</strong><small>{user.role}</small></div><button className="signout-btn" onClick={signOut}><LogOut size={16} strokeWidth={2} /><span>{t('Sign out')}</span></button></div></header>
      <main id="main" tabIndex={-1} className="page-content">
        <div className="welcome-row"><div><div className="eyebrow"><span className="eyebrow-dot" /> {t('KODE CLUB CARD PORTAL')}</div><h1>{page === 'Dashboard' ? t('Good morning') : t(page)}</h1><p className="welcome-subtitle">{t(page === 'Dashboard' ? 'Here’s what’s happening with your team’s ID cards today.' : pageDescription(page))}</p></div>{rolePages[user.role]?.includes('New request') && <button className="primary-btn" onClick={() => go('New request')}><Plus size={17} strokeWidth={2.3} /> {t('New card request')}</button>}</div>
        {page === 'Dashboard' ? <Dashboard query={query} setQuery={setQuery} role={user.role} onNavigate={go} onAction={action} /> : <PageContent page={page} user={user} onAction={action} />}
        <footer className="footer"><span>© 2026 {t('Kode Club')}</span><span className="footer-status"><i /> {t('Portal connected')}</span><span>{t('Need help?')} <button onClick={() => setSupportOpen(true)}>{t('Contact support')}</button></span></footer>
      </main>
    </div>
    {supportOpen && <SupportDialog user={user} page={page} onClose={() => setSupportOpen(false)} onAction={action} />}
    {notice && <div className="toast" role="status" aria-live="polite"><Check size={17} />{notice}<button onClick={() => setNotice('')} aria-label={t('Dismiss')}><X size={15} /></button></div>}
  </div>;
}

function Dashboard({ query, setQuery, role, onNavigate, onAction }: { query: string; setQuery: (s: string) => void; role: string; onNavigate: (page: Page) => void; onAction: (message: string) => void }) {
  return <LiveDashboard query={query} setQuery={setQuery} role={role} onNavigate={onNavigate} onAction={onAction} />;
}
/// The one line under each page's title. Written in English and translated at the moment it is
/// shown, so the table stays readable next to the page names it belongs to.
function pageDescription(page: Page) { const copy: Record<Page, string> = { Dashboard: '', 'New request': 'Enter the employee details and photo, then send the request to HR.', 'My requests': 'Follow every request you submitted, from review to printed card.', 'HR review': 'Review requests and return them with a clear reason when changes are needed.', 'Photo workbench': 'Prepare approved staff photos for the final ID card.', 'Print queue': 'Find the cards you are printing, download them as one PDF, then mark them printed.', Archive: 'Search printed cards and rebuild a PDF for an authorized reprint.', 'Admin console': 'Manage people, workflow settings, and portal activity.', Settings: 'Your account and portal preferences.' }; return copy[page]; }

function PageContent({ page, onAction, user }: { page: Page; onAction: (message: string) => void; user: PortalUser }) {
  if (page === 'New request') return <RequestForm onAction={onAction} />;
  if (page === 'Admin console') return <AdminConsole onAction={onAction} />;
  if (page === 'HR review') return <ReviewQueue onAction={onAction} />;
  if (page === 'Print queue') return <PrintQueue onAction={onAction} />;
  if (page === 'Photo workbench') return <PhotoBench onAction={onAction} />;
  if (page === 'Archive') return <ArchivePage onAction={onAction} />;
  if (page === 'Settings') return <SettingsPage user={user} onAction={onAction} />;
  return <RequestList onAction={onAction} />;
}

function RequestForm({ onAction }: { onAction: (message: string) => void }) {
  return <NewRequestForm onAction={onAction} />;
}
function AdminConsole({ onAction }: { onAction: (message: string) => void }) { return <AdminSettings onAction={onAction} />; }

function ReviewQueue({ onAction }: { onAction: (message: string) => void }) { return <LiveReviewQueue onAction={onAction} />; }
function PrintQueue({ onAction }: { onAction: (message: string) => void }) { return <LivePrintQueue onAction={onAction} />; }
function PhotoBench({ onAction }: { onAction: (message: string) => void }) { return <LivePhotoBench onAction={onAction} />; }
function ArchivePage({ onAction }: { onAction: (message: string) => void }) { return <LiveArchive onAction={onAction} />; }
function SettingsPage({ user, onAction }: { user: PortalUser; onAction: (message: string) => void }) {
  const { t, lang } = useLanguage();
  return <><section className="panel settings-panel">
    <div className="panel-heading"><div><h2>{t('Account settings')}</h2><p>{t('Your signed-in portal account.')}</p></div></div>
    <div className="settings-account"><div className="profile-avatar large-avatar">{user.name.split(' ').map((part) => part[0]).join('').slice(0, 2)}</div><div><strong>{user.name}</strong><span>{user.role.replaceAll('_', ' ')} · {t('Kode Club')}</span></div></div>
    <div className="settings-row"><div><strong>{t('Email address')}</strong><span>{user.email}</span></div><span className="coming-soon">{t('Managed by Admin')}</span></div>
    <div className="settings-row"><div><strong>{t('Department access')}</strong><span>{user.departmentId ? `${t('Department')} #${user.departmentId}` : t('No department assigned')}</span></div><span className="coming-soon">{t('Managed by Admin')}</span></div>
    {/* The language is a real setting now, so it is changed here as well as from the top bar. */}
    <div className="settings-row"><div><strong>{t('Portal language')}</strong><span>{lang === 'ar' ? 'العربية' : 'English'}</span></div><LanguageSwitch /></div>
  </section>
  <section className="panel settings-panel settings-password">
    <div className="panel-heading"><div><h2>{t('Change password')}</h2><p>{t('Changing it signs you out on every other device.')}</p></div></div>
    <ChangePasswordForm onChanged={() => onAction('Your password has been changed.')} />
  </section></>;
}
function RequestList({ onAction }: { onAction: (message: string) => void }) { return <LiveMyRequests onAction={onAction} />; }

type ThemeChoice = 'light' | 'dark';
const THEME_KEY = 'kode-theme';

/// Light or dark (the "match my device" button was removed on 8 December 2026). Before the person
/// picks one, the portal starts in whichever their device prefers. The choice is this browser's own
/// and is written to the data-theme attribute that styles.css reads.
function useThemeChoice(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const [choice, setChoice] = useState<ThemeChoice>(() => {
    let stored: string | null = null;
    try { stored = localStorage.getItem(THEME_KEY); } catch { /* a private window may refuse */ }
    if (stored === 'light' || stored === 'dark') return stored;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', choice);
    try { localStorage.setItem(THEME_KEY, choice); } catch { /* a private window may refuse */ }
  }, [choice]);
  return [choice, setChoice];
}

function ThemeSwitch() {
  const [choice, setChoice] = useThemeChoice();
  const { t } = useLanguage();
  const options: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
    { value: 'light', label: t('Light appearance'), icon: Sun },
    { value: 'dark', label: t('Dark appearance'), icon: Moon },
  ];
  return <div className="theme-switch" role="group" aria-label={t('Appearance')}>
    {options.map((option) => <button
      key={option.value}
      type="button"
      title={option.label}
      aria-label={option.label}
      aria-pressed={choice === option.value}
      onClick={() => setChoice(option.value)}
    ><option.icon size={16} /></button>)}
  </div>;
}
