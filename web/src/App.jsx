import { Navigate, Route, createBrowserRouter, createRoutesFromElements, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import { Loading } from './components/ui.jsx';
import AppLayout from './components/AppLayout.jsx';
import Landing from './pages/Landing.jsx';
import { ForgotPassword, Login, Register, ResetPassword } from './pages/Auth.jsx';
import Dashboard from './pages/Dashboard.jsx';
import CreateClips from './pages/CreateClips.jsx';
import Projects from './pages/Projects.jsx';
import ProjectDetail from './pages/ProjectDetail.jsx';
import Editor from './pages/Editor.jsx';
import Library from './pages/Library.jsx';
import Publishing from './pages/Publishing.jsx';
import Analytics from './pages/Analytics.jsx';
import Billing from './pages/Billing.jsx';
import Settings from './pages/Settings.jsx';
import Admin from './pages/Admin.jsx';

function Protected({ children, admin }) {
  const { user } = useAuth();
  const loc = useLocation();
  if (user === undefined) return <Loading />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/app" replace />;
  return children;
}

function NotFound() {
  return (
    <div className="auth-wrap">
      <div className="card" style={{ textAlign: 'center' }}>
        <h1 className="page-title">Page not found</h1>
        <p className="muted" style={{ margin: '8px 0 16px' }}>The page you are looking for does not exist.</p>
        <a className="btn btn-primary" href="/">Go home</a>
      </div>
    </div>
  );
}

export const router = createBrowserRouter(
  createRoutesFromElements(
    <>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/app" element={<Protected><AppLayout /></Protected>}>
        <Route index element={<Dashboard />} />
        <Route path="create" element={<CreateClips />} />
        <Route path="projects" element={<Projects />} />
        <Route path="projects/:id" element={<ProjectDetail />} />
        <Route path="clips/:id" element={<Editor />} />
        <Route path="library" element={<Library />} />
        <Route path="publishing" element={<Publishing />} />
        <Route path="analytics" element={<Analytics />} />
        <Route path="billing" element={<Billing />} />
        <Route path="settings" element={<Settings />} />
        <Route path="admin" element={<Protected admin><Admin /></Protected>} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </>,
  ),
  { future: { v7_relativeSplatPath: true, v7_fetcherPersist: true, v7_normalizeFormMethod: true, v7_partialHydration: true, v7_skipActionErrorRevalidation: true } },
);
