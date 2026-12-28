import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useApi } from '../lib/hooks.js';
import { Button, Field, Loading, Modal, Notice, Switch, useToast } from '../components/ui.jsx';
import { CAPTION_TEMPLATES } from '../lib/captionTemplates.js';
import { timeAgo } from '../lib/format.js';

export default function Settings() {
  const toast = useToast();
  const nav = useNavigate();
  const { setUser } = useAuth();
  const { data, reload } = useApi('/me');
  const [name, setName] = useState('');
  const [brand, setBrand] = useState({});
  const [prefs, setPrefs] = useState({});
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const [del, setDel] = useState(null);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    if (!data) return;
    setName(data.user.name);
    setBrand(data.user.preferences?.brandKit || {});
    setPrefs({ emailNotifications: data.user.preferences?.emailNotifications ?? true });
  }, [data]);

  if (!data) return <Loading />;
  const u = data.user;

  const run = async (key, fn, ok) => {
    setBusy(key);
    try {
      await fn();
      if (ok) toast(ok, 'success');
    } catch (e) {
      toast(e.details?.[0]?.message || e.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const saveProfile = () => run('profile', async () => {
    const r = await api.patch('/me', { name, preferences: { emailNotifications: prefs.emailNotifications } });
    setUser((x) => ({ ...x, name: r.user.name }));
  }, 'Profile saved');
  const saveBrand = () => run('brand', () => api.patch('/me', { preferences: { brandKit: brand } }), 'Brand kit saved');
  const changePw = () => run('pw', async () => {
    await api.post('/auth/change-password', pw);
    setPw({ currentPassword: '', newPassword: '' });
    reload();
  }, 'Password updated. Other sessions were signed out.');
  const revoke = (s) => run('s', async () => { await api.del(`/me/sessions/${s.id}`); reload(); });
  const deleteAccount = () => run('del', async () => {
    await api.del('/me', del);
    setUser(null);
    nav('/');
  });

  return (
    <div className="page" style={{ maxWidth: 900 }}>
      <div className="page-header"><div><h1 className="page-title">Settings</h1><p className="page-sub">Profile, brand kit and security.</p></div></div>
      <div className="stack-lg">
        <div className="card stack">
          <h3>Profile</h3>
          <div className="grid grid-2">
            <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} /></Field>
            <Field label="Email"><input className="input" value={u.email} disabled /></Field>
          </div>
          <label className="row small"><Switch checked={prefs.emailNotifications} onChange={(v) => setPrefs({ ...prefs, emailNotifications: v })} label="Email notifications" /> Email me when my clips are ready</label>
          <div><Button variant="primary" onClick={saveProfile} loading={busy === 'profile'}>Save profile</Button></div>
        </div>

        <div className="card stack">
          <h3>Brand kit</h3>
          <p className="muted small">Saved defaults you can apply to any clip in the editor with one click.</p>
          <div className="grid grid-2">
            <Field label="Watermark text"><input className="input" placeholder="@yourhandle" maxLength={40} value={brand.watermarkText || ''} onChange={(e) => setBrand({ ...brand, watermarkText: e.target.value })} /></Field>
            <Field label="Watermark position">
              <select className="select" value={brand.watermarkPosition || 'top-right'} onChange={(e) => setBrand({ ...brand, watermarkPosition: e.target.value })}>
                <option value="top-right">Top right</option><option value="top-left">Top left</option><option value="bottom-right">Bottom right</option><option value="bottom-left">Bottom left</option>
              </select>
            </Field>
            <Field label="Caption style">
              <select className="select" value={brand.captionTemplate || 'modern'} onChange={(e) => setBrand({ ...brand, captionTemplate: e.target.value })}>
                {Object.entries(CAPTION_TEMPLATES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
              </select>
            </Field>
            <Field label="Brand / highlight color">
              <div className="row"><input type="color" value={brand.primaryColor || '#7C5CFF'} onChange={(e) => setBrand({ ...brand, primaryColor: e.target.value.toUpperCase() })} style={{ width: 44, height: 38, border: 0, background: 'none' }} aria-label="Brand color" /><span className="mono small">{brand.primaryColor || '#7C5CFF'}</span></div>
            </Field>
            <Field label="Intro card text"><input className="input" maxLength={80} value={brand.introText || ''} onChange={(e) => setBrand({ ...brand, introText: e.target.value })} /></Field>
            <Field label="Outro card text"><input className="input" maxLength={80} placeholder="Follow for more" value={brand.outroText || ''} onChange={(e) => setBrand({ ...brand, outroText: e.target.value })} /></Field>
          </div>
          <div><Button variant="primary" onClick={saveBrand} loading={busy === 'brand'}>Save brand kit</Button></div>
        </div>

        <div className="card stack">
          <h3>{u.hasPassword ? 'Change password' : 'Set a password'}</h3>
          {u.googleLinked && <p className="muted small">Your account is linked to Google sign-in.</p>}
          <div className="grid grid-2">
            {u.hasPassword && <Field label="Current password"><input className="input" type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>}
            <Field label="New password" hint="At least 8 characters, with a letter and a number."><input className="input" type="password" autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field>
          </div>
          <div><Button onClick={changePw} loading={busy === 'pw'} disabled={!pw.newPassword}>Update password</Button></div>
        </div>

        <div className="card stack">
          <h3>Active sessions</h3>
          {data.sessions.map((s) => (
            <div key={s.id} className="row-between small">
              <div><div>{(s.user_agent || 'Unknown device').slice(0, 80)}</div><div className="faint">{s.ip} · last active {timeAgo(s.last_seen_at)}</div></div>
              {s.current ? <span className="badge badge-success">This device</span> : <Button size="sm" variant="ghost" onClick={() => revoke(s)}>Sign out</Button>}
            </div>
          ))}
        </div>

        <div className="card stack" style={{ borderColor: 'rgba(248,113,113,.35)' }}>
          <h3>Delete account</h3>
          <p className="muted small">Permanently deletes your account, projects, clips, exports and files. This cannot be undone.</p>
          <div><Button variant="danger" onClick={() => setDel({ password: '', confirm: '' })}>Delete my account</Button></div>
        </div>
      </div>

      <Modal open={!!del} onClose={() => setDel(null)} title="Delete account permanently?"
        footer={<><Button variant="ghost" onClick={() => setDel(null)}>Cancel</Button><Button variant="danger" loading={busy === 'del'} disabled={del?.confirm !== 'DELETE'} onClick={deleteAccount}>Delete forever</Button></>}>
        {del && (
          <div className="stack">
            <Notice kind="danger">All of your data and files will be erased immediately.</Notice>
            {u.hasPassword && <Field label="Password"><input className="input" type="password" value={del.password} onChange={(e) => setDel({ ...del, password: e.target.value })} /></Field>}
            <Field label='Type "DELETE" to confirm'><input className="input" value={del.confirm} onChange={(e) => setDel({ ...del, confirm: e.target.value })} /></Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
