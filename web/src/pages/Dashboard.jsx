import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useApi } from '../lib/hooks.js';
import { Icon, PlatformBadge } from '../components/Icons.jsx';
import { Empty, Loading, Notice, Progress, StatusBadge } from '../components/ui.jsx';
import { fmtBytes, fmtDate, fmtTime, timeAgo } from '../lib/format.js';

function Stat({ icon: Ic, label, value, sub }) {
  return (
    <div className="card stat">
      <div className="row-between"><span className="stat-label">{label}</span><span className="stat-icon"><Ic /></span></div>
      <div className="stat-value">{value}</div>
      {sub && <div className="faint small">{sub}</div>}
    </div>
  );
}

function UsageRow({ label, used, max, fmt = (v) => v }) {
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row-between small"><span className="muted">{label}</span><span>{fmt(used)} / {fmt(max)}</span></div>
      <Progress value={(used / Math.max(1, max)) * 100} />
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const { data, error } = useApi('/dashboard', { poll: 5000, pollWhile: (d) => d?.activeJobs?.length > 0 });
  if (error) return <div className="page"><Notice kind="danger">{error.message}</Notice></div>;
  if (!data) return <Loading />;
  const { totals, usage, subscription: sub } = data;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Welcome back{user?.name ? `, ${user.name.split(' ')[0]}` : ''}</h1>
          <p className="page-sub">Here is what's happening with your content.</p>
        </div>
        <Link to="/app/create" className="btn btn-primary btn-lg"><Icon.Sparkles />Create clips</Link>
      </div>

      {sub.downgraded && <div style={{ marginBottom: 16 }}><Notice kind="warning">Your subscription is {sub.status}. Free plan limits apply until billing is resolved. <Link to="/app/billing" style={{ textDecoration: 'underline' }}>Go to billing</Link></Notice></div>}

      <div className="grid grid-4" style={{ marginBottom: 20 }}>
        <Stat icon={Icon.Film} label="Videos processed" value={totals.videos_ready} sub={`${fmtTime(totals.seconds_processed)} of source footage`} />
        <Stat icon={Icon.Scissors} label="Clips generated" value={totals.clips} />
        <Stat icon={Icon.Download} label="Exports" value={totals.exports} />
        <Stat icon={Icon.Layers} label="Storage used" value={fmtBytes(usage.storage_bytes)} sub={`of ${fmtBytes(sub.plan.storage_mb * 1024 * 1024)}`} />
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0,2fr) minmax(0,1fr)', alignItems: 'start' }}>
        <div className="stack-lg">
          {data.activeJobs.length > 0 && (
            <div className="card stack">
              <h3>Processing now</h3>
              {data.activeJobs.map((j) => (
                <Link to={j.project_id ? `/app/projects/${j.project_id}` : '#'} key={j.id} className="stack" style={{ gap: 6 }}>
                  <div className="row-between"><span style={{ fontWeight: 600 }}>{j.project_name || j.type}</span><span className="muted small">{j.step || j.status}</span></div>
                  <Progress value={j.progress} />
                </Link>
              ))}
            </div>
          )}

          <div className="card">
            <div className="row-between" style={{ marginBottom: 14 }}><h3>Recent projects</h3><Link to="/app/projects" className="small muted">View all →</Link></div>
            {data.recentProjects.length === 0 ? (
              <Empty title="No projects yet" action={<Link to="/app/create" className="btn btn-primary">Create your first clips</Link>}>Paste a video link or upload a file to get started.</Empty>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Project</th><th>Status</th><th>Clips</th><th>Length</th><th>Created</th></tr></thead>
                  <tbody>
                    {data.recentProjects.map((p) => (
                      <tr key={p.id}>
                        <td><Link to={`/app/projects/${p.id}`} style={{ fontWeight: 600 }}>{p.name}</Link></td>
                        <td><StatusBadge status={p.status} /></td>
                        <td>{p.clip_count}</td>
                        <td>{fmtTime(p.duration_sec)}</td>
                        <td className="muted">{timeAgo(p.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <h3 style={{ marginBottom: 14 }}>Recent exports</h3>
            {data.recentExports.length === 0 ? <p className="muted small">No exports yet. Open a clip and choose Export.</p> : (
              <div className="stack">
                {data.recentExports.map((e) => (
                  <div key={e.id} className="row-between">
                    <div><div style={{ fontWeight: 600 }}>{e.title}</div><div className="faint small">{e.resolution}p · {timeAgo(e.created_at)}</div></div>
                    {e.download_url ? <a className="btn btn-sm" href={e.download_url}><Icon.Download />MP4</a> : <StatusBadge status={e.status} />}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="stack-lg">
          <div className="card stack">
            <div className="row-between"><h3>{sub.plan.name} plan</h3><Link to="/app/billing" className="small muted">Manage</Link></div>
            <div className="faint small">Resets {fmtDate(usage.period_end)}</div>
            <UsageRow label="Processing minutes" used={Math.round(usage.minutes_used)} max={sub.plan.monthly_minutes} />
            <UsageRow label="Clips" used={usage.clips_used} max={sub.plan.monthly_clips} />
            <UsageRow label="AI credits" used={usage.credits_used} max={sub.plan.monthly_ai_credits} />
            <UsageRow label="Storage" used={usage.storage_bytes} max={sub.plan.storage_mb * 1024 * 1024} fmt={fmtBytes} />
          </div>
          <div className="card stack">
            <div className="row-between"><h3>Scheduled & pending posts</h3><Link to="/app/publishing" className="small muted">Open</Link></div>
            {data.scheduled.length === 0 ? <p className="muted small">Nothing scheduled.</p> : data.scheduled.map((s) => (
              <div key={s.id} className="row">
                <PlatformBadge id={s.platform} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.clip_title}</div>
                  <div className="faint small">{s.scheduled_at ? fmtDate(s.scheduled_at, true) : 'Not scheduled'}</div>
                </div>
                <StatusBadge status={s.status} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
