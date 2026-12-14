import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { InstallGuide } from './components/install';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <InstallGuide />
  </StrictMode>,
);
