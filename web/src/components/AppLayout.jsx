import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { Icon } from './Icons.jsx';
import { Progress } from './ui.jsx';
import { useApi } from '../lib/hooks.js';

const NAV = [
  ['/app', 'Dashboard', Icon.Dashboard, true],
  ['/app/create', 'Create Clips', Icon.Sparkles],
  ['/app/projects', 'Projects', Icon.Folder],
  ['/app/library', 'Video Library', Icon.Film],
  ['/app/publishing', 'Social Publishing', Icon.Send],
  ['/app/analytics', 'Analytics', Icon.Chart],
  ['/app/billing', 'Billing', Icon.Card],
  ['/app/settings', 'Settings', Icon.Settings],
];

export function Brand({ name = 'ClipNova' }) {
  return (
    <Link to="/" className="brand">
      <span className="brand-mark"><Icon.Play style={{ width: 14, height: 14 }} fill="#fff" /></span>
      {name}
    </Link>
  );
}

function PlanWidget() {
  const { data } = useApi('/billing');
  if (!data) return null;
  const { subscription: s, usage: u } = data;
  const pct = (u.minutes_used / Math.max(1, s.plan.monthly_minutes)) * 100;
  return (
    <div className="plan-card">
      <div className="faint small">Plan</div>
      <div style={{ fontWeight: 700, fontSize: 16 }}>{s.plan.name}</div>
      <div className="faint small" style={{ margin: '8px 0 6px' }}>{u.minutes_used.toFixed(0)} / {s.plan.monthly_minutes} min used</div>
      <Progress value={pct} />
      {s.plan.code !== 'business' && <Link to="/app/billing" className="btn btn-primary btn-sm btn-block" style={{ marginTop: 12 }}>Upgrade</Link>}
    </div>
  );
}

export default function AppLayout() {
  const { user, logout, config } = useAuth();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);

  const mock = config && (config.ingest === 'mock' || config.transcription === 'mock' || config.analysis === 'mock');

  return (
    <div className="app-shell">
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Main navigation">
        <Brand name={config?.appName} />
        {NAV.map(([to, label, Ic, end]) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Ic />{label}
          </NavLink>
        ))}
        {user?.role === 'admin' && (
          <>
            <div className="sidebar-section">Admin</div>
            <NavLink to="/app/admin" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon.Shield />Admin</NavLink>
          </>
        )}
        <PlanWidget />
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="row">
            <button className="btn btn-ghost icon-btn menu-btn" onClick={() => setOpen((o) => !o)} aria-label="Toggle menu"><Icon.Menu /></button>
            {mock && (
              <span className="badge badge-warning" title="One or more integrations are running as development mocks. See /api/config.">
                <Icon.Alert style={{ width: 12, height: 12 }} /> Dev mocks active
              </span>
            )}
          </div>
          <div className="row">
            <Link to="/app/create" className="btn btn-primary btn-sm"><Icon.Plus />New Project</Link>
            <div className="row" style={{ gap: 8 }}>
              {user?.avatarUrl
                ? <img src={user.avatarUrl} alt="" width={30} height={30} style={{ borderRadius: '50%' }} referrerPolicy="no-referrer" />
                : <span className="brand-mark" style={{ width: 30, height: 30, fontSize: 13, boxShadow: 'none' }}>{(user?.name || user?.email || '?')[0].toUpperCase()}</span>}
              <span className="muted small" style={{ maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user?.name || user?.email}</span>
            </div>
            <button className="btn btn-ghost icon-btn" title="Sign out" aria-label="Sign out" onClick={async () => { await logout(); nav('/'); }}><Icon.Logout /></button>
          </div>
        </header>
        <Outlet />
      </div>
    </div>
  );
}
