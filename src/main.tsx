import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/inter/latin-800.css';
import App from './App';
import { brand } from './lib/brand';
import BootSplash from './BootSplash';
Object.entries(brand.colors).forEach(([key, value]) =>
  document.documentElement.style.setProperty('--brand-' + key, value),
);
import { AuthProvider } from './context';
import './styles.css';
import './experience.css';
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BootSplash />
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
