import { Link } from 'react-router-dom';
import { Icon } from './Icons.jsx';
import { StatusBadge } from './ui.jsx';
import { fmtTime, scoreClass } from '../lib/format.js';

export default function ClipCard({ clip, selected, onSelect, showProject }) {
  return (
    <div className={`clip-card ${selected ? 'selected' : ''}`}>
      <Link to={`/app/clips/${clip.id}`} className="clip-thumb" aria-label={`Edit ${clip.title}`}>
        {clip.thumbnail_url ? <img src={clip.thumbnail_url} alt="" loading="lazy" /> : <div className="skeleton" style={{ position: 'absolute', inset: 0, borderRadius: 0 }} />}
        <div className="overlay-top">
          <span className={`score ${scoreClass(clip.score)}`} title="Estimated engagement score"><Icon.Zap style={{ width: 12, height: 12 }} />{clip.score}</span>
          {clip.status !== 'ready' && <StatusBadge status={clip.status} />}
        </div>
        <div className="overlay-bottom"><span className="badge">{fmtTime(clip.duration)}</span></div>
      </Link>
      <div className="clip-body">
        <div className="row-between" style={{ alignItems: 'flex-start' }}>
          <div className="clip-title">{clip.title}</div>
          {onSelect && (
            <input type="checkbox" checked={!!selected} onChange={() => onSelect(clip.id)} aria-label="Select clip" style={{ accentColor: 'var(--primary)', width: 16, height: 16, flex: 'none' }} />
          )}
        </div>
        {showProject && clip.project_name && <div className="faint small">{clip.project_name}</div>}
        <div className="tags">{clip.hashtags?.slice(0, 4).map((h) => <span key={h} className="tag">#{h}</span>)}</div>
        <div className="row" style={{ marginTop: 'auto' }}>
          <Link to={`/app/clips/${clip.id}`} className="btn btn-sm" style={{ flex: 1 }}><Icon.Edit />Edit</Link>
          {clip.download_url && (
            <a href={clip.download_url} className="btn btn-sm icon-btn" title="Download MP4" aria-label="Download MP4"><Icon.Download /></a>
          )}
        </div>
      </div>
    </div>
  );
}
