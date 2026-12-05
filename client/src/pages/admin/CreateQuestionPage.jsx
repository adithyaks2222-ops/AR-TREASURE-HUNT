import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../../services/api';
import AdminLayout from '../../components/admin/AdminLayout';
import QuestionForm from '../../components/admin/QuestionForm';

const CreateQuestionPage = () => {
  const { gameId } = useParams();
  const navigate = useNavigate();

  const [references, setReferences] = useState({ markers: [], locations: [], questions: [] });
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState('');

  useEffect(() => {
    let active = true;

    const loadRefs = async () => {
      try {
        const { data } = await api.get(`/games/${gameId}/questions/references`);
        if (active) {
          setReferences({
            markers: data.markers || [],
            locations: data.locations || [],
            questions: data.questions || [],
          });
        }
      } catch (err) {
        if (active) {
          setServerError(err.response?.data?.message || 'Failed to load marker/location options.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    loadRefs();
    return () => {
      active = false;
    };
  }, [gameId]);

  const handleCreate = async (payload) => {
    setSubmitting(true);
    setServerError('');
    try {
      await api.post(`/games/${gameId}/questions`, payload);
      navigate(`/admin/games/${gameId}/questions`, { replace: true });
    } catch (err) {
      setServerError(err.response?.data?.message || 'Failed to create question.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AdminLayout
      title="Create Question"
      subtitle="Add a question, GPS coordinates, AR marker, and next-question progression"
    >
      <div className="mx-auto max-w-3xl rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
        {loading ? (
          <div className="py-8 text-center text-sm text-slate-500">Loading references...</div>
        ) : (
          <QuestionForm
            mode="create"
            references={references}
            submitting={submitting}
            serverError={serverError}
            onSubmit={handleCreate}
            onCancel={() => navigate(`/admin/games/${gameId}/questions`)}
          />
        )}
      </div>
    </AdminLayout>
  );
};

export default CreateQuestionPage;
