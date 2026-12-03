import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './auth';
import { initUiScale } from './display';
import { registerServiceWorker } from './sw-register';
import './index.css';

initUiScale();
if (typeof window !== 'undefined' && window.localStorage.getItem('labpro_theme') === 'dark') {
  document.documentElement.setAttribute('data-theme', 'dark');
}
registerServiceWorker();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
