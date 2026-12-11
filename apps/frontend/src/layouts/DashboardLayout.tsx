import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  FileBarChart2,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  PlayCircle,
  PlusCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const NAV_ITEMS = [
  { to: '/', label: 'New Run', icon: PlusCircle, end: true },
  { to: '/overview', label: 'Overview', icon: LayoutDashboard, end: false },
  { to: '/runs', label: 'Test Runs', icon: PlayCircle, end: false },
  { to: '/reports', label: 'Reports', icon: FileBarChart2, end: false },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function DashboardLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleSignOut = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex min-h-screen bg-zinc-950 text-zinc-100">
      <aside className="hidden w-64 flex-shrink-0 flex-col border-r border-zinc-800/80 bg-zinc-950 md:flex">
        <div className="flex items-center gap-2.5 border-b border-zinc-800/80 px-5 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">
            <FlaskConical className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-zinc-100">
              TestForge
            </div>
            <div className="text-[11px] text-zinc-500">
              Autonomous QA Engine
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/25'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200 border border-transparent'
                  }`
                }
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        {user && (
          <div className="border-t border-zinc-800/80 p-3 space-y-2.5">
            <div className="flex items-center gap-2.5 px-1">
              <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-indigo-500/20 border border-indigo-500/30 text-xs font-semibold text-indigo-300">
                {getInitials(user.name)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium text-zinc-100">
                  {user.name}
                </div>
                <div className="truncate text-[11px] text-zinc-500">
                  {user.email}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900 hover:text-zinc-100 transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        )}
      </aside>

      <div className="flex flex-1 flex-col min-w-0">
        <header className="flex items-center justify-between border-b border-zinc-800/80 bg-zinc-950/90 px-4 py-3 md:hidden">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-5 w-5 text-indigo-400" />
            <span className="font-bold text-sm">TestForge</span>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <NavLink to="/" end className="text-indigo-400 font-medium">
              New Run
            </NavLink>
            <NavLink to="/overview" className="text-zinc-300">
              Overview
            </NavLink>
            <NavLink to="/runs" className="text-zinc-300">
              Runs
            </NavLink>
            <NavLink to="/reports" className="text-zinc-300">
              Reports
            </NavLink>
            {user && (
              <button
                type="button"
                onClick={handleSignOut}
                className="text-zinc-400 hover:text-zinc-200"
              >
                Sign Out
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-7xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
