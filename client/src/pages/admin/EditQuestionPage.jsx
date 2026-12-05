import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../../services/api';
import AdminLayout from '../../components/admin/AdminLayout';
import QuestionForm from '../../components/admin/QuestionForm';

const EditQuestionPage = () => {
  const { gameId, questionId } = useParams();
  const navigate = useNavigate();

  const [question, setQuestion] = useState(null);
  const [references, setReferences] = useState({ markers: [], locations: [], questions: [] });
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState('');

  useEffect(() => {
    let active = true;

    const loadData = async () => {
      try {
        const [qRes, refRes] = await Promise.all([
          api.get(`/games/${gameId}/questions/${questionId}`),
          api.get(`/games/${gameId}/questions/references`),
        ]);
        if (active) {
          setQuestion(qRes.data.question);
          setReferences({
            markers: refRes.data.markers || [],
            locations: refRes.data.locations || [],
            questions: refRes.data.questions || [],
          });
        }
      } catch (err) {
        if (active) {
          setServerError(err.response?.data?.message || 'Failed to load question.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    loadData();
    return () => {
      active = false;
    };
  }, [gameId, questionId]);

  const handleUpdate = async (payload) => {
    setSubmitting(true);
    setServerError('');
    try {
      await api.put(`/games/${gameId}/questions/${questionId}`, payload);
      navigate(`/admin/games/${gameId}/questions`, { replace: true });
    } catch (err) {
      setServerError(err.response?.data?.message || 'Failed to update question.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AdminLayout
      title={question ? `Edit ${question.questionId || 'Question'}` : 'Edit Question'}
      subtitle="Update question details, GPS target, AR marker, or progression link"
    >
      <div className="mx-auto max-w-3xl rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
        {loading ? (
          <div className="py-8 text-center text-sm text-slate-500">Loading question...</div>
        ) : !question ? (
          <div className="py-8 text-center text-sm text-rose-700">{serverError}</div>
        ) : (
          <QuestionForm
            mode="edit"
            initialValues={question}
            references={references}
            submitting={submitting}
            serverError={serverError}
            onSubmit={handleUpdate}
            onCancel={() => navigate(`/admin/games/${gameId}/questions`)}
          />
        )}
      </div>
    </AdminLayout>
  );
};

export default EditQuestionPage;
