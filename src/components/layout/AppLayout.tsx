import React, { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Menu, Sun, Moon } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { useAppStore, useAppDispatch } from '../../store/useAppStore';

const PAGE_TITLES: Record<string, string> = {
  '/dashboard': 'Overview',
  '/dashboard/analyse': 'Analyse Job',
  '/dashboard/skill-gap': 'My Skill Gaps',
  '/dashboard/roadmap': 'Project Roadmap',
  '/dashboard/workspace': 'My Projects',
  '/dashboard/portfolio': 'Portfolio',
  '/dashboard/applications': 'Applications',
  '/dashboard/auto-apply': 'AI Job Search ⚡',
  '/dashboard/interview': 'Interview Prep',
  '/dashboard/settings': 'Settings',
};

export function AppLayout() {
  const location = useLocation();
  const { isDemoMode, theme } = useAppStore();
  const dispatch = useAppDispatch();
  const title = PAGE_TITLES[location.pathname] ?? 'Dashboard';
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const isLight = theme === 'light';

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--bg-primary)' }}>
      {sidebarOpen && (
        <div onClick={() => setSidebarOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 39 }} />
      )}
      <div className={sidebarOpen ? 'sidebar-mobile-open' : ''}>
        <Sidebar mobileOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      </div>
      <main style={{ marginLeft: 240, flex: 1, display: 'flex', flexDirection: 'column', minHeight: '100vh' }} className="um-main-content">
        <header style={{ background: 'var(--bg-surface)', borderBottom: '1px solid var(--border)', padding: '0 24px', height: '56px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', position: 'sticky', top: 0, zIndex: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button onClick={() => setSidebarOpen(true)} style={{ display: 'none', background: 'none', border: '1px solid var(--border)', borderRadius: '8px', padding: '6px 8px', color: 'var(--text-primary)', cursor: 'pointer' }} className="um-mobile-hamburger">
              <Menu size={18} />
            </button>
            <h1 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>{title}</h1>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {isDemoMode && (
              <span style={{ fontSize: '12px', background: 'rgba(124,58,237,0.15)', color: '#a78bfa', padding: '4px 12px', borderRadius: '999px', border: '1px solid rgba(124,58,237,0.3)', fontWeight: 600 }}>
                🎯 Demo Mode
              </span>
            )}
            <button
              onClick={() => dispatch({ type: 'SET_THEME', payload: isLight ? 'dark' : 'light' })}
              title={isLight ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
              style={{ width: 36, height: 36, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-surface2)', color: 'var(--text-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.2s' }}
            >
              {isLight ? <Moon size={16} /> : <Sun size={16} />}
            </button>
          </div>
        </header>
        <div style={{ flex: 1, padding: '24px', overflowY: 'auto' }}>
          <Outlet />
        </div>
      </main>
      <style>{`
        @media (max-width: 768px) {
          .um-main-content { margin-left: 0 !important; }
          .um-mobile-hamburger { display: flex !important; }
          .um-sidebar { left: -240px !important; }
          .sidebar-mobile-open .um-sidebar { left: 0 !important; }
          .sidebar-close-btn { display: block !important; }
        }
      `}</style>
    </div>
  );
}

export default AppLayout;
