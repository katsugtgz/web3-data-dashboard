import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

const fontLink = document.getElementById('radar-fonts');
if (fontLink instanceof HTMLLinkElement && fontLink.media === 'print') {
  const enable = () => {
    fontLink.media = 'all';
  };
  if (fontLink.sheet) enable();
  else fontLink.addEventListener('load', enable, { once: true });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
