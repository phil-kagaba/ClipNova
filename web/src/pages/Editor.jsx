import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useBlocker, useNavigate, useParams } from 'react-router-dom';
import { API_URL, api } from '../api/client.js';
import { useApi, useHistory } from '../lib/hooks.js';
import { Icon, PlatformBadge } from '../components/Icons.jsx';
import PreviewFrame from '../components/PreviewFrame.jsx';
import Timeline from '../components/Timeline.jsx';
import { Button, Loading, Modal, Notice, Seg, StatusBadge, Switch, useToast } from '../components/ui.jsx';
import { CAPTION_TEMPLATES, FONTS, captionStyle, mergeEdits } from '../lib/captionTemplates.js';
import { buildCaptionCues } from '../lib/captions.js';
import { copyText, fmtBytes, fmtTime, fmtTimePrecise, scoreClass, timeAgo } from '../lib/format.js';

const PLATFORMS = [['youtube', 'YouTube Shorts'], ['tiktok', 'TikTok'], ['instagram', 'Instagram Reels'], ['facebook', 'Facebook Reels'], ['linkedin', 'LinkedIn'], ['x', 'X']];

const toDoc = (c) => ({
  title: c.title, description: c.description, hashtags: c.hashtags || [], cta: c.cta || '', platform_copy: c.platform_copy || {},
  start_sec: c.start_sec, end_sec: c.end_sec, edits: mergeEdits(c.edits), captions: c.captions || [],
});

export default function Editor() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { data, error, reload } = useApi(`/clips/${id}`, {
    poll: 4000,
    pollWhile: (d) => d?.exports?.some((e) => ['queued', 'rendering'].includes(e.status)) || d?.clip?.status === 'rendering',
  });
  const [transcript, setTranscript] = useState(null);
  const hist = useHistory(null);
  const doc = hist.value;
  const [saved, setSaved] = useState(null);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState('captions');
  const [t, setT] = useState(0); // time relative to clip start
  const [playing, setPlaying] = useState(false);
  const [previewMode, setPreviewMode] = useState('live');
  const [exportOpts, setExportOpts] = useState({ resolution: 1080, quality: 'high' });
  const [exporting, setExporting] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [suggestion, setSuggestion] = useState(null);
  const [brandKit, setBrandKit] = useState(null);
  const videoRef = useRef();
  const loadedId = useRef(null);
  const [volume, setVolume] = useState(() => Number(localStorage.getItem('cn.volume') ?? 1));
  const [muted, setMuted] = useState(false);

  // Apply volume / mute to whichever <video> is showing
  useEffect(() => {
    localStorage.setItem('cn.volume', String(volume));
    if (videoRef.current) {
      videoRef.current.volume = volume;
      videoRef.current.muted = muted;
    }
  });

  // Initialise editable doc once per clip
  useEffect(() => {
    if (!data?.clip || loadedId.current === data.clip.id) return;
    loadedId.current = data.clip.id;
    const d = toDoc(data.clip);
    hist.reset(d);
    setSaved(d);
    setT(0);
    api.get(`/projects/${data.clip.project_id}/transcript`).then((r) => setTranscript(r.transcript)).catch(() => {});
    api.get('/me').then((r) => setBrandKit(r.user.preferences?.brandKit || null)).catch(() => {});
  }, [data, hist]);

  const dirty = useMemo(() => doc && saved && JSON.stringify(doc) !== JSON.stringify(saved), [doc, saved]);

  // Warn before leaving with unsaved changes
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    const h = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const update = useCallback((fn, merge) => hist.set((d) => fn(structuredClone(d)), { merge }), [hist]);
  const setEdit = (path, value, merge) => update((d) => {
    const keys = path.split('.');
    let o = d.edits;
    keys.slice(0, -1).forEach((k) => { o[k] = o[k] || {}; o = o[k]; });
    o[keys[keys.length - 1]] = value;
    if (path === 'captions.maxWords' && transcript) d.captions = rebuild(d, transcript, value);
    return d;
  }, merge);

  const save = useCallback(async () => {
    if (!doc || saving) return;
    setSaving(true);
    try {
      const { clip } = await api.patch(`/clips/${id}`, {
        title: doc.title, description: doc.description, hashtags: doc.hashtags, cta: doc.cta, platform_copy: doc.platform_copy,
        start_sec: +doc.start_sec.toFixed(3), end_sec: +doc.end_sec.toFixed(3), edits: doc.edits, captions: doc.captions,
      });
      const d = toDoc(clip);
      setSaved(d);
      hist.set(() => d);
      toast('Saved', 'success');
      reload();
      return true;
    } catch (e) {
      toast(e.details?.[0] ? `${e.details[0].path}: ${e.details[0].message}` : e.message, 'error');
      return false;
    } finally {
      setSaving(false);
    }
  }, [doc, id, saving, hist, toast, reload]);

  // Keyboard shortcuts: Ctrl/Cmd+S save, Ctrl+Z undo, Ctrl+Shift+Z / Ctrl+Y redo, Space play/pause
  useEffect(() => {
    const onKey = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName);
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
      else if (mod && !typing && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? hist.redo() : hist.undo(); }
      else if (mod && !typing && e.key.toLowerCase() === 'y') { e.preventDefault(); hist.redo(); }
      else if (e.key === ' ' && !typing) { e.preventDefault(); togglePlay(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Keep the proxy video looping inside the clip range
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !doc || previewMode !== 'live') return undefined;
    const onTime = () => {
      if (v.currentTime >= doc.end_sec || v.currentTime < doc.start_sec - 0.5) v.currentTime = doc.start_sec;
      setT(Math.max(0, v.currentTime - doc.start_sec));
    };
    v.addEventListener('timeupdate', onTime);
    let raf;
    const tick = () => { onTime(); raf = requestAnimationFrame(tick); };
    if (playing) raf = requestAnimationFrame(tick);
    return () => { v.removeEventListener('timeupdate', onTime); cancelAnimationFrame(raf); };
  }, [doc, playing, previewMode]);

  if (error) return <div className="page"><Notice kind="danger">{error.status === 404 ? 'Clip not found.' : error.message}</Notice></div>;
  if (!data || !doc) return <Loading />;
  const { clip, project, siblings, exports, limits } = data;
  const e = doc.edits;
  const duration = doc.end_sec - doc.start_sec;
  const st = captionStyle(e.captions);
  const segments = transcript?.segments || [];

  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (previewMode === 'live' && (v.currentTime < doc.start_sec || v.currentTime >= doc.end_sec)) v.currentTime = doc.start_sec;
      v.play();
      setPlaying(true);
    } else {
      v.pause();
      setPlaying(false);
    }
  }
  const seek = (abs) => {
    const v = videoRef.current;
    if (v) v.currentTime = abs;
    setT(abs - doc.start_sec);
  };

  const onTrim = (s, en) => update((d) => {
    d.start_sec = s;
    d.end_sec = en;
    if (transcript) d.captions = rebuild(d, transcript);
    return d;
  }, 'trim');

  const duplicate = async () => {
    if (dirty && !(await save())) return;
    const { clip: c } = await api.post(`/clips/${id}/duplicate`);
    toast('Clip duplicated', 'success');
    nav(`/app/clips/${c.id}`);
  };

  const doExport = async () => {
    if (dirty && !(await save())) return;
    setExporting(true);
    try {
      await api.post(`/clips/${id}/export`, exportOpts);
      toast('Export queued. It will appear below when ready.', 'success');
      reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setExporting(false);
    }
  };

  const regenerate = async () => {
    setAiBusy(true);
    try {
      setSuggestion(await api.post(`/clips/${id}/regenerate-copy`));
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const applyBrandKit = () => update((d) => {
    const b = brandKit || {};
    if (b.watermarkText !== undefined) d.edits.branding.watermarkText = b.watermarkText;
    if (b.watermarkPosition) d.edits.branding.watermarkPosition = b.watermarkPosition;
    if (b.captionTemplate) d.edits.captions.template = b.captionTemplate;
    if (b.primaryColor) d.edits.captions.highlightColor = b.primaryColor;
    if (b.introText !== undefined) d.edits.intro.text = b.introText;
    if (b.outroText !== undefined) d.edits.outro.text = b.outroText;
    return d;
  });

  const copy = async (text) => {
    const ok = await copyText(text);
    toast(ok ? 'Copied to clipboard' : 'Copy failed', ok ? 'success' : 'error');
  };
  const activeCue = doc.captions.findIndex((c) => t >= c.start && t <= c.end);

  return (
    <div className="page" style={{ maxWidth: 1500 }}>
      <Modal open={blocker.state === 'blocked'} onClose={() => blocker.reset?.()} title="Unsaved changes"
        footer={<><Button variant="ghost" onClick={() => blocker.proceed?.()}>Discard</Button><Button variant="primary" onClick={async () => { if (await save()) blocker.proceed?.(); }}>Save & leave</Button></>}>
        <p className="muted">You have unsaved edits to this clip.</p>
      </Modal>

      <div className="page-header" style={{ marginBottom: 18 }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="row faint small" style={{ marginBottom: 6 }}>
            <Link to="/app/projects">Projects</Link><span>/</span><Link to={`/app/projects/${project.id}`}>{project.name}</Link>
          </div>
          <input className="input" style={{ fontSize: 20, fontWeight: 700, height: 44, background: 'transparent', borderColor: 'transparent', paddingLeft: 0 }}
            value={doc.title} onChange={(ev) => update((d) => ({ ...d, title: ev.target.value }), 'title')} aria-label="Clip title" maxLength={200} />
          <div className="row wrap">
            <span className={`score ${scoreClass(clip.score)}`}><Icon.Zap style={{ width: 12, height: 12 }} />{clip.score}</span>
            {clip.category && <span className="badge badge-primary">{clip.category}</span>}
            <StatusBadge status={dirty ? 'draft' : clip.status} />
            {clip.reason && <span className="faint small" title={clip.reason} style={{ maxWidth: 520, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{clip.reason}</span>}
          </div>
        </div>
        <div className="row">
          <Button variant="ghost" className="icon-btn" onClick={hist.undo} disabled={!hist.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo"><Icon.Undo /></Button>
          <Button variant="ghost" className="icon-btn" onClick={hist.redo} disabled={!hist.canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Icon.Redo /></Button>
          <Button onClick={duplicate} title="Duplicate clip"><Icon.Copy />Duplicate</Button>
          <Button variant={dirty ? 'primary' : 'default'} onClick={save} loading={saving} disabled={!dirty}><Icon.Check />{dirty ? 'Save' : 'Saved'}</Button>
        </div>
      </div>

      {(clip.is_ai_mock || project.is_mock_source) && (
        <div style={{ marginBottom: 16 }}><Notice kind="warning">This clip was produced with development mocks ({[project.is_mock_source && 'synthetic source video', clip.is_ai_mock && 'heuristic clip selection & copy'].filter(Boolean).join(', ')}).</Notice></div>
      )}

      <div className="editor">
        <div className="stack-lg">
          <div className="card stack">
            <div className="row-between wrap">
              <Seg value={previewMode} onChange={(v) => { setPreviewMode(v); setPlaying(false); }} ariaLabel="Preview mode"
                options={[{ value: 'live', label: 'Live preview' }, { value: 'rendered', label: 'Last render' }]} />
              <div className="faint small">{previewMode === 'live' ? 'Instant WYSIWYG preview of your edits (720p proxy)' : clip.status === 'ready' && !dirty ? 'Exactly what was rendered' : 'Render is out of date. Export to re-render.'}</div>
            </div>
            <div className="stage">
              {previewMode === 'live' ? (
                <PreviewFrame ref={videoRef} src={project.proxy_url} srcW={project.width} srcH={project.height} edits={e} cues={doc.captions} t={t} clipDuration={duration}
                  watermark={limits.watermark ? 'ClipNova' : null} onLoaded={() => { if (videoRef.current) videoRef.current.currentTime = doc.start_sec; }} />
              ) : clip.video_url ? (
                <video ref={videoRef} src={clip.video_url} controls style={{ maxHeight: 560, borderRadius: 10 }} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
              ) : <div className="muted">No render yet.</div>}
            </div>
            {previewMode === 'live' && (
              <>
                <div className="row">
                  <Button variant="primary" className="icon-btn" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'}>{playing ? <Icon.Pause /> : <Icon.Play />}</Button>
                  <span className="mono small">{fmtTime(t)} / {fmtTime(duration)}</span>
                  <input type="range" className="range" min={0} max={duration} step={0.05} value={Math.min(t, duration)} onChange={(ev) => seek(doc.start_sec + Number(ev.target.value))} aria-label="Seek" />
                  <button className="btn btn-ghost icon-btn" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute' : 'Mute'} title={muted ? 'Unmute' : 'Mute'}>
                    {muted || volume === 0 ? <Icon.VolumeOff /> : <Icon.Volume />}
                  </button>
                  <input type="range" className="range" style={{ width: 90, flex: 'none' }} min={0} max={1} step={0.05} value={muted ? 0 : volume}
                    onChange={(ev) => { setVolume(Number(ev.target.value)); setMuted(false); }} aria-label="Volume" />
                </div>
                <Timeline duration={project.duration_sec} start={doc.start_sec} end={doc.end_sec} current={doc.start_sec + t} segments={segments} onChange={onTrim} onSeek={seek} />
                <div className="faint small">Drag the handles to trim; captions are rebuilt from the transcript automatically. Grey bands are transcript sentences: align edges with them to avoid cutting words.</div>
              </>
            )}
          </div>

          <div className="card">
            <div className="tabs" role="tablist">
              {[['captions', 'Captions'], ['copy', 'Title, copy & hashtags'], ['export', `Export${exports.length ? ` (${exports.length})` : ''}`]].map(([k, l]) => (
                <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>
              ))}
            </div>

            {tab === 'captions' && (
              <div className="stack">
                <div className="row-between">
                  <span className="muted small">{doc.captions.length} caption lines. Click a time to jump, edit text inline, star a word to highlight it.</span>
                  {transcript && <Button size="sm" onClick={() => update((d) => ({ ...d, captions: rebuild(d, transcript) }))}><Icon.Refresh />Rebuild from transcript</Button>}
                </div>
                <div className="cue-list">
                  {doc.captions.map((c, i) => (
                    <div key={i} className={`cue ${i === activeCue ? 'active' : ''}`}>
                      <button className="btn btn-sm btn-ghost mono" onClick={() => seek(doc.start_sec + c.start)}>{fmtTimePrecise(c.start)}</button>
                      <input value={c.text} aria-label={`Caption ${i + 1}`} onChange={(ev) => update((d) => {
                        d.captions[i].text = ev.target.value;
                        delete d.captions[i].words; // manual text overrides word timings
                        return d;
                      }, `cue-${i}`)} />
                      <HighlightPicker cue={c} onChange={(h) => update((d) => { d.captions[i].highlights = h; return d; })} color={st.highlightColor} />
                    </div>
                  ))}
                  {doc.captions.length === 0 && <p className="muted small">No captions. Rebuild from the transcript, or turn captions off.</p>}
                </div>
              </div>
            )}

            {tab === 'copy' && (
              <div className="stack-lg">
                <div className="row-between">
                  <span className="muted small">Generated by AI. Everything is editable.</span>
                  <Button size="sm" onClick={regenerate} loading={aiBusy}><Icon.Wand />Regenerate with AI</Button>
                </div>
                {suggestion && (
                  <Notice kind="info" title={suggestion.isMock ? 'Suggestion (DEV MOCK heuristic)' : 'AI suggestion'}>
                    <div style={{ fontWeight: 600 }}>{suggestion.suggestion.title}</div>
                    <div>{suggestion.suggestion.description}</div>
                    <div className="tags" style={{ margin: '6px 0' }}>{suggestion.suggestion.hashtags.map((h) => <span key={h} className="tag">#{h}</span>)}</div>
                    <div className="row"><Button size="sm" variant="primary" onClick={() => { update((d) => ({ ...d, ...suggestion.suggestion, platform_copy: { ...d.platform_copy, ...suggestion.suggestion.platform_copy } })); setSuggestion(null); }}>Apply</Button><Button size="sm" variant="ghost" onClick={() => setSuggestion(null)}>Dismiss</Button></div>
                  </Notice>
                )}
                <div className="field"><label className="label">Description</label>
                  <textarea className="textarea" value={doc.description} maxLength={2000} onChange={(ev) => update((d) => ({ ...d, description: ev.target.value }), 'desc')} />
                </div>
                <div className="grid grid-2">
                  <div className="field"><label className="label">Hashtags (space separated)</label>
                    <input className="input" value={doc.hashtags.map((h) => `#${h}`).join(' ')} onChange={(ev) => update((d) => ({ ...d, hashtags: ev.target.value.split(/[\s,]+/).map((h) => h.replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '')).filter(Boolean).slice(0, 30) }), 'tags')} />
                  </div>
                  <div className="field"><label className="label">Call to action</label>
                    <input className="input" value={doc.cta} maxLength={300} onChange={(ev) => update((d) => ({ ...d, cta: ev.target.value }), 'cta')} />
                  </div>
                </div>
                <div className="row"><Button size="sm" onClick={() => copy(`${doc.title}\n\n${doc.description}\n\n${doc.cta}\n\n${doc.hashtags.map((h) => `#${h}`).join(' ')}`)}><Icon.Copy />Copy all</Button></div>
                <div className="divider" style={{ margin: 0 }} />
                <h3>Platform-specific captions</h3>
                {PLATFORMS.map(([pid, name]) => (
                  <div key={pid} className="field">
                    <div className="row-between" style={{ marginBottom: 6 }}>
                      <label className="label row" style={{ margin: 0 }}><PlatformBadge id={pid} size={18} />{name}</label>
                      <div className="row"><span className="faint small">{(doc.platform_copy[pid] || '').length} chars</span><button className="btn btn-sm btn-ghost" onClick={() => copy(doc.platform_copy[pid] || '')}><Icon.Copy />Copy</button></div>
                    </div>
                    <textarea className="textarea" style={{ minHeight: 64 }} value={doc.platform_copy[pid] || ''} maxLength={3000}
                      onChange={(ev) => update((d) => ({ ...d, platform_copy: { ...d.platform_copy, [pid]: ev.target.value } }), `pc-${pid}`)} />
                  </div>
                ))}
                {clip.thumbnail_url && (
                  <div className="row" style={{ alignItems: 'flex-start' }}>
                    <img src={clip.thumbnail_url} alt="Suggested thumbnail" style={{ width: 110, borderRadius: 8 }} />
                    <div className="stack"><strong>Suggested thumbnail</strong><span className="muted small">Frame picked from the clip's strongest moment.</span><a className="btn btn-sm" href={clip.thumbnail_url} download><Icon.Download />Download JPG</a></div>
                  </div>
                )}
              </div>
            )}

            {tab === 'export' && (
              <div className="stack-lg">
                <div className="grid grid-2">
                  <div><div className="label">Resolution</div>
                    <Seg value={exportOpts.resolution} onChange={(v) => setExportOpts({ ...exportOpts, resolution: v })}
                      options={[{ value: 720, label: '720p' }, { value: 1080, label: `1080p${limits.maxResolution < 1080 ? ' 🔒' : ''}` }]} />
                  </div>
                  <div><div className="label">Quality / bitrate</div>
                    <Seg value={exportOpts.quality} onChange={(v) => setExportOpts({ ...exportOpts, quality: v })} options={[{ value: 'high', label: 'High' }, { value: 'medium', label: 'Balanced' }, { value: 'low', label: 'Small' }]} />
                  </div>
                </div>
                {limits.maxResolution < exportOpts.resolution && <Notice kind="warning">Your plan exports up to {limits.maxResolution}p. <Link to="/app/billing" style={{ textDecoration: 'underline' }}>Upgrade</Link> for 1080p.</Notice>}
                {limits.watermark && <Notice kind="info">Free-plan exports include a small watermark.</Notice>}
                <div className="row">
                  <Button variant="primary" onClick={doExport} loading={exporting} disabled={limits.maxResolution < exportOpts.resolution}><Icon.Download />Export MP4 + SRT</Button>
                  <a className="btn" href={`${API_URL}/api/clips/${id}/srt`}><Icon.Text />Download SRT only</a>
                  <Link className="btn btn-ghost" to={`/app/publishing?clip=${id}`}><Icon.Send />Publish…</Link>
                </div>
                <div className="stack">
                  {exports.length === 0 && <p className="muted small">No exports yet.</p>}
                  {exports.map((x) => (
                    <div key={x.id} className="row-between card card-tight" style={{ background: 'var(--bg-2)' }}>
                      <div><div style={{ fontWeight: 600 }}>{x.resolution}p · {x.quality}</div><div className="faint small">{timeAgo(x.created_at)}{x.size_bytes ? ` · ${fmtBytes(x.size_bytes)}` : ''}{x.error ? ` · ${x.error}` : ''}</div></div>
                      {x.status === 'ready' ? (
                        <div className="row"><a className="btn btn-sm btn-primary" href={x.download_url}><Icon.Download />MP4</a>{x.srt_url && <a className="btn btn-sm" href={x.srt_url}>SRT</a>}</div>
                      ) : <StatusBadge status={x.status === 'queued' ? 'queued' : x.status} />}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {siblings.length > 1 && (
            <div className="card">
              <h3 style={{ marginBottom: 12 }}>Other clips from this video</h3>
              <div className="row wrap">
                {siblings.map((s) => (
                  <Link key={s.id} to={`/app/clips/${s.id}`} className={`btn btn-sm ${s.id === id ? 'btn-primary' : ''}`}>
                    <span className={`score ${scoreClass(s.score)}`} style={{ background: 'transparent', padding: 0 }}>{s.score}</span>
                    <span style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.title}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ───────── Right panel: Edit & Customize ───────── */}
        <aside className="card editor-panel" aria-label="Edit and customize">
          <h3>Edit & Customize</h3>

          <div className="panel-section">
            <div className="label">Aspect ratio</div>
            <div className="aspect-opts">
              {[['9:16', 12, 20], ['1:1', 16, 16], ['4:5', 14, 17], ['16:9', 22, 13]].map(([a, w, h]) => (
                <button key={a} className={`aspect-opt ${e.aspect === a ? 'on' : ''}`} onClick={() => setEdit('aspect', a)} aria-pressed={e.aspect === a}>
                  <i style={{ width: w, height: h }} />{a}
                </button>
              ))}
            </div>
          </div>

          <div className="panel-section stack">
            <div className="row-between"><span className="label" style={{ margin: 0 }}>Crop & framing</span>
              <button className="btn btn-sm btn-ghost" onClick={() => setEdit('crop', { mode: 'center', x: 0.5, y: 0.5, zoom: 1 })}>Reset</button></div>
            <RangeRow label="Horizontal focus" value={e.crop.x} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setEdit('crop.x', v, 'crop-x')} />
            <RangeRow label="Vertical focus" value={e.crop.y} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setEdit('crop.y', v, 'crop-y')} />
            <RangeRow label="Zoom" value={e.crop.zoom} min={1} max={2.5} step={0.05} fmt={(v) => `${v.toFixed(2)}×`} onChange={(v) => setEdit('crop.zoom', v, 'crop-z')} />
            <p className="faint small">Automatic face tracking is not yet enabled on this server; set the focus point manually to keep the speaker in frame.</p>
          </div>

          <div className="panel-section stack">
            <div className="row-between"><span className="label" style={{ margin: 0 }}>Subtitles</span><Switch checked={e.captions.enabled} onChange={(v) => setEdit('captions.enabled', v)} label="Subtitles" /></div>
            {e.captions.enabled && (
              <>
                <div className="tpl-grid">
                  {Object.entries(CAPTION_TEMPLATES).map(([k, tp]) => (
                    <button key={k} className={`tpl ${e.captions.template === k ? 'on' : ''}`} onClick={() => update((d) => {
                      d.edits.captions = { enabled: true, template: k, position: d.edits.captions.position, maxWords: d.edits.captions.maxWords };
                      return d;
                    })} style={{ fontFamily: tp.font, color: tp.color, textTransform: tp.uppercase ? 'uppercase' : 'none' }}>
                      {tp.label} <span style={{ color: tp.highlightColor }}>now</span>
                    </button>
                  ))}
                </div>
                <div className="label" style={{ marginTop: 6 }}>Position</div>
                <Seg value={e.captions.position} onChange={(v) => setEdit('captions.position', v)} options={[{ value: 'top', label: 'Top' }, { value: 'middle', label: 'Middle' }, { value: 'bottom', label: 'Bottom' }]} />
                <div className="label" style={{ marginTop: 6 }}>Font</div>
                <select className="select" value={st.font} onChange={(ev) => setEdit('captions.font', ev.target.value)}>{FONTS.map((f) => <option key={f} style={{ fontFamily: f }}>{f}</option>)}</select>
                <RangeRow label="Size" value={st.size} min={30} max={120} step={1} fmt={(v) => `${v}px`} onChange={(v) => setEdit('captions.size', v, 'cap-size')} />
                <RangeRow label="Outline" value={st.outline} min={0} max={10} step={1} fmt={(v) => v} onChange={(v) => setEdit('captions.outline', v, 'cap-ol')} />
                <RangeRow label="Words per line" value={e.captions.maxWords} min={1} max={8} step={1} fmt={(v) => v} onChange={(v) => setEdit('captions.maxWords', v, 'cap-mw')} />
                <div className="grid grid-2" style={{ gap: 10 }}>
                  <ColorRow label="Text" value={st.color} onChange={(v) => setEdit('captions.color', v, 'cap-c')} />
                  <ColorRow label="Highlight" value={st.highlightColor} onChange={(v) => setEdit('captions.highlightColor', v, 'cap-h')} />
                </div>
                <label className="row small muted"><Switch checked={st.uppercase} onChange={(v) => setEdit('captions.uppercase', v)} label="Uppercase" />Uppercase</label>
              </>
            )}
          </div>

          <div className="panel-section stack">
            <span className="label" style={{ margin: 0 }}>Audio</span>
            <label className="row-between small"><span>Enhance (high-pass cleanup)</span><Switch checked={e.audio.enhance} onChange={(v) => setEdit('audio.enhance', v)} label="Enhance" /></label>
            <label className="row-between small"><span>Noise reduction</span><Switch checked={e.audio.denoise} onChange={(v) => setEdit('audio.denoise', v)} label="Noise reduction" /></label>
            <label className="row-between small"><span>Loudness leveling (−14 LUFS)</span><Switch checked={e.audio.normalize} onChange={(v) => setEdit('audio.normalize', v)} label="Leveling" /></label>
            <p className="faint small">Background music: upload support is on the roadmap; the render pipeline already mixes a music track when one is attached.</p>
          </div>

          <div className="panel-section stack">
            <div className="row-between"><span className="label" style={{ margin: 0 }}>Brand kit</span>
              {brandKit && <button className="btn btn-sm" onClick={applyBrandKit}>Apply my brand kit</button>}</div>
            <input className="input" placeholder="Watermark text (e.g. @yourhandle)" maxLength={40} value={e.branding.watermarkText} onChange={(ev) => setEdit('branding.watermarkText', ev.target.value, 'wm')} />
            <select className="select" value={e.branding.watermarkPosition} onChange={(ev) => setEdit('branding.watermarkPosition', ev.target.value)} aria-label="Watermark position">
              <option value="top-right">Top right</option><option value="top-left">Top left</option><option value="bottom-right">Bottom right</option><option value="bottom-left">Bottom left</option>
            </select>
            <input className="input" placeholder="Intro title card (optional)" maxLength={80} value={e.intro.text} onChange={(ev) => setEdit('intro.text', ev.target.value, 'intro')} />
            <input className="input" placeholder="Outro card, e.g. Follow for more (optional)" maxLength={80} value={e.outro.text} onChange={(ev) => setEdit('outro.text', ev.target.value, 'outro')} />
            {!brandKit && <Link to="/app/settings" className="faint small">Set up a brand kit in Settings →</Link>}
          </div>

          <div className="panel-section stack">
            <span className="label" style={{ margin: 0 }}>Transitions</span>
            <Seg value={e.transition} onChange={(v) => setEdit('transition', v)} options={[{ value: 'fade', label: 'Fade in/out' }, { value: 'none', label: 'None' }]} />
          </div>

          <div className="panel-section">
            <Button variant="primary" block size="lg" onClick={() => { setTab('export'); doExport(); }} loading={exporting}><Icon.Sparkles />Export</Button>
          </div>
        </aside>
      </div>
    </div>
  );
}

function rebuild(d, transcript, maxWords) {
  const highlight = [...new Set(d.captions.flatMap((c) => c.highlights || []))];
  return buildCaptionCues(transcript.segments, d.start_sec, d.end_sec, { maxWords: maxWords ?? d.edits.captions.maxWords ?? 4, highlight });
}

function RangeRow({ label, value, min, max, step, fmt, onChange }) {
  return (
    <div>
      <div className="row-between small" style={{ marginBottom: 4 }}><span className="muted">{label}</span><span className="mono">{fmt(value)}</span></div>
      <input type="range" className="range" min={min} max={max} step={step} value={value} onChange={(ev) => onChange(Number(ev.target.value))} aria-label={label} />
    </div>
  );
}

function ColorRow({ label, value, onChange }) {
  return (
    <label className="row small" style={{ gap: 8 }}>
      <input type="color" value={value} onChange={(ev) => onChange(ev.target.value.toUpperCase())} style={{ width: 34, height: 30, border: 0, background: 'none', padding: 0, cursor: 'pointer' }} aria-label={`${label} color`} />
      <span className="muted">{label}</span>
    </label>
  );
}

function HighlightPicker({ cue, onChange, color }) {
  const words = cue.text.split(/\s+/).filter(Boolean);
  const hl = new Set((cue.highlights || []).map((w) => w.toLowerCase()));
  return (
    <div className="row" style={{ gap: 2 }} title="Highlight words">
      {words.slice(0, 6).map((w, i) => {
        const on = hl.has(w.toLowerCase());
        return (
          <button key={i} className="btn btn-sm btn-ghost" style={{ height: 22, padding: '0 5px', fontSize: 11, color: on ? color : 'var(--text-3)' }}
            onClick={() => onChange(on ? (cue.highlights || []).filter((x) => x.toLowerCase() !== w.toLowerCase()) : [...(cue.highlights || []), w])}
            aria-pressed={on} aria-label={`Highlight ${w}`}>
            {on ? '★' : '☆'}{w.length > 8 ? `${w.slice(0, 7)}…` : w}
          </button>
        );
      })}
    </div>
  );
}
