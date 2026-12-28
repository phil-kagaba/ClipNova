import { useApi } from '../lib/hooks.js';
import { Loading, Notice } from '../components/ui.jsx';
import { PlatformBadge } from '../components/Icons.jsx';

function Bars({ data, field, label }) {
  const max = Math.max(1, ...data.map((d) => d[field]));
  const total = data.reduce((a, d) => a + d[field], 0);
  return (
    <div className="card">
      <div className="row-between" style={{ marginBottom: 14 }}><h3>{label}</h3><span className="stat-value" style={{ fontSize: 22 }}>{total}</span></div>
      <div className="bar-chart" role="img" aria-label={`${label}: ${total} in the last 30 days`}>
        {data.map((d) => <div key={d.day} style={{ height: `${(d[field] / max) * 100}%` }} data-tip={`${new Date(d.day).toLocaleDateString()}: ${d[field]}`} />)}
      </div>
      <div className="row-between faint small" style={{ marginTop: 6 }}><span>30 days ago</span><span>Today</span></div>
    </div>
  );
}

export default function Analytics() {
  const { data, error } = useApi('/dashboard/analytics');
  if (error) return <div className="page"><Notice kind="danger">{error.message}</Notice></div>;
  if (!data) return <Loading />;
  const maxCat = Math.max(1, ...data.categories.map((c) => c.n));
  const maxScore = Math.max(1, ...data.scoreBuckets.map((c) => c.n));
  return (
    <div className="page">
      <div className="page-header"><div><h1 className="page-title">Analytics</h1><p className="page-sub">Your production activity over the last 30 days.</p></div></div>
      <div className="stack-lg">
        <Notice kind="info">{data.note}</Notice>
        <div className="grid grid-2">
          <Bars data={data.daily} field="clips" label="Clips generated" />
          <Bars data={data.daily} field="exports" label="Exports" />
        </div>
        <div className="grid grid-2">
          <div className="card stack">
            <h3>Clips by moment type</h3>
            {data.categories.length === 0 && <p className="muted small">No clips yet.</p>}
            {data.categories.map((c) => (
              <div key={c.category} className="stack" style={{ gap: 4 }}>
                <div className="row-between small"><span style={{ textTransform: 'capitalize' }}>{c.category}</span><span className="muted">{c.n} · avg score {c.avg_score}</span></div>
                <div className="progress"><div style={{ width: `${(c.n / maxCat) * 100}%` }} /></div>
              </div>
            ))}
          </div>
          <div className="card stack">
            <h3>Engagement score distribution</h3>
            <div className="bar-chart" style={{ height: 140 }}>
              {Array.from({ length: 11 }, (_, i) => i * 10).map((b) => {
                const n = data.scoreBuckets.find((x) => x.bucket === b)?.n || 0;
                return <div key={b} style={{ height: `${(n / maxScore) * 100}%` }} data-tip={`${b}-${b + 9}: ${n}`} />;
              })}
            </div>
            <div className="row-between faint small"><span>0</span><span>50</span><span>100</span></div>
          </div>
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 12 }}>Publishing by platform</h3>
          {data.platforms.length === 0 ? <p className="muted small">Nothing published yet.</p> : (
            <table className="table"><thead><tr><th>Platform</th><th>Status</th><th>Count</th></tr></thead>
              <tbody>{data.platforms.map((p) => <tr key={p.platform + p.status}><td><PlatformBadge id={p.platform} /></td><td>{p.status}</td><td>{p.n}</td></tr>)}</tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
