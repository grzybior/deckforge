import { APP_NAME } from './config/appInfo';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

createRoot(document.getElementById('root')!).render(<App />);
document.title = APP_NAME;
