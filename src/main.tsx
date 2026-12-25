import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { RegulationProvider } from './state/RegulationStore';
import './styles/tokens.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/player.css';
import './styles/pages.css';
import './styles/print.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <RegulationProvider>
        <App />
      </RegulationProvider>
    </BrowserRouter>
  </StrictMode>,
);
