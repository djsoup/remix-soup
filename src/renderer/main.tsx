import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { installBloodVdjApi, IS_BLOOD } from './bloodBridge';
import { installTauriVdjApi } from './tauriBridge';
import './styles.css';

if (IS_BLOOD) {
  installBloodVdjApi();
} else {
  installTauriVdjApi();
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
