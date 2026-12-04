import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';

document.documentElement.dataset.liftlogRelease = __LIFTLOG_BUILD_ID__;

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// Observability must never delay the first meaningful dashboard paint.
if (import.meta.env.PROD && !['localhost', '127.0.0.1'].includes(window.location.hostname)) {
  const schedule = window.requestIdleCallback || ((callback) => window.setTimeout(callback, 2000));
  schedule(async () => {
    const [{ Analytics }, { SpeedInsights }] = await Promise.all([
      import('@vercel/analytics/react'),
      import('@vercel/speed-insights/react'),
    ]);
    const root = document.createElement('div');
    document.body.appendChild(root);
    createRoot(root).render(
      <StrictMode>
        <Analytics />
        <SpeedInsights />
      </StrictMode>
    );
  });
}
