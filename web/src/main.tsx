import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyPreferences, cachedPreferences, initializeAccountAccess, startBreakReminder } from './state/account';
import { loadHistory } from './state/actions';
import './styles/atlas.css';
import './styles/account.css';
import './styles/app.css';

applyPreferences(cachedPreferences(null));
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
startBreakReminder();
loadHistory();
initializeAccountAccess();
