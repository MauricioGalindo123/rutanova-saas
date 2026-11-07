import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/inter/latin-800.css';
import PublicSite from './PublicSite';
import { brand } from './lib/brand';
import './styles.css';

Object.entries(brand.colors).forEach(([key, value]) =>
  document.documentElement.style.setProperty('--brand-' + key, value),
);
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <PublicSite />
    </BrowserRouter>
  </React.StrictMode>,
);
