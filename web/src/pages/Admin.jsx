import { useState } from 'react';
import { api } from '../api/client.js';
import { useApi } from '../lib/hooks.js';
import { Button, Field, Loading, Modal, StatusBadge, Switch, useConfirm, useToast } from '../components/ui.jsx';
import { fmtBytes, fmtDate, fmtMoney, timeAgo } from '../lib/format.js';

const EMPTY_PLAN = {
  code: '', name: '', description: '', price_cents: 0, currency: 'usd', interval: 'month', stripe_price_id: '',
  monthly_minutes: 60, monthly_clips: 50, monthly_ai_credits: 100, max_export_resolution: 1080, storage_mb: 10240,
  watermark: false, publishing_enabled: false, priority: 10, features: [], is_active: true, sort_order: 0,
};

export default function Admin() {
  const [tab, setTab] = useState('overview');
  return (
    <div className="page">
      <div className="page-header"><div><h1 className="page-title">Admin</h1><p className="page-sub">Plans & pricing, users, payments and system health.</p></div></div>
      <div className="tabs">
        {['overview', 'plans', 'users', 'payments', 'jobs', 'audit'].map((t) => (
          <button key={t} className={`tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)} style={{ textTransform: 'capitalize' }}>{t}</button>
        ))}
      </div>
      {tab === 'overview' && <Overview />}
      {tab === 'plans' && <Plans />}
      {tab === 'users' && <Users />}
      {tab === 'payments' && <Payments />}
      {tab === 'jobs' && <Jobs />}
      {tab === 'audit' && <Audit />}
    </div>
  );
}

function Overview() {
  const { data } = useApi('/admin/stats', { poll: 10000 });
  if (!data) return <Loading />;
  const s = data.stats;
  return (
    <div className="stack-lg">
      <div className="grid grid-4">
        {[['Users', s.users, `+${s.new_users_7d} this week`], ['Projects', s.projects, `${s.failed_projects} failed`], ['Clips', s.clips], ['Storage', fmtBytes(s.storage_bytes)]].map(([l, v, sub]) => (
          <div key={l} className="card stat"><span className="stat-label">{l}</span><span className="stat-value">{v}</span>{sub && <span className="faint small">{sub}</span>}</div>
        ))}
      </div>
      <div className="grid grid-2">
        <div className="card stack"><h3>Queue</h3>
          {data.queue ? Object.entries(data.queue).map(([k, v]) => <div key={k} className="row-between small"><span className="muted">{k}</span><span>{v}</span></div>) : <p className="small" style={{ color: 'var(--danger)' }}>Redis unreachable</p>}
        </div>
        <div className="card stack"><h3>Subscribers by plan</h3>
          {data.byPlan.map((p) => <div key={p.name} className="row-between small"><span className="muted">{p.name}</span><span>{p.n}</span></div>)}
          {s.pending_payments > 0 && <p className="small" style={{ color: 'var(--warning)' }}>{s.pending_payments} manual payment(s) awaiting confirmation.</p>}
        </div>
      </div>
    </div>
  );
}

function Plans() {
  const toast = useToast();
  const { data, reload } = useApi('/admin/plans');
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!data) return <Loading />;

  const save = async () => {
    setBusy(true);
    const body = { ...edit, stripe_price_id: edit.stripe_price_id || null };
    for (const k of ['price_cents', 'monthly_minutes', 'monthly_clips', 'monthly_ai_credits', 'max_export_resolution', 'storage_mb', 'priority', 'sort_order']) body[k] = Number(body[k]);
    const { id, created_at, updated_at, ...payload } = body; // eslint-disable-line no-unused-vars
    try {
      if (id) await api.patch(`/admin/plans/${id}`, payload);
      else await api.post('/admin/plans', payload);
      toast('Plan saved', 'success');
      setEdit(null);
      reload();
    } catch (e) {
      toast(e.details ? e.details.map((d) => `${d.path}: ${d.message}`).join('; ') : e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const num = (k, label, hint) => <Field label={label} hint={hint}><input className="input" type="number" value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /></Field>;

  return (
    <div className="card">
      <div className="row-between" style={{ marginBottom: 14 }}><h3>Plans & pricing</h3><Button variant="primary" size="sm" onClick={() => setEdit({ ...EMPTY_PLAN })}>New plan</Button></div>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Plan</th><th>Price</th><th>Minutes</th><th>Clips</th><th>Res.</th><th>Watermark</th><th>Publishing</th><th>Active</th><th /></tr></thead>
        <tbody>{data.plans.map((p) => (
          <tr key={p.id}>
            <td><strong>{p.name}</strong> <span className="faint mono small">{p.code}</span></td>
            <td>{fmtMoney(p.price_cents, p.currency)}/{p.interval}</td><td>{p.monthly_minutes}</td><td>{p.monthly_clips}</td><td>{p.max_export_resolution}p</td>
            <td>{p.watermark ? 'Yes' : 'No'}</td><td>{p.publishing_enabled ? 'Yes' : 'No'}</td><td>{p.is_active ? 'Yes' : 'No'}</td>
            <td><Button size="sm" onClick={() => setEdit({ ...p, stripe_price_id: p.stripe_price_id || '' })}>Edit</Button></td>
          </tr>
        ))}</tbody>
      </table></div>

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `Edit ${edit.name}` : 'New plan'} wide
        footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>Save plan</Button></>}>
        {edit && (
          <div className="stack-lg">
            <div className="grid grid-3">
              <Field label="Code"><input className="input" value={edit.code} disabled={!!edit.id} onChange={(e) => setEdit({ ...edit, code: e.target.value })} /></Field>
              <Field label="Name"><input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
              {num('sort_order', 'Sort order')}
            </div>
            <Field label="Description"><input className="input" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            <div className="grid grid-3">
              {num('price_cents', 'Price (cents)', edit.price_cents ? fmtMoney(Number(edit.price_cents), edit.currency) : 'Free')}
              <Field label="Currency"><input className="input" maxLength={3} value={edit.currency} onChange={(e) => setEdit({ ...edit, currency: e.target.value.toLowerCase() })} /></Field>
              <Field label="Interval"><select className="select" value={edit.interval} onChange={(e) => setEdit({ ...edit, interval: e.target.value })}><option value="month">Monthly</option><option value="year">Yearly</option></select></Field>
            </div>
            <Field label="Stripe price ID" hint="Required for Stripe checkout (price_…). Leave empty for manual payments."><input className="input" value={edit.stripe_price_id} onChange={(e) => setEdit({ ...edit, stripe_price_id: e.target.value })} /></Field>
            <div className="grid grid-3">
              {num('monthly_minutes', 'Minutes / month')}{num('monthly_clips', 'Clips / month')}{num('monthly_ai_credits', 'AI credits / month')}
              {num('storage_mb', 'Storage (MB)')}
              <Field label="Max export"><select className="select" value={edit.max_export_resolution} onChange={(e) => setEdit({ ...edit, max_export_resolution: Number(e.target.value) })}><option value={720}>720p</option><option value={1080}>1080p</option></select></Field>
              {num('priority', 'Queue priority', 'Lower runs first (1-100)')}
            </div>
            <div className="row wrap" style={{ gap: 24 }}>
              <label className="row small"><Switch checked={edit.watermark} onChange={(v) => setEdit({ ...edit, watermark: v })} label="Watermark" />Watermark exports</label>
              <label className="row small"><Switch checked={edit.publishing_enabled} onChange={(v) => setEdit({ ...edit, publishing_enabled: v })} label="Publishing" />Direct publishing</label>
              <label className="row small"><Switch checked={edit.is_active} onChange={(v) => setEdit({ ...edit, is_active: v })} label="Active" />Visible / purchasable</label>
            </div>
            <Field label="Marketing features (one per line)"><textarea className="textarea" value={(edit.features || []).join('\n')} onChange={(e) => setEdit({ ...edit, features: e.target.value.split('\n').filter(Boolean) })} /></Field>
          </div>
        )}
      </Modal>
    </div>
  );
}

function Users() {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const { data, reload } = useApi(`/admin/users?search=${encodeURIComponent(search)}`);
  const { data: plans } = useApi('/admin/plans');
  const update = async (u, body) => {
    try {
      await api.patch(`/admin/users/${u.id}`, body);
      toast('User updated', 'success');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  return (
    <div className="card stack">
      <input className="input" placeholder="Search users…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search users" />
      {!data ? <Loading /> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>User</th><th>Plan</th><th>Projects</th><th>Role</th><th>Joined</th></tr></thead>
          <tbody>{data.users.map((u) => (
            <tr key={u.id}>
              <td><div style={{ fontWeight: 600 }}>{u.name || '—'}</div><div className="faint small">{u.email}</div></td>
              <td>
                <select className="select" style={{ height: 32, width: 140 }} value={plans?.plans.find((p) => p.name === u.plan)?.id || ''} onChange={(e) => update(u, { planId: e.target.value })} aria-label="Plan">
                  {plans?.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </td>
              <td>{u.projects}</td>
              <td><select className="select" style={{ height: 32, width: 100 }} value={u.role} onChange={(e) => update(u, { role: e.target.value })} aria-label="Role"><option value="user">user</option><option value="admin">admin</option></select></td>
              <td className="muted">{fmtDate(u.created_at)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}

function Payments() {
  const toast = useToast();
  const [confirm, dialog] = useConfirm();
  const { data, reload } = useApi('/admin/payments');
  if (!data) return <Loading />;
  const act = async (p, action) => {
    if (!(await confirm({ title: action === 'confirm' ? 'Confirm payment?' : 'Reject payment?', message: action === 'confirm' ? `Mark ${fmtMoney(p.amount_cents, p.currency)} from ${p.email} as received and activate ${p.plan_name}?` : `Reject the pending payment from ${p.email}?`, danger: action !== 'confirm' }))) return;
    try {
      await api.post(`/admin/payments/${p.id}/${action}`, {});
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  return (
    <div className="card">
      {dialog}
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Date</th><th>User</th><th>Plan</th><th>Amount</th><th>Provider</th><th>Reference</th><th>Status</th><th /></tr></thead>
        <tbody>{data.payments.map((p) => (
          <tr key={p.id}>
            <td>{fmtDate(p.created_at)}</td><td>{p.email}</td><td>{p.plan_name}</td><td>{fmtMoney(p.amount_cents, p.currency)}</td><td>{p.provider}</td>
            <td className="mono small">CN-{p.id.slice(0, 8).toUpperCase()}</td><td><StatusBadge status={p.status} /></td>
            <td>{p.status === 'pending' && <div className="row"><Button size="sm" variant="primary" onClick={() => act(p, 'confirm')}>Confirm</Button><Button size="sm" variant="ghost" onClick={() => act(p, 'reject')}>Reject</Button></div>}</td>
          </tr>
        ))}</tbody>
      </table></div>
      {data.payments.length === 0 && <p className="muted small">No payments.</p>}
    </div>
  );
}

function Jobs() {
  const { data } = useApi('/admin/jobs', { poll: 5000 });
  if (!data) return <Loading />;
  return (
    <div className="card table-wrap"><table className="table">
      <thead><tr><th>Type</th><th>User</th><th>Status</th><th>Step</th><th>Progress</th><th>Error</th><th>Updated</th></tr></thead>
      <tbody>{data.jobs.map((j) => (
        <tr key={j.id}><td className="mono small">{j.type}</td><td>{j.email}</td><td><StatusBadge status={j.status} /></td><td>{j.step}</td><td>{j.progress}%</td><td className="small" style={{ color: 'var(--danger)', maxWidth: 280 }}>{j.error}</td><td className="muted">{timeAgo(j.updated_at)}</td></tr>
      ))}</tbody>
    </table></div>
  );
}

function Audit() {
  const { data } = useApi('/admin/audit');
  if (!data) return <Loading />;
  return (
    <div className="card table-wrap"><table className="table">
      <thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Target</th></tr></thead>
      <tbody>{data.logs.map((l) => <tr key={l.id}><td>{fmtDate(l.created_at, true)}</td><td>{l.email}</td><td className="mono small">{l.action}</td><td className="mono small">{l.target}</td></tr>)}</tbody>
    </table></div>
  );
}
