import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { version } from '../package.json';
import './index.css';

document.title = `BotDesk ${version}`;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

