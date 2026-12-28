import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../lib/hooks.js';
import { Icon } from '../components/Icons.jsx';
import ClipCard from '../components/ClipCard.jsx';
import { Empty, Loading, Notice } from '../components/ui.jsx';

export default function Library() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('recent');
  const [page, setPage] = useState(0);
  const limit = 48;
  const q = new URLSearchParams(Object.entries({ search, status, sort, limit, offset: page * limit }).filter(([, v]) => v !== '')).toString();
  const { data, error } = useApi(`/clips?${q}`);

  return (
    <div className="page">
      <div className="page-header">
        <div><h1 className="page-title">Video Library</h1><p className="page-sub">All of your generated clips across every project.</p></div>
      </div>
      <div className="row wrap" style={{ marginBottom: 20 }}>
        <div style={{ position: 'relative', flex: '1 1 260px' }}>
          <Icon.Search style={{ position: 'absolute', left: 12, top: 11, width: 18, height: 18, color: 'var(--text-3)' }} />
          <input className="input" style={{ paddingLeft: 38 }} placeholder="Search by title or hashtag…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} aria-label="Search clips" />
        </div>
        <select className="select" style={{ width: 160 }} value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }} aria-label="Status">
          <option value="">All clips</option><option value="ready">Rendered</option><option value="draft">Edited (not re-rendered)</option><option value="failed">Failed</option>
        </select>
        <select className="select" style={{ width: 160 }} value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
          <option value="recent">Newest first</option><option value="score">Highest score</option>
        </select>
      </div>
      {error && <Notice kind="danger">{error.message}</Notice>}
      {!data ? <Loading /> : data.clips.length === 0 ? (
        <Empty title="No clips found" action={<Link to="/app/create" className="btn btn-primary">Create clips</Link>}>Clips appear here once a project finishes processing.</Empty>
      ) : (
        <>
          <div className="grid grid-auto">{data.clips.map((c) => <ClipCard key={c.id} clip={c} showProject />)}</div>
          {data.total > limit && (
            <div className="row" style={{ justifyContent: 'center', marginTop: 24 }}>
              <button className="btn btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
              <span className="muted small">Page {page + 1} of {Math.ceil(data.total / limit)}</span>
              <button className="btn btn-sm" disabled={(page + 1) * limit >= data.total} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
