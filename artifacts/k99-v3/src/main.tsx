import { createRoot } from 'react-dom/client';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';
import { installKoreanInputGuard } from '@/lib/korean-input-guard';

import './index.css';

const removeKoreanInputGuard = installKoreanInputGuard(document);
if (import.meta.hot) import.meta.hot.dispose(removeKoreanInputGuard);

createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
