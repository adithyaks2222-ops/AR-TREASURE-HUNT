import AdminLayout from '../../components/admin/AdminLayout';
import { useAuth } from '../../context/useAuth';

const AdminSettingsPage = () => {
  const { user } = useAuth();

  return (
    <AdminLayout
      title="Settings"
      subtitle="Administrator account details and environment summary"
    >
      <div className="max-w-xl rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="text-base font-semibold text-slate-900">Administrator Profile</h2>
        <dl className="mt-4 divide-y divide-slate-100 text-sm">
          <div className="flex justify-between py-2.5">
            <dt className="text-slate-500">Name</dt>
            <dd className="text-slate-900">{user?.name}</dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-slate-500">Email</dt>
            <dd className="text-slate-900">{user?.email}</dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-slate-500">Role</dt>
            <dd className="font-semibold text-slate-900">{user?.role}</dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-slate-500">Status</dt>
            <dd className="text-teal-700 font-medium">{user?.status}</dd>
          </div>
        </dl>
      </div>
    </AdminLayout>
  );
};

export default AdminSettingsPage;
