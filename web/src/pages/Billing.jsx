import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useApi } from '../lib/hooks.js';
import { Icon } from '../components/Icons.jsx';
import { Button, Loading, Modal, Notice, Progress, StatusBadge, useToast } from '../components/ui.jsx';
import { fmtBytes, fmtDate, fmtMoney } from '../lib/format.js';

export default function Billing() {
  const toast = useToast();
  const [params] = useSearchParams();
  const { data, reload } = useApi('/billing');
  const { data: plansData } = useApi('/plans');
  const [busy, setBusy] = useState(null);
  const [manual, setManual] = useState(null);

  if (!data || !plansData) return <Loading />;
  const { subscription: sub, usage, payments } = data;

  const choose = async (plan) => {
    setBusy(plan.id);
    try {
      const r = await api.post('/billing/checkout', { planId: plan.id });
      if (r.type === 'redirect') window.location.href = r.url;
      else {
        setManual({ ...r, plan });
        reload();
      }
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(null);
    }
  };
  const portal = async () => {
    try {
      window.location.href = (await api.post('/billing/portal')).url;
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const rows = [
    ['Processing minutes', usage.minutes_used, sub.plan.monthly_minutes, (v) => Math.round(v)],
    ['Clips', usage.clips_used, sub.plan.monthly_clips, (v) => v],
    ['AI credits', usage.credits_used, sub.plan.monthly_ai_credits, (v) => v],
    ['Storage', usage.storage_bytes, sub.plan.storage_mb * 1048576, fmtBytes],
  ];

  return (
    <div className="page">
      <div className="page-header"><div><h1 className="page-title">Billing</h1><p className="page-sub">Your plan, usage and payments.</p></div>
        {sub.provider === 'stripe' && <Button onClick={portal}><Icon.Card />Manage payment method</Button>}
      </div>
      <div className="stack-lg">
        {params.get('status') === 'success' && <Notice kind="success">Payment received. Your plan will update in a few seconds.</Notice>}
        {params.get('status') === 'canceled' && <Notice kind="warning">Checkout was cancelled. No charge was made.</Notice>}

        <div className="grid grid-2">
          <div className="card stack">
            <div className="row-between"><h3>Current plan</h3><StatusBadge status={sub.status === 'active' ? 'ready' : sub.status} /></div>
            <div className="row" style={{ alignItems: 'baseline' }}><span className="price" style={{ fontSize: 30 }}>{sub.plan.name}</span><span className="muted">{fmtMoney(sub.plan.price_cents, sub.plan.currency)}/{sub.plan.interval}</span></div>
            <div className="muted small">Current period: {fmtDate(sub.current_period_start)} – {fmtDate(sub.current_period_end)}{sub.cancel_at_period_end ? ' · cancels at period end' : ''}</div>
            <ul className="check-list small">
              <li><Icon.Check />Exports up to {sub.plan.max_export_resolution}p</li>
              <li>{sub.plan.watermark ? <Icon.X style={{ color: 'var(--text-3)' }} /> : <Icon.Check />}{sub.plan.watermark ? 'Watermarked exports' : 'No watermark'}</li>
              <li>{sub.plan.publishing_enabled ? <Icon.Check /> : <Icon.X style={{ color: 'var(--text-3)' }} />}Direct publishing</li>
            </ul>
          </div>
          <div className="card stack">
            <h3>Usage this period</h3>
            {rows.map(([l, u, m, f]) => (
              <div key={l} className="stack" style={{ gap: 4 }}>
                <div className="row-between small"><span className="muted">{l}</span><span>{f(u)} / {f(m)}</span></div>
                <Progress value={(u / Math.max(1, m)) * 100} />
              </div>
            ))}
          </div>
        </div>

        <div>
          <h3 style={{ fontSize: 18, marginBottom: 14 }}>Plans</h3>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))' }}>
            {plansData.plans.map((p) => {
              const current = p.id === sub.plan.id;
              return (
                <div key={p.id} className={`card price-card ${current ? 'featured' : ''}`}>
                  <div className="row-between"><h3 style={{ fontSize: 17 }}>{p.name}</h3>{current && <span className="badge badge-primary">Current</span>}</div>
                  <div><span className="price" style={{ fontSize: 30 }}>{fmtMoney(p.price_cents, p.currency)}</span><span className="muted">/{p.interval}</span></div>
                  <ul className="check-list small">
                    <li><Icon.Check />{p.monthly_minutes} min / month</li>
                    <li><Icon.Check />{p.monthly_clips} clips / month</li>
                    <li><Icon.Check />{p.max_export_resolution}p exports</li>
                    <li><Icon.Check />{fmtBytes(p.storage_mb * 1048576)} storage</li>
                    {(p.features || []).slice(0, 3).map((f) => <li key={f}><Icon.Check />{f}</li>)}
                  </ul>
                  <Button variant={current ? 'default' : 'primary'} disabled={current || p.price_cents === 0} loading={busy === p.id} onClick={() => choose(p)} style={{ marginTop: 'auto' }}>
                    {current ? 'Current plan' : p.price_cents === 0 ? 'Free' : `Switch to ${p.name}`}
                  </Button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card">
          <h3 style={{ marginBottom: 12 }}>Payment history</h3>
          {payments.length === 0 ? <p className="muted small">No payments yet.</p> : (
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Date</th><th>Plan</th><th>Amount</th><th>Method</th><th>Status</th></tr></thead>
              <tbody>{payments.map((p) => (
                <tr key={p.id}><td>{fmtDate(p.created_at)}</td><td>{p.plan_name}</td><td>{fmtMoney(p.amount_cents, p.currency)}</td><td>{p.provider}</td><td><StatusBadge status={p.status} /></td></tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      </div>

      <Modal open={!!manual} onClose={() => setManual(null)} title={`Upgrade to ${manual?.plan.name}`} footer={<Button variant="primary" onClick={() => setManual(null)}>Got it</Button>}>
        {manual && (
          <div className="stack">
            <p>Amount: <strong>{fmtMoney(manual.amount_cents, manual.currency)}</strong></p>
            <p>Payment reference: <strong className="mono">{manual.reference}</strong></p>
            <Notice kind="info">{manual.instructions}</Notice>
            <p className="muted small">Your plan activates as soon as an administrator confirms the payment. It appears as “Pending” in your payment history until then.</p>
          </div>
        )}
      </Modal>
    </div>
  );
}
