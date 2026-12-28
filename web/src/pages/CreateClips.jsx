import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, uploadWithProgress } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useApi } from '../lib/hooks.js';
import { Icon } from '../components/Icons.jsx';
import { Button, Field, Notice, Progress, Seg, Switch, useToast } from '../components/ui.jsx';
import { CAPTION_TEMPLATES } from '../lib/captionTemplates.js';
import { fmtTime } from '../lib/format.js';

export default function CreateClips() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const { config } = useAuth();
  const { data: folderData } = useApi('/folders');
  const [mode, setMode] = useState('url');
  const [url, setUrl] = useState(params.get('url') || '');
  const [preview, setPreview] = useState(null);
  const [previewErr, setPreviewErr] = useState('');
  const [checking, setChecking] = useState(false);
  const [file, setFile] = useState(null);
  const [drag, setDrag] = useState(false);
  const [uploadPct, setUploadPct] = useState(null);
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [folderId, setFolderId] = useState('');
  const [settings, setSettings] = useState({ clipDuration: 45, clipCount: 6, aspect: '9:16', captions: true, captionTemplate: 'modern', language: 'auto' });
  const fileInput = useRef();
  const set = (k, v) => setSettings((s) => ({ ...s, [k]: v }));

  // Validate & fetch metadata as the user types (debounced).
  useEffect(() => {
    setPreview(null);
    setPreviewErr('');
    if (mode !== 'url' || !url.trim()) return undefined;
    const t = setTimeout(async () => {
      setChecking(true);
      try {
        setPreview(await api.post('/projects/preview-url', { url: url.trim() }));
      } catch (e) {
        setPreviewErr(e.message);
      } finally {
        setChecking(false);
      }
    }, 600);
    return () => clearTimeout(t);
  }, [url, mode]);

  const pickFile = (f) => {
    if (!f) return;
    if (!/\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(f.name)) return toast('Choose a video file (mp4, mov, webm, mkv, avi).', 'error');
    if (config?.maxUploadMb && f.size > config.maxUploadMb * 1024 * 1024) return toast(`File is larger than ${config.maxUploadMb} MB.`, 'error');
    setFile(f);
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!rights) return setError('Please confirm you have the rights to use this video.');
    setBusy(true);
    try {
      let project;
      if (mode === 'url') {
        ({ project } = await api.post('/projects/import', { url: url.trim(), rightsConfirmed: true, settings, folderId: folderId || null }));
      } else {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('rightsConfirmed', 'true');
        fd.append('settings', JSON.stringify(settings));
        if (folderId) fd.append('folderId', folderId);
        setUploadPct(0);
        ({ project } = await uploadWithProgress('/projects/upload', fd, setUploadPct));
      }
      toast('Processing started. You can leave this page; we will keep working.', 'success');
      nav(`/app/projects/${project.id}`);
    } catch (err) {
      setError(err.details?.[0]?.message || err.message);
      setUploadPct(null);
    } finally {
      setBusy(false);
    }
  };

  const canSubmit = rights && !busy && (mode === 'url' ? preview?.ingestible : !!file);

  return (
    <div className="page" style={{ maxWidth: 980 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Repurpose one video. <span className="grad-text">Publish everywhere.</span></h1>
          <p className="page-sub">Paste a link or upload a file. We transcribe it, find the best moments and turn them into captioned shorts.</p>
        </div>
      </div>

      <form className="stack-lg" onSubmit={submit}>
        <div className="card stack-lg">
          <Seg value={mode} onChange={setMode} ariaLabel="Source" options={[{ value: 'url', label: 'Paste a link' }, { value: 'upload', label: 'Upload a file' }]} />

          {mode === 'url' ? (
            <div className="stack">
              <div className="row">
                <div style={{ position: 'relative', flex: 1 }}>
                  <Icon.Link style={{ position: 'absolute', left: 14, top: 16, width: 18, height: 18, color: 'var(--text-3)' }} />
                  <input className="input input-lg" style={{ paddingLeft: 42 }} placeholder="https://youtube.com/watch?v=…" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Video URL" autoFocus />
                </div>
              </div>
              <div className="faint small">Supported: YouTube, Vimeo, and direct links to .mp4/.mov/.webm files. Private, members-only and DRM-protected videos are not supported.</div>
              {checking && <div className="row muted small"><span className="spinner" style={{ width: 14, height: 14 }} />Checking link…</div>}
              {previewErr && <Notice kind="danger">{previewErr}</Notice>}
              {preview && (
                <div className="row card card-tight" style={{ background: 'var(--bg-2)', alignItems: 'flex-start', gap: 14 }}>
                  {preview.metadata.thumbnail
                    ? <img src={preview.metadata.thumbnail} alt="" style={{ width: 160, aspectRatio: '16/9', objectFit: 'cover', borderRadius: 8 }} referrerPolicy="no-referrer" />
                    : <div className="skeleton" style={{ width: 160, aspectRatio: '16/9' }} />}
                  <div className="stack" style={{ gap: 4, minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{preview.metadata.title}</div>
                    <div className="muted small">{preview.metadata.creator}{preview.metadata.duration ? ` · ${fmtTime(preview.metadata.duration)}` : ''}</div>
                    <div className="row"><span className="badge badge-info">{preview.source.platform}</span>{preview.ingestible ? <span className="badge badge-success">Ready to import</span> : <span className="badge badge-danger">Not importable</span>}</div>
                  </div>
                </div>
              )}
              {preview?.notice && <Notice kind={preview.ingestible ? 'warning' : 'danger'}>{preview.notice}</Notice>}
            </div>
          ) : (
            <div
              className={`dropzone ${drag ? 'drag' : ''}`}
              onClick={() => fileInput.current.click()}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); pickFile(e.dataTransfer.files[0]); }}
              role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && fileInput.current.click()}
            >
              <input ref={fileInput} type="file" accept="video/*,.mkv" hidden onChange={(e) => pickFile(e.target.files[0])} />
              <Icon.Upload style={{ width: 36, height: 36, margin: '0 auto 10px', color: 'var(--text-3)' }} />
              {file ? (
                <><div style={{ fontWeight: 600 }}>{file.name}</div><div className="muted small">{(file.size / 1024 / 1024).toFixed(1)} MB · click to change</div></>
              ) : (
                <><div style={{ fontWeight: 600 }}>Drop a video here or click to browse</div><div className="muted small">MP4, MOV, WEBM, MKV or AVI{config?.maxUploadMb ? ` · up to ${config.maxUploadMb} MB` : ''}</div></>
              )}
              {uploadPct !== null && <div style={{ marginTop: 14 }}><Progress value={uploadPct * 100} /><div className="small muted" style={{ marginTop: 6 }}>Uploading {Math.round(uploadPct * 100)}%</div></div>}
            </div>
          )}
        </div>

        <div className="card">
          <h3 style={{ marginBottom: 16 }}>Clip settings</h3>
          <div className="grid grid-2" style={{ gap: 20 }}>
            <Field label="Target clip length"><Seg value={settings.clipDuration} onChange={(v) => set('clipDuration', v)} options={[30, 45, 60, 90].map((v) => ({ value: v, label: `${v}s` }))} /></Field>
            <Field label={`Number of clips: ${settings.clipCount}`}><input type="range" className="range" min={1} max={20} value={settings.clipCount} onChange={(e) => set('clipCount', Number(e.target.value))} /></Field>
            <Field label="Aspect ratio"><Seg value={settings.aspect} onChange={(v) => set('aspect', v)} options={['9:16', '1:1', '4:5', '16:9']} /></Field>
            <Field label="Language">
              <select className="select" value={settings.language} onChange={(e) => set('language', e.target.value)}>
                <option value="auto">Auto-detect</option>
                {[['en', 'English'], ['es', 'Spanish'], ['pt', 'Portuguese'], ['fr', 'French'], ['de', 'German'], ['it', 'Italian'], ['nl', 'Dutch'], ['sw', 'Swahili'], ['rw', 'Kinyarwanda'], ['ar', 'Arabic'], ['hi', 'Hindi'], ['ja', 'Japanese'], ['zh', 'Chinese']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <Field label="Captions">
              <div className="row"><Switch checked={settings.captions} onChange={(v) => set('captions', v)} label="Captions" /><span className="muted small">Animated, word-synced captions</span></div>
            </Field>
            <Field label="Caption style">
              <select className="select" value={settings.captionTemplate} onChange={(e) => set('captionTemplate', e.target.value)} disabled={!settings.captions}>
                {Object.entries(CAPTION_TEMPLATES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
              </select>
            </Field>
            {folderData?.folders?.length > 0 && (
              <Field label="Folder">
                <select className="select" value={folderId} onChange={(e) => setFolderId(e.target.value)}>
                  <option value="">No folder</option>
                  {folderData.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </Field>
            )}
          </div>
        </div>

        <div className="card stack">
          <label className="checkbox">
            <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />
            <span>I own this video or have permission from the rights holder to process, edit and redistribute it. I understand that processing content without permission may violate copyright law and the source platform's terms.</span>
          </label>
          {error && <Notice kind="danger">{error}</Notice>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button variant="primary" size="lg" type="submit" loading={busy} disabled={!canSubmit}><Icon.Sparkles />Create clips</Button>
          </div>
        </div>
      </form>
    </div>
  );
}
