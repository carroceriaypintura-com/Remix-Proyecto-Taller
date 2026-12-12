import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// La ruta del antiguo panel ya no existe: quien llegue ahí va al inicio.
if (window.location.pathname.replace(/\/$/, '') === '/administracion') {
  window.location.replace('/');
} else {
  createRoot(document.getElementById('root')!).render(<App />);
}
