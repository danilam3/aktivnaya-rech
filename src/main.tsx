import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { requestPersistentStorage } from './data/repo';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Просим браузер не удалять данные автоматически (молча, без диалогов там, где это возможно).
requestPersistentStorage().catch(() => {});
