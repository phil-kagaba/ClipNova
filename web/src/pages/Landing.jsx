import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Brand } from '../components/AppLayout.jsx';
import { Icon, PlatformBadge } from '../components/Icons.jsx';
import { fmtMoney } from '../lib/format.js';

const FEATURES = [
  [Icon.Sparkles, 'AI moment detection', 'Reads the whole transcript and finds hooks, stories and punchlines that stand on their own, ranked by an engagement score.'],
  [Icon.Text, 'Animated captions', 'Word-synced captions with keyword highlights and five templates. Edit every word and preview in real time.'],
  [Icon.Crop, 'Smart vertical crop', 'Reframe to 9:16, 1:1, 4:5 or 16:9 with an adjustable focus point and zoom to keep the speaker in frame.'],
  [Icon.Volume, 'Studio audio', 'Noise reduction, high-pass cleanup and loudness normalisation to −14 LUFS, the level social apps expect.'],
  [Icon.Hash, 'Titles & hashtags', 'Every clip gets a title, description, hashtags, call to action and platform-specific copy you can edit.'],
  [Icon.Send, 'Export & publish', 'Download MP4 + SRT in 720p or 1080p, or publish straight to YouTube through the official API.'],
];

const DEMOS = [
  { cap: ['Build once.', 'Share', 'everywhere.'], hl: 2, score: 94, title: 'The 3-step repurposing system' },
  { cap: ['The biggest', 'MISTAKE', 'creators make'], hl: 1, score: 88, title: 'Why one upload is not enough' },
  { cap: ['Most people', 'watch on', 'MUTE'], hl: 2, score: 81, title: 'Captions are not optional' },
  { cap: ['5K to', '100K', 'in six months'], hl: 1, score: 77, title: 'What changed our growth' },
];

const FAQ = [
  ['Which links can I paste?', 'YouTube and Vimeo links (processed through an authorized ingestion provider configured by the operator), direct links to video files, or upload a file from your computer. Private, DRM-protected or access-restricted videos are not supported.'],
  ['Do I need permission to use a video?', 'Yes. Only process videos you own or have the rights to repurpose and redistribute. You confirm this for every import.'],
  ['Which platforms can I publish to directly?', 'YouTube (including scheduled publishing) through the official YouTube Data API. For TikTok, Instagram, Facebook, LinkedIn and X, download the clip with ready-to-paste captions and upload it yourself. We do not fake integrations.'],
  ['Which languages are supported?', 'Transcription supports dozens of languages through the configured speech-to-text provider. Titles and hashtags are generated in the language of the video.'],
  ['Can I edit what the AI picks?', 'Everything: trim the start and end, rewrite captions, restyle them, change the crop, and edit titles, descriptions and hashtags. Undo and redo are built in.'],
  ['Do I have to keep the tab open?', 'No. Processing runs in the background on our servers. You can close the browser and come back when your clips are ready.'],
];

export default function Landing() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [url, setUrl] = useState('');
  const [plans, setPlans] = useState([]);

  useEffect(() => {
    api.get('/plans').then((d) => setPlans(d.plans)).catch(() => {});
  }, []);

  const go = (e) => {
    e.preventDefault();
    const target = `/app/create${url ? `?url=${encodeURIComponent(url)}` : ''}`;
    nav(user ? target : `/register?next=${encodeURIComponent(target)}`);
  };

  return (
    <div className="landing">
      <nav className="l-nav">
        <Brand />
        <div className="l-nav-links">
          <a href="#how">How it works</a><a href="#features">Features</a><a href="#pricing">Pricing</a><a href="#faq">FAQ</a>
        </div>
        <div className="row">
          {user ? <Link to="/app" className="btn btn-primary">Open app</Link> : (
            <><Link to="/login" className="btn btn-ghost">Sign in</Link><Link to="/register" className="btn btn-primary">Get started</Link></>
          )}
        </div>
      </nav>

      <section className="l-section hero">
        <span className="eyebrow"><Icon.Sparkles style={{ width: 14, height: 14, color: '#a78bfa' }} /> AI video repurposing</span>
        <h1>Repurpose one video.<br /><span className="grad-text">Publish everywhere.</span></h1>
        <p>Paste a link to a long video and get short, captioned, vertical clips ready for TikTok, Reels and YouTube Shorts, in minutes.</p>
        <form className="hero-form" onSubmit={go}>
          <label htmlFor="hero-url" className="sr-only">Video URL</label>
          <input id="hero-url" className="input input-lg" placeholder="https://youtube.com/watch?v=…" value={url} onChange={(e) => setUrl(e.target.value)} />
          <button className="btn btn-primary btn-lg" type="submit"><Icon.Sparkles />Create Clips</button>
        </form>
        <p className="faint small" style={{ marginTop: 14 }}>Free plan included · No credit card required · Only process videos you have rights to</p>
      </section>

      <section className="l-section" id="how" style={{ paddingTop: 20 }}>
        <h2 className="section-title">How it works</h2>
        <p className="section-sub">Four steps from a long video to a week of short-form content.</p>
        <div className="grid grid-4">
          {[[Icon.Upload, 'Import', 'Paste a link or upload a file.'], [Icon.Sparkles, 'Repurpose', 'AI transcribes it and picks the best moments.'], [Icon.Sliders, 'Customize', 'Tweak captions, crop, trims and copy.'], [Icon.Send, 'Export', 'Download or publish to your channels.']].map(([Ic, t, d], i) => (
            <div className="card feature" key={t}>
              <div className="step-num">{i + 1}</div>
              <h3 className="row" style={{ gap: 8 }}><Ic style={{ width: 18, height: 18 }} />{t}</h3>
              <p className="muted">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="l-section" id="features">
        <h2 className="section-title">Everything you need to go short</h2>
        <p className="section-sub">A complete editing workspace built around one job: turning long content into clips that perform.</p>
        <div className="grid grid-3">
          {FEATURES.map(([Ic, t, d]) => (
            <div className="card feature" key={t}><div className="feature-icon"><Ic /></div><h3>{t}</h3><p className="muted">{d}</p></div>
          ))}
        </div>
      </section>

      <section className="l-section">
        <h2 className="section-title">Example clips</h2>
        <p className="section-sub">Illustrative previews of the caption styles and scoring you get for every clip.</p>
        <div className="grid grid-4">
          {DEMOS.map((d) => (
            <div key={d.title} className="stack">
              <div className="demo-clip">
                <span className="score hi" style={{ position: 'absolute', top: 10, left: 10 }}><Icon.Zap style={{ width: 12, height: 12 }} />{d.score}</span>
                <div className="cap">{d.cap.map((w, i) => <div key={w} style={{ color: i === d.hl ? '#a78bfa' : '#fff' }}>{w}</div>)}</div>
              </div>
              <div style={{ fontWeight: 600 }}>{d.title}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="l-section">
        <h2 className="section-title">Made for every platform</h2>
        <p className="section-sub">Right aspect ratio, captions and copy for each network.</p>
        <div className="platforms">
          {[['youtube', 'YouTube Shorts'], ['tiktok', 'TikTok'], ['instagram', 'Instagram Reels'], ['facebook', 'Facebook Reels'], ['linkedin', 'LinkedIn'], ['x', 'X']].map(([id, n]) => (
            <div className="platform-pill" key={id}><PlatformBadge id={id} />{n}</div>
          ))}
        </div>
      </section>

      {plans.length > 0 && (
        <section className="l-section" id="pricing">
          <h2 className="section-title">Simple pricing</h2>
          <p className="section-sub">Start free. Upgrade when you need more minutes, 1080p or direct publishing.</p>
          <div className="grid" style={{ gridTemplateColumns: `repeat(${Math.min(plans.length, 4)}, minmax(0,1fr))` }}>
            {plans.map((p) => (
              <div key={p.id} className={`card price-card ${p.code === 'pro' ? 'featured' : ''}`}>
                <div className="row-between"><h3 style={{ fontSize: 18 }}>{p.name}</h3>{p.code === 'pro' && <span className="badge badge-primary">Popular</span>}</div>
                <div><span className="price">{fmtMoney(p.price_cents, p.currency)}</span><span className="muted">/{p.interval}</span></div>
                <p className="muted">{p.description}</p>
                <ul className="check-list">{(p.features || []).map((f) => <li key={f}><Icon.Check />{f}</li>)}</ul>
                <Link to={user ? '/app/billing' : '/register'} className={`btn ${p.code === 'pro' ? 'btn-primary' : ''}`} style={{ marginTop: 'auto' }}>
                  {p.price_cents ? `Choose ${p.name}` : 'Start free'}
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="l-section" id="faq" style={{ maxWidth: 820 }}>
        <h2 className="section-title" style={{ marginBottom: 36 }}>Frequently asked questions</h2>
        <div className="stack">{FAQ.map(([q, a]) => <details key={q} className="faq"><summary>{q}</summary><p>{a}</p></details>)}</div>
      </section>

      <footer className="footer">
        <div className="row-between wrap" style={{ maxWidth: 1200, margin: '0 auto' }}>
          <Brand />
          <div className="small">© {new Date().getFullYear()} ClipNova. Respect creators: only repurpose content you have rights to.</div>
        </div>
      </footer>
    </div>
  );
}
