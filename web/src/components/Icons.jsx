/* Minimal inline icon set (stroke icons, 24x24). */
const I = ({ d, children, ...p }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    {d ? <path d={d} /> : children}
  </svg>
);

export const Icon = {
  Dashboard: (p) => <I {...p}><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></I>,
  Sparkles: (p) => <I {...p}><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></I>,
  Folder: (p) => <I {...p} d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" />,
  Film: (p) => <I {...p}><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4M3 12h18" /></I>,
  Send: (p) => <I {...p} d="M22 2L11 13M22 2l-7 20-4-9-9-4z" />,
  Chart: (p) => <I {...p} d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  Card: (p) => <I {...p}><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /></I>,
  Settings: (p) => <I {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" /></I>,
  Shield: (p) => <I {...p} d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />,
  Plus: (p) => <I {...p} d="M12 5v14M5 12h14" />,
  Link: (p) => <I {...p} d="M10 13a5 5 0 007.5.5l3-3a5 5 0 00-7-7l-1.7 1.7M14 11a5 5 0 00-7.5-.5l-3 3a5 5 0 007 7l1.7-1.7" />,
  Upload: (p) => <I {...p} d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" />,
  Download: (p) => <I {...p} d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" />,
  Play: (p) => <I {...p} d="M6 4l14 8-14 8z" />,
  Pause: (p) => <I {...p} d="M7 4h3v16H7zM14 4h3v16h-3z" />,
  Scissors: (p) => <I {...p}><circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12" /></I>,
  Sliders: (p) => <I {...p} d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />,
  Text: (p) => <I {...p} d="M4 7V4h16v3M9 20h6M12 4v16" />,
  Copy: (p) => <I {...p}><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" /></I>,
  Trash: (p) => <I {...p} d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6" />,
  Edit: (p) => <I {...p} d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" />,
  Undo: (p) => <I {...p} d="M3 7v6h6M3 13a9 9 0 103-7.7L3 8" />,
  Redo: (p) => <I {...p} d="M21 7v6h-6M21 13a9 9 0 11-3-7.7L21 8" />,
  Check: (p) => <I {...p} d="M20 6L9 17l-5-5" />,
  X: (p) => <I {...p} d="M18 6L6 18M6 6l12 12" />,
  Alert: (p) => <I {...p}><path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" /><path d="M12 9v4M12 17h.01" /></I>,
  Info: (p) => <I {...p}><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></I>,
  Search: (p) => <I {...p}><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.3-4.3" /></I>,
  Menu: (p) => <I {...p} d="M3 12h18M3 6h18M3 18h18" />,
  Logout: (p) => <I {...p} d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" />,
  Clock: (p) => <I {...p}><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></I>,
  Wand: (p) => <I {...p} d="M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8L19 13M17.8 6.2L19 5M3 21l9-9M12.2 6.2L11 5" />,
  Crop: (p) => <I {...p} d="M6 2v14a2 2 0 002 2h14M18 22V8a2 2 0 00-2-2H2" />,
  Volume: (p) => <I {...p} d="M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 010 7M19 5a10 10 0 010 14" />,
  VolumeOff: (p) => <I {...p} d="M11 5L6 9H2v6h4l5 4zM23 9l-6 6M17 9l6 6" />,
  Globe: (p) => <I {...p}><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15 15 0 010 20M12 2a15 15 0 000 20" /></I>,
  Hash: (p) => <I {...p} d="M4 9h16M4 15h16M10 3L8 21M16 3l-2 18" />,
  Calendar: (p) => <I {...p}><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></I>,
  Layers: (p) => <I {...p} d="M12 2L2 7l10 5 10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />,
  Refresh: (p) => <I {...p} d="M23 4v6h-6M1 20v-6h6M3.5 9a9 9 0 0114.9-3.4L23 10M1 14l4.6 4.4A9 9 0 0020.5 15" />,
  User: (p) => <I {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0116 0" /></I>,
  Zap: (p) => <I {...p} d="M13 2L3 14h9l-1 8 10-12h-9z" />,
  Arrow: (p) => <I {...p} d="M5 12h14M12 5l7 7-7 7" />,
  Smartphone: (p) => <I {...p}><rect x="5" y="2" width="14" height="20" rx="2" /><path d="M12 18h.01" /></I>,
};

/* Simple brand-neutral platform glyphs (letters in rounded squares, no trademarked logos). */
export function PlatformBadge({ id, size = 22 }) {
  const map = {
    youtube: ['YT', '#ef4444'], tiktok: ['TT', '#111827'], instagram: ['IG', '#d946ef'],
    facebook: ['FB', '#2563eb'], linkedin: ['in', '#0a66c2'], x: ['X', '#000000'],
  };
  const [label, bg] = map[id] || ['?', '#334155'];
  return (
    <span style={{ width: size, height: size, borderRadius: 6, background: bg, display: 'inline-grid', placeItems: 'center', fontSize: size * 0.42, fontWeight: 800, color: '#fff', border: '1px solid rgba(255,255,255,.15)', flex: 'none' }}>
      {label}
    </span>
  );
}
