import { lazy, Suspense } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import LoginPage from './components/LoginPage';
import LoadingScreen from './LoadingScreen';

const WorkoutDashboard = lazy(() => import('./WorkoutDashboard'));

function AppContent() {
  const { user, loading, waking, sessionError, retrySession } = useAuth();
  if (sessionError) {
    return (
      <main className="app-loading">
        <p role="alert">LiftLog couldn’t verify your session. Please try again.</p>
        <button className="session-retry" onClick={retrySession}>Try again</button>
      </main>
    );
  }
  if (!user && !loading) return <LoginPage />;
  if (!user && loading) {
    return <LoadingScreen message={waking ? 'Starting the workout service...' : 'Loading...'} />;
  }

  return (
    <Suspense fallback={<LoadingScreen />}>
      <WorkoutDashboard />
    </Suspense>
  );
}

export default function App() {
  return <AuthProvider><AppContent /></AuthProvider>;
}
