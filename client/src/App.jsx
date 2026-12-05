import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import ProfilePage from './pages/ProfilePage';
import AdminGatePage from './pages/AdminGatePage';
import AdminDashboard from './pages/admin/AdminDashboard';
import GamesPage from './pages/admin/GamesPage';
import CreateGamePage from './pages/admin/CreateGamePage';
import GameDetailsPage from './pages/admin/GameDetailsPage';
import AdminSettingsPage from './pages/admin/AdminSettingsPage';
import QuestionBankPage from './pages/admin/QuestionBankPage';
import CreateQuestionPage from './pages/admin/CreateQuestionPage';
import EditQuestionPage from './pages/admin/EditQuestionPage';
import AllocationPage from './pages/admin/AllocationPage';
import AllocationPreviewPage from './pages/admin/AllocationPreviewPage';
import AdminTeamsPage from './pages/admin/AdminTeamsPage';
import AdminMonitoringPage from './pages/admin/AdminMonitoringPage';
import PlayerRegistrationPage from './pages/PlayerRegistrationPage';
import PlayerDashboardPage from './pages/PlayerDashboardPage';
import PlayerGameplayPage from './pages/PlayerGameplayPage';

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route
            path="/profile"
            element={
              <ProtectedRoute>
                <ProfilePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin-access"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminGatePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/games"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <GamesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/games/new"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <CreateGamePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/games/:gameId"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <GameDetailsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/questions"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <QuestionBankPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/games/:gameId/questions"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <QuestionBankPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/games/:gameId/questions/new"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <CreateQuestionPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/games/:gameId/questions/:questionId/edit"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <EditQuestionPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/allocations"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AllocationPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/games/:gameId/allocations"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AllocationPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/games/:gameId/allocations/:allocationId"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AllocationPreviewPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/play"
            element={
              <ProtectedRoute>
                <PlayerRegistrationPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/play/dashboard"
            element={
              <ProtectedRoute>
                <PlayerDashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/play/game/:gameId"
            element={
              <ProtectedRoute>
                <PlayerGameplayPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/teams"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminTeamsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/games/:gameId/teams"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminTeamsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/monitoring"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminMonitoringPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/games/:gameId/monitoring"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminMonitoringPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/settings"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminSettingsPage />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/profile" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
