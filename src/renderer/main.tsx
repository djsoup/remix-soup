import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { installTauriVdjApi } from './tauriBridge';
import './styles.css';

installTauriVdjApi();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
