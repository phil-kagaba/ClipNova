import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useApi } from '../lib/hooks.js';
import { Icon } from '../components/Icons.jsx';
import ClipCard from '../components/ClipCard.jsx';
import { Button, Empty, Loading, Modal, Notice, Progress, Seg, StatusBadge, useConfirm, useToast } from '../components/ui.jsx';
import { fmtTime } from '../lib/format.js';

const STEPS = [
  ['ingesting', 'Import', Icon.Upload],
  ['transcribing', 'Transcribe', Icon.Text],
  ['analyzing', 'Find moments', Icon.Sparkles],
  ['rendering', 'Render clips', Icon.Scissors],
  ['ready', 'Ready', Icon.Check],
];

function Pipeline({ status }) {
  const idx = STEPS.findIndex(([s]) => s === status);
  return (
    <div className="pipeline">
      {STEPS.map(([s, label, Ic], i) => (
        <div key={s} className="row" style={{ gap: 8 }}>
          <div className={`pipe-step ${i < idx || status === 'ready' ? 'done' : i === idx ? 'now' : ''}`}>
            <span className="ic">{i < idx || status === 'ready' ? <Icon.Check style={{ width: 16 }} /> : <Ic style={{ width: 16 }} />}</span>
            <span style={{ fontWeight: 600, fontSize: 13 }}>{label}</span>
          </div>
          {i < STEPS.length - 1 && <Icon.Arrow className="pipe-arrow" style={{ width: 16 }} />}
        </div>
      ))}
    </div>
  );
}

export default function ProjectDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const [selected, setSelected] = useState([]);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportOpts, setExportOpts] = useState({ resolution: 1080, quality: 'high' });
  const [busy, setBusy] = useState(false);
  const { data, error, reload } = useApi(`/projects/${id}`, {
    poll: 3000,
    pollWhile: (d) => !d || !['ready', 'failed'].includes(d.project.status) || d.clips.some((c) => c.status === 'rendering'),
  });

  if (error) return <div className="page"><Notice kind="danger">{error.status === 404 ? 'Project not found.' : error.message}</Notice></div>;
  if (!data) return <Loading />;
  const { project: p, clips, job, transcript } = data;
  const processing = !['ready', 'failed'].includes(p.status);
  const toggle = (cid) => setSelected((s) => (s.includes(cid) ? s.filter((x) => x !== cid) : [...s, cid]));

  const retry = async () => {
    try {
      await api.post(`/projects/${p.id}/retry`);
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const exportSelected = async () => {
    setBusy(true);
    try {
      const ids = selected.length ? selected : clips.map((c) => c.id);
      await api.post('/clips/export-batch', { clipIds: ids, ...exportOpts });
      toast(`${ids.length} export${ids.length > 1 ? 's' : ''} queued. Find them on the dashboard or in each clip.`, 'success');
      setExportOpen(false);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const del = async () => {
    if (!(await confirm({ title: 'Delete project?', message: 'All clips, exports and files of this project will be permanently deleted. This cannot be undone.', danger: true, confirmLabel: 'Delete' }))) return;
    await api.del(`/projects/${p.id}`);
    nav('/app/projects');
  };

  return (
    <div className="page">
      {confirmDialog}
      <div className="page-header">
        <div style={{ minWidth: 0 }}>
          <div className="row faint small" style={{ marginBottom: 6 }}><Link to="/app/projects">Projects</Link><span>/</span></div>
          <h1 className="page-title">{p.name}</h1>
          <div className="row wrap" style={{ marginTop: 8 }}>
            <StatusBadge status={p.status} />
            {p.duration_sec && <span className="badge">{fmtTime(p.duration_sec)}</span>}
            <span className="badge">{p.source_platform}</span>
            {p.creator && <span className="muted small">by {p.creator}</span>}
          </div>
        </div>
        <div className="row">
          {p.status === 'ready' && clips.length > 0 && <Button variant="primary" onClick={() => setExportOpen(true)}><Icon.Download />{selected.length ? `Export ${selected.length} selected` : 'Export all'}</Button>}
          <Button variant="ghost" onClick={del} aria-label="Delete project"><Icon.Trash /></Button>
        </div>
      </div>

      <div className="stack-lg">
        {(p.is_mock_source || transcript?.is_mock || clips.some((c) => c.is_ai_mock)) && (
          <Notice kind="warning" title="Development mocks were used for this project">
            {p.is_mock_source && <div>• Source video: a synthetic test pattern was processed instead of the real footage (no licensed ingestion provider configured).</div>}
            {transcript?.is_mock && <div>• Transcript: placeholder text, not real speech-to-text (set TRANSCRIPTION_DRIVER=openai).</div>}
            {clips.some((c) => c.is_ai_mock) && <div>• Clip selection & copy: keyword heuristic, not AI (set ANALYSIS_DRIVER=anthropic).</div>}
          </Notice>
        )}

        {(processing || p.status === 'failed') && (
          <div className="card stack-lg">
            <Pipeline status={p.status === 'failed' ? 'queued' : p.status} />
            {p.status === 'failed' ? (
              <Notice kind="danger" title="Processing failed">
                {p.error || job?.error || 'Unknown error'}
                <div style={{ marginTop: 10 }}><Button size="sm" onClick={retry}><Icon.Refresh />Retry</Button></div>
              </Notice>
            ) : (
              <div className="stack" style={{ maxWidth: 520, margin: '0 auto', width: '100%' }}>
                <Progress value={p.progress} />
                <div className="row-between small muted"><span>{job?.step || 'Waiting in queue…'}</span><span>{p.progress}%</span></div>
                <p className="faint small" style={{ textAlign: 'center' }}>Processing runs in the background. You can close this tab and come back later.</p>
              </div>
            )}
          </div>
        )}

        {p.proxy_url && (
          <div className="card grid" style={{ gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)', alignItems: 'start' }}>
            <video src={p.proxy_url} controls preload="metadata" style={{ width: '100%', borderRadius: 10, background: '#000', aspectRatio: '16/9' }} />
            <div className="stack">
              <h3>Original video</h3>
              {p.title && <div className="muted">{p.title}</div>}
              {p.source_url && <a href={p.source_url} target="_blank" rel="noreferrer noopener" className="small grad-text">View source ↗</a>}
              <div className="divider" />
              <div className="small muted">Settings: {p.settings?.clipDuration}s clips · {p.settings?.aspect} · {p.settings?.captions === false ? 'no captions' : `${p.settings?.captionTemplate} captions`}</div>
              {transcript && <div className="small muted">Transcript: {transcript.language} · {transcript.provider}</div>}
            </div>
          </div>
        )}

        {clips.length > 0 ? (
          <div>
            <div className="row-between" style={{ marginBottom: 14 }}>
              <h3 style={{ fontSize: 18 }}>{clips.length} clips <span className="faint small" style={{ fontWeight: 400 }}>ranked by engagement score</span></h3>
              {clips.length > 1 && <button className="btn btn-sm btn-ghost" onClick={() => setSelected(selected.length === clips.length ? [] : clips.map((c) => c.id))}>{selected.length === clips.length ? 'Clear selection' : 'Select all'}</button>}
            </div>
            <div className="grid grid-auto">
              {clips.map((c) => <ClipCard key={c.id} clip={c} selected={selected.includes(c.id)} onSelect={toggle} />)}
            </div>
          </div>
        ) : !processing && p.status !== 'failed' && <Empty title="No clips">This project produced no clips.</Empty>}
      </div>

      <Modal open={exportOpen} onClose={() => setExportOpen(false)} title={selected.length ? `Export ${selected.length} clips` : `Export all ${clips.length} clips`}
        footer={<><Button variant="ghost" onClick={() => setExportOpen(false)}>Cancel</Button><Button variant="primary" loading={busy} onClick={exportSelected}><Icon.Download />Start export</Button></>}>
        <div className="stack-lg">
          <div><div className="label">Resolution</div><Seg value={exportOpts.resolution} onChange={(v) => setExportOpts({ ...exportOpts, resolution: v })} options={[{ value: 720, label: '720p' }, { value: 1080, label: '1080p' }]} /></div>
          <div><div className="label">Quality</div><Seg value={exportOpts.quality} onChange={(v) => setExportOpts({ ...exportOpts, quality: v })} options={[{ value: 'high', label: 'High' }, { value: 'medium', label: 'Balanced' }, { value: 'low', label: 'Small file' }]} /></div>
          <p className="muted small">Each export renders an MP4 (H.264/AAC) and an SRT caption file. Exports run in the background.</p>
        </div>
      </Modal>
    </div>
  );
}
