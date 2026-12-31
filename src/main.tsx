import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './App.css';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Root element not found');

// iOS Safari で :active のスタイルを効かせるため
document.addEventListener('touchstart', () => {}, { passive: true });

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
