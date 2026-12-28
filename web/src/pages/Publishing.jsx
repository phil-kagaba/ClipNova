import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useApi } from '../lib/hooks.js';
import { Icon, PlatformBadge } from '../components/Icons.jsx';
import { Button, Empty, Field, Loading, Modal, Notice, Seg, StatusBadge, useToast } from '../components/ui.jsx';
import { copyText, fmtDate } from '../lib/format.js';

export default function Publishing() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const { data, reload } = useApi('/social/platforms');
  const { data: pubs, reload: reloadPubs } = useApi('/social/publications', { poll: 5000, pollWhile: (d) => d?.publications?.some((p) => ['pending', 'publishing'].includes(p.status)) });
  const [composer, setComposer] = useState(null);
  const [manualResult, setManualResult] = useState(null);

  useEffect(() => {
    if (params.get('connected')) toast(`${params.get('connected')} account connected`, 'success');
    if (params.get('error')) toast(`Connection failed: ${params.get('error')}`, 'error');
    if (params.get('clip')) setComposer({ clipId: params.get('clip') });
    if (params.get('connected') || params.get('error')) setParams({}, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const connect = async () => {
    try {
      const { url } = await api.get('/social/youtube/connect');
      window.location.href = url;
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const disconnect = async (a) => {
    await api.del(`/social/accounts/${a.id}`);
    reload();
  };
  const markPosted = async (p) => {
    const url = window.prompt('Paste the link to the published post (optional):') || undefined;
    try {
      await api.post(`/social/publications/${p.id}/mark-posted`, url ? { url } : {});
      reloadPubs();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const cancel = async (p) => {
    try {
      await api.post(`/social/publications/${p.id}/cancel`);
      reloadPubs();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  if (!data) return <Loading />;
  const yt = data.platforms.find((p) => p.id === 'youtube');

  return (
    <div className="page">
      <div className="page-header">
        <div><h1 className="page-title">Social Publishing</h1><p className="page-sub">Publish through official platform APIs, or download and upload manually with ready-made captions.</p></div>
        <Button variant="primary" onClick={() => setComposer({})}><Icon.Send />New post</Button>
      </div>

      <div className="grid grid-3" style={{ marginBottom: 24 }}>
        {data.platforms.map((p) => {
          const accounts = data.accounts.filter((a) => a.platform === p.id);
          return (
            <div key={p.id} className="card stack">
              <div className="row-between">
                <div className="row"><PlatformBadge id={p.id} size={28} /><strong>{p.name}</strong></div>
                {p.mode === 'api' ? <span className="badge badge-success">Direct API</span> : <span className="badge">Manual upload</span>}
              </div>
              <p className="muted small">{p.note}</p>
              {p.id === 'youtube' && p.mode === 'api' && (
                <>
                  {accounts.map((a) => (
                    <div key={a.id} className="row-between small"><span>✓ {a.display_name}</span><button className="btn btn-sm btn-ghost" onClick={() => disconnect(a)}>Disconnect</button></div>
                  ))}
                  {data.publishingEnabled
                    ? <Button size="sm" onClick={connect}><Icon.Link />{accounts.length ? 'Connect another channel' : 'Connect YouTube'}</Button>
                    : <Link to="/app/billing" className="btn btn-sm">Upgrade to publish directly</Link>}
                </>
              )}
              {p.id === 'youtube' && p.mode !== 'api' && <p className="faint small">Server operator: set YOUTUBE_CLIENT_ID / SECRET to enable direct YouTube uploads.</p>}
            </div>
          );
        })}
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 14 }}>Publishing history</h3>
        {!pubs ? <Loading /> : pubs.publications.length === 0 ? <Empty icon={Icon.Send} title="Nothing published yet">Open a clip and choose Publish, or click New post.</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Clip</th><th>Platform</th><th>Mode</th><th>Scheduled</th><th>Status</th><th /></tr></thead>
              <tbody>
                {pubs.publications.map((p) => (
                  <tr key={p.id}>
                    <td><Link to={`/app/clips/${p.clip_id}`} style={{ fontWeight: 600 }}>{p.clip_title}</Link>{p.error && <div className="small" style={{ color: 'var(--danger)' }}>{p.error}</div>}</td>
                    <td><div className="row"><PlatformBadge id={p.platform} />{p.account_name && <span className="small muted">{p.account_name}</span>}</div></td>
                    <td>{p.mode === 'api' ? 'API' : 'Manual'}</td>
                    <td className="muted">{p.scheduled_at ? fmtDate(p.scheduled_at, true) : '—'}</td>
                    <td><StatusBadge status={p.status} /></td>
                    <td>
                      <div className="row" style={{ justifyContent: 'flex-end' }}>
                        {p.external_url && <a className="btn btn-sm" href={p.external_url} target="_blank" rel="noreferrer noopener">View ↗</a>}
                        {p.status === 'manual_pending' && p.download_url && <a className="btn btn-sm" href={p.download_url}><Icon.Download /></a>}
                        {p.status === 'manual_pending' && <button className="btn btn-sm" onClick={() => markPosted(p)}>Mark posted</button>}
                        {['pending', 'manual_pending'].includes(p.status) && <button className="btn btn-sm btn-ghost" onClick={() => cancel(p)}>Cancel</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {composer && (
        <Composer initial={composer} platforms={data.platforms} accounts={data.accounts} publishingEnabled={data.publishingEnabled} ytApi={yt?.mode === 'api'}
          onClose={() => setComposer(null)}
          onDone={(r) => { setComposer(null); reloadPubs(); if (r.manual) setManualResult(r); else toast('Publishing started', 'success'); }} />
      )}

      <Modal open={!!manualResult} onClose={() => setManualResult(null)} title="Ready for manual upload"
        footer={<Button variant="primary" onClick={() => setManualResult(null)}>Done</Button>}>
        {manualResult && (
          <div className="stack">
            <Notice kind="info">{manualResult.note}</Notice>
            <p className="muted small">1. Download the clip from the history table (or export it in 1080p from the editor).<br />2. Copy the caption below.<br />3. Upload on the platform, then click <b>Mark posted</b>.</p>
            <textarea className="textarea" readOnly value={manualResult.publication.description || ''} />
            <div className="row">
              <Button size="sm" onClick={async () => toast((await copyText(manualResult.publication.description || '')) ? 'Copied' : 'Copy failed')}><Icon.Copy />Copy caption</Button>
              <a className="btn btn-sm" href={manualResult.uploadUrl} target="_blank" rel="noreferrer noopener">Open upload page ↗</a>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function Composer({ initial, platforms, accounts, publishingEnabled, ytApi, onClose, onDone }) {
  const toast = useToast();
  const { data: clipsData } = useApi('/clips?limit=100&sort=recent');
  const [form, setForm] = useState({ clipId: initial.clipId || '', platform: 'youtube', socialAccountId: '', title: '', description: '', privacy: 'public', when: 'now', scheduledAt: '' });
  const [busy, setBusy] = useState(false);
  const clip = clipsData?.clips.find((c) => c.id === form.clipId);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const ytAccounts = accounts.filter((a) => a.platform === 'youtube');
  const useApiMode = form.platform === 'youtube' && ytApi && publishingEnabled && ytAccounts.length > 0;

  useEffect(() => {
    if (clip) setForm((f) => ({ ...f, title: clip.title, description: clip.platform_copy?.[f.platform] || `${clip.description}\n\n${clip.hashtags.map((h) => `#${h}`).join(' ')}` }));
  }, [clip?.id, form.platform]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (useApiMode && !form.socialAccountId) set('socialAccountId', ytAccounts[0].id);
  }, [useApiMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    setBusy(true);
    try {
      const body = { clipId: form.clipId, platform: form.platform, title: form.title, description: form.description, privacy: form.privacy };
      if (useApiMode) body.socialAccountId = form.socialAccountId;
      if (form.when === 'later' && form.scheduledAt) body.scheduledAt = new Date(form.scheduledAt).toISOString();
      onDone(await api.post('/social/publications', body));
    } catch (e) {
      toast(e.details?.[0]?.message || e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="New post" wide
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!form.clipId} onClick={submit}>{useApiMode ? (form.when === 'later' ? 'Schedule upload' : 'Publish now') : 'Prepare manual upload'}</Button></>}>
      <div className="stack-lg">
        <Field label="Clip">
          <select className="select" value={form.clipId} onChange={(e) => set('clipId', e.target.value)}>
            <option value="">Choose a clip…</option>
            {clipsData?.clips.map((c) => <option key={c.id} value={c.id}>{c.title} ({c.project_name})</option>)}
          </select>
        </Field>
        <Field label="Platform">
          <div className="row wrap">
            {platforms.map((p) => (
              <button key={p.id} type="button" className={`btn btn-sm ${form.platform === p.id ? 'btn-primary' : ''}`} onClick={() => set('platform', p.id)}><PlatformBadge id={p.id} size={16} />{p.name}</button>
            ))}
          </div>
        </Field>
        {useApiMode ? (
          <Field label="YouTube channel">
            <select className="select" value={form.socialAccountId} onChange={(e) => set('socialAccountId', e.target.value)}>{ytAccounts.map((a) => <option key={a.id} value={a.id}>{a.display_name}</option>)}</select>
          </Field>
        ) : (
          <Notice kind="info">{platforms.find((p) => p.id === form.platform)?.note} {form.platform === 'youtube' && ytApi && !ytAccounts.length && 'Connect a YouTube channel to publish directly.'}</Notice>
        )}
        {form.platform === 'youtube' && <Field label="Title"><input className="input" maxLength={100} value={form.title} onChange={(e) => set('title', e.target.value)} /></Field>}
        <Field label="Caption / description"><textarea className="textarea" value={form.description} onChange={(e) => set('description', e.target.value)} /></Field>
        {useApiMode && (
          <div className="grid grid-2">
            <Field label="Visibility"><Seg value={form.privacy} onChange={(v) => set('privacy', v)} options={['public', 'unlisted', 'private']} /></Field>
            <Field label="When">
              <Seg value={form.when} onChange={(v) => set('when', v)} options={[{ value: 'now', label: 'Now' }, { value: 'later', label: 'Schedule' }]} />
              {form.when === 'later' && <input type="datetime-local" className="input" style={{ marginTop: 8 }} value={form.scheduledAt} onChange={(e) => set('scheduledAt', e.target.value)} min={new Date().toISOString().slice(0, 16)} />}
            </Field>
          </div>
        )}
        {useApiMode && form.when === 'later' && <p className="faint small">Scheduled posts are uploaded right away as private and YouTube makes them public at the chosen time.</p>}
      </div>
    </Modal>
  );
}
