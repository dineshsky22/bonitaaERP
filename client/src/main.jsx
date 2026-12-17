import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './auth.jsx';
import '@fontsource-variable/inter';
import '@fontsource/kurale';
import './styles.css';
import { setupInApp } from './inApp.js';
import { setupTableCards } from './tableCards.js';

setupInApp();
setupTableCards();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
