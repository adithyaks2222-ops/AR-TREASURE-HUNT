import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/useAuth';

const AdminGatePage = () => {
  const { user } = useAuth();

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-12">
      <div className="mx-auto max-w-xl rounded-lg border border-slate-200 bg-white p-8 shadow-xs">
        <div className="flex items-center gap-2.5 text-teal-700">
          <ShieldCheck className="h-5 w-5" />
          <h1 className="text-lg font-semibold text-slate-900">Administrator Access Verified</h1>
        </div>
        <p className="mt-2 text-sm text-slate-600">
          Signed in as <span className="font-medium text-slate-900">{user.email}</span> ({user.role}).
        </p>
        <Link
          to="/profile"
          className="mt-6 inline-block text-sm font-medium text-teal-700 hover:text-teal-800"
        >
          Back to profile
        </Link>
      </div>
    </main>
  );
};

export default AdminGatePage;
