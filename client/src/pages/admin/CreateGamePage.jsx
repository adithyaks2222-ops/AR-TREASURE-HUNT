import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../services/api';
import AdminLayout from '../../components/admin/AdminLayout';
import GameForm from '../../components/admin/GameForm';

const CreateGamePage = () => {
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState('');

  const handleCreate = async (payload) => {
    setSubmitting(true);
    setServerError('');
    try {
      const { data } = await api.post('/games', payload);
      navigate(`/admin/games/${data.game.id}`, { replace: true });
    } catch (err) {
      setServerError(err.response?.data?.message || 'Failed to create game.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AdminLayout
      title="Create Game"
      subtitle="Configure a new AR Treasure Hunt game; Game ID and Room Code are generated automatically"
    >
      <div className="mx-auto max-w-3xl rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
        <GameForm
          mode="create"
          submitting={submitting}
          serverError={serverError}
          onSubmit={handleCreate}
          onCancel={() => navigate('/admin/games')}
        />
      </div>
    </AdminLayout>
  );
};

export default CreateGamePage;
