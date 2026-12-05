import { NavLink, useNavigate } from 'react-router-dom';
import {
  Activity,
  Compass,
  FolderKanban,
  GitBranch,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  PlusCircle,
  Settings,
  UsersRound,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/useAuth';

const NAV_ITEMS = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/admin/monitoring', label: 'Live Monitoring', icon: Activity, end: false },
  { to: '/admin/games', label: 'Games', icon: FolderKanban, end: true },
  { to: '/admin/games/new', label: 'Create Game', icon: PlusCircle, end: true },
  { to: '/admin/questions', label: 'Question Bank', icon: HelpCircle, end: false },
  { to: '/admin/allocations', label: 'Route Allocation', icon: GitBranch, end: false },
  { to: '/admin/teams', label: 'Teams', icon: UsersRound, end: false },
  { to: '/admin/settings', label: 'Settings', icon: Settings, end: true },
];

const AdminSidebar = ({ open, onClose }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform duration-150 lg:static lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
          <div className="flex items-center gap-2.5 text-teal-700">
            <Compass className="h-5 w-5" />
            <span className="text-sm font-semibold tracking-tight text-slate-900">
              AR Treasure Hunt
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-11 w-11 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Admin navigation">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onClose}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-teal-50 text-teal-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-slate-200 p-4">
          <div className="mb-3 truncate text-xs text-slate-500">
            Signed in as <span className="font-medium text-slate-800">{user?.name}</span>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <LogOut className="h-4 w-4" />
            Logout
          </button>
        </div>
      </aside>
    </>
  );
};

export default AdminSidebar;
