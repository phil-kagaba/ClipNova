import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useApi } from '../lib/hooks.js';
import { Icon } from '../components/Icons.jsx';
import { Button, Empty, Loading, Modal, Notice, StatusBadge, useConfirm, useToast } from '../components/ui.jsx';
import { fmtTime, timeAgo } from '../lib/format.js';

export default function Projects() {
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [folderId, setFolderId] = useState('');
  const [renaming, setRenaming] = useState(null);
  const [newFolder, setNewFolder] = useState(null);
  const q = new URLSearchParams(Object.entries({ search, status, folderId }).filter(([, v]) => v)).toString();
  const { data, error, reload } = useApi(`/projects?${q}`, { poll: 5000, pollWhile: (d) => d?.projects?.some((p) => !['ready', 'failed'].includes(p.status)) });
  const { data: fd, reload: reloadFolders } = useApi('/folders');

  const del = async (p) => {
    if (!(await confirm({ title: 'Delete project?', message: `"${p.name}" and all of its clips and exports will be permanently deleted. This cannot be undone.`, danger: true, confirmLabel: 'Delete' }))) return;
    try {
      await api.del(`/projects/${p.id}`);
      toast('Project deleted', 'success');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const saveRename = async () => {
    try {
      await api.patch(`/projects/${renaming.id}`, { name: renaming.name, folderId: renaming.folderId || null });
      setRenaming(null);
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const createFolder = async () => {
    try {
      await api.post('/folders', { name: newFolder });
      setNewFolder(null);
      reloadFolders();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const deleteFolder = async (f) => {
    if (!(await confirm({ title: 'Delete folder?', message: `Projects in "${f.name}" are kept and moved out of the folder.`, danger: true, confirmLabel: 'Delete folder' }))) return;
    await api.del(`/folders/${f.id}`);
    if (folderId === f.id) setFolderId('');
    reloadFolders();
    reload();
  };

  return (
    <div className="page">
      {confirmDialog}
      <div className="page-header">
        <div><h1 className="page-title">Projects</h1><p className="page-sub">Every video you've imported, with its processing status.</p></div>
        <Link to="/app/create" className="btn btn-primary"><Icon.Plus />New project</Link>
      </div>

      <div className="row wrap" style={{ marginBottom: 16 }}>
        <div style={{ position: 'relative', flex: '1 1 260px' }}>
          <Icon.Search style={{ position: 'absolute', left: 12, top: 11, width: 18, height: 18, color: 'var(--text-3)' }} />
          <input className="input" style={{ paddingLeft: 38 }} placeholder="Search projects…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search projects" />
        </div>
        <select className="select" style={{ width: 170 }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
          <option value="">All statuses</option><option value="ready">Ready</option><option value="processing">Processing</option><option value="failed">Failed</option>
        </select>
      </div>

      <div className="row wrap" style={{ marginBottom: 20 }}>
        <button className={`btn btn-sm ${!folderId ? 'btn-primary' : ''}`} onClick={() => setFolderId('')}>All</button>
        {fd?.folders?.map((f) => (
          <div key={f.id} className="row" style={{ gap: 2 }}>
            <button className={`btn btn-sm ${folderId === f.id ? 'btn-primary' : ''}`} onClick={() => setFolderId(f.id)}><Icon.Folder />{f.name} <span className="faint">{f.project_count}</span></button>
            {folderId === f.id && <button className="btn btn-sm btn-ghost icon-btn" onClick={() => deleteFolder(f)} aria-label="Delete folder"><Icon.Trash /></button>}
          </div>
        ))}
        <button className="btn btn-sm btn-ghost" onClick={() => setNewFolder('')}><Icon.Plus />Folder</button>
      </div>

      {error && <Notice kind="danger">{error.message}</Notice>}
      {!data ? <Loading /> : data.projects.length === 0 ? (
        <Empty icon={Icon.Folder} title={search || status || folderId ? 'No matching projects' : 'No projects yet'} action={<Link to="/app/create" className="btn btn-primary">Create clips</Link>}>
          {search || status || folderId ? 'Try a different filter.' : 'Import your first video to get started.'}
        </Empty>
      ) : (
        <div className="grid grid-auto" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
          {data.projects.map((p) => (
            <div key={p.id} className="card project-card">
              <Link to={`/app/projects/${p.id}`} className="project-thumb" style={{ backgroundImage: `url(${p.thumbnail_url || p.clip_thumbnail_url || ''})` }}>
                <StatusBadge status={p.status} />
              </Link>
              <div style={{ padding: 14 }} className="stack">
                <Link to={`/app/projects/${p.id}`} style={{ fontWeight: 600 }}>{p.name}</Link>
                <div className="faint small">{p.clip_count} clips · {fmtTime(p.duration_sec)} · {timeAgo(p.created_at)}</div>
                {!['ready', 'failed'].includes(p.status) && <div className="progress"><div style={{ width: `${p.progress}%` }} /></div>}
                <div className="row">
                  <Link to={`/app/projects/${p.id}`} className="btn btn-sm" style={{ flex: 1 }}>Open</Link>
                  <button className="btn btn-sm icon-btn" title="Rename / move" aria-label="Rename" onClick={() => setRenaming({ id: p.id, name: p.name, folderId: p.folder_id })}><Icon.Edit /></button>
                  <button className="btn btn-sm icon-btn" title="Delete" aria-label="Delete" onClick={() => del(p)}><Icon.Trash /></button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={!!renaming} onClose={() => setRenaming(null)} title="Edit project" footer={<><Button variant="ghost" onClick={() => setRenaming(null)}>Cancel</Button><Button variant="primary" onClick={saveRename}>Save</Button></>}>
        {renaming && (
          <div className="stack">
            <label className="label" htmlFor="pname">Name</label>
            <input id="pname" className="input" value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} />
            <label className="label" htmlFor="pfolder">Folder</label>
            <select id="pfolder" className="select" value={renaming.folderId || ''} onChange={(e) => setRenaming({ ...renaming, folderId: e.target.value })}>
              <option value="">No folder</option>
              {fd?.folders?.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>
        )}
      </Modal>
      <Modal open={newFolder !== null} onClose={() => setNewFolder(null)} title="New folder" footer={<><Button variant="ghost" onClick={() => setNewFolder(null)}>Cancel</Button><Button variant="primary" onClick={createFolder} disabled={!newFolder?.trim()}>Create</Button></>}>
        <input className="input" autoFocus placeholder="e.g. Podcast season 2" value={newFolder || ''} onChange={(e) => setNewFolder(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && newFolder?.trim() && createFolder()} aria-label="Folder name" />
      </Modal>
    </div>
  );
}
