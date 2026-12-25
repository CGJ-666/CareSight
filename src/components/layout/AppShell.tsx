import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  ClipboardList,
  Clapperboard,
  LayoutDashboard,
  Menu,
  Search,
  ShieldAlert,
  UserRound,
  X,
} from 'lucide-react';
import { DEMO_NOW } from '@/domain/types';

const NAV_GROUPS = [
  {
    label: '监管工作台',
    items: [
      { to: '/', label: '监管总览', icon: LayoutDashboard, end: true },
      { to: '/replay', label: '服务回放', icon: Clapperboard },
      { to: '/search', label: '服务检索', icon: Search },
      { to: '/clues', label: '疑点线索', icon: ShieldAlert },
    ],
  },
  {
    label: '治理归档',
    items: [{ to: '/ledger', label: '监管台账', icon: ClipboardList }],
  },
];

const SECTION_TITLES: Array<{ prefix: string; label: string }> = [
  { prefix: '/replay', label: '服务回放' },
  { prefix: '/search', label: '服务检索' },
  { prefix: '/clues', label: '疑点线索' },
  { prefix: '/ledger', label: '监管台账' },
  { prefix: '/', label: '监管总览' },
];

function sectionTitleFor(pathname: string): string {
  return SECTION_TITLES.find((item) => pathname.startsWith(item.prefix))?.label ?? '监管总览';
}

export function BrandMark({ size = 38 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 44 44"
      fill="none"
      aria-hidden="true"
      className="brand-mark"
    >
      <path
        d="M3.8 22C10.6 11.8 33.4 11.8 40.2 22C33.4 32.2 10.6 32.2 3.8 22Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle cx="22" cy="16.4" r="3.1" fill="#D7B06B" />
      <path
        d="M22 19.8V27.6M16.8 22.6L27.2 22.6M22 27.6L17.4 34M22 27.6L26.6 34"
        stroke="#D7B06B"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="22" cy="27.6" r="1.2" fill="#F4F0E6" />
    </svg>
  );
}

function Sidebar({ open, onNavigate }: { open: boolean; onNavigate: () => void }) {
  return (
    <aside className={`sidebar ${open ? 'sidebar--open' : ''}`} aria-label="主导航">
      <div className="sidebar__brand">
        <BrandMark />
        <div>
          <div className="sidebar__name">长护智眼</div>
          <div className="sidebar__tagline">长护险服务过程监管平台</div>
        </div>
        <button type="button" className="sidebar__close icon-btn" aria-label="收起导航" onClick={onNavigate}>
          <X size={18} />
        </button>
      </div>

      <nav className="side-nav">
        {NAV_GROUPS.map((group) => (
          <div className="side-nav__group" key={group.label}>
            <div className="side-nav__label">{group.label}</div>
            {group.items.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={onNavigate}
                  className={({ isActive }) => `side-nav__item ${isActive ? 'is-active' : ''}`}
                >
                  <Icon size={18} strokeWidth={1.8} />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="sidebar__foot">
        <div className="sidebar__seal">
          <span className="sidebar__seal-mark">监</span>
          <div>
            <div className="sidebar__seal-title">过程可溯 · 疑点可证</div>
            <div className="sidebar__seal-desc">火柴人骨架脱敏回放</div>
          </div>
        </div>
        <div className="sidebar__version">
          <span>V1.0 演示版</span>
          <span>本地留存处理记录</span>
        </div>
      </div>
    </aside>
  );
}

export function AppShell() {
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  return (
    <div className="app-shell">
      <Sidebar open={sidebarOpen} onNavigate={() => setSidebarOpen(false)} />
      {sidebarOpen ? <div className="sidebar-scrim" onClick={() => setSidebarOpen(false)} aria-hidden="true" /> : null}

      <div className="app-main">
        <header className="topbar">
          <div className="topbar__left">
            <button
              type="button"
              className="icon-btn topbar__menu"
              aria-label="打开主导航"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={20} />
            </button>
            <div className="topbar__crumb">
              <span className="topbar__brand">长护智眼</span>
              <span className="topbar__sep">/</span>
              <span className="topbar__section">{sectionTitleFor(location.pathname)}</span>
            </div>
          </div>
          <div className="topbar__right">
            <div className="topbar__data">
              <span className="live-dot" aria-hidden="true" />
              数据截止 <strong>{DEMO_NOW}</strong>
            </div>
            <div className="topbar__user">
              <span className="topbar__avatar" aria-hidden="true">
                <UserRound size={16} />
              </span>
              <span>医保监管员</span>
            </div>
          </div>
        </header>
        <main className="app-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
