import { Link, useNavigate } from 'react-router-dom';
import { LogOut, ShieldCheck, User as UserIcon } from 'lucide-react';
import { useAuth } from '../context/useAuth';

const ProfilePage = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-12">
      <div className="mx-auto max-w-xl rounded-lg border border-slate-200 bg-white p-8 shadow-xs">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-teal-50 text-teal-700">
              <UserIcon className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">Account Profile</h1>
              <p className="text-sm text-slate-600">Authenticated session details</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>

        <dl className="mt-6 divide-y divide-slate-100 text-sm">
          <div className="flex justify-between py-3">
            <dt className="font-medium text-slate-500">User ID</dt>
            <dd className="font-mono text-slate-900">{user.id}</dd>
          </div>
          <div className="flex justify-between py-3">
            <dt className="font-medium text-slate-500">Name</dt>
            <dd className="text-slate-900">{user.name}</dd>
          </div>
          <div className="flex justify-between py-3">
            <dt className="font-medium text-slate-500">Email</dt>
            <dd className="text-slate-900">{user.email}</dd>
          </div>
          <div className="flex justify-between py-3">
            <dt className="font-medium text-slate-500">Role</dt>
            <dd>
              <span className="inline-flex items-center rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-800">
                {user.role}
              </span>
            </dd>
          </div>
          <div className="flex justify-between py-3">
            <dt className="font-medium text-slate-500">Status</dt>
            <dd>
              <span className="inline-flex items-center rounded bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-800">
                {user.status}
              </span>
            </dd>
          </div>
        </dl>

        <div className="mt-6 flex flex-wrap gap-4 border-t border-slate-200 pt-5">
          <Link
            to="/play"
            className="inline-flex items-center gap-2 text-sm font-medium text-teal-700 hover:text-teal-800"
          >
            Team Registration
          </Link>
          {user.role === 'ADMIN' && (
            <Link
              to="/admin"
              className="inline-flex items-center gap-2 text-sm font-medium text-teal-700 hover:text-teal-800"
            >
              <ShieldCheck className="h-4 w-4" />
              Open Admin Dashboard
            </Link>
          )}
        </div>
      </div>
    </main>
  );
};

export default ProfilePage;
