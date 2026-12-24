import { createRoot } from 'react-dom/client'; import '../style.css'; import App from './App'; import { live } from './api';
createRoot(document.getElementById('root')!).render(<App api={live} token={new URLSearchParams(location.search).get('t') ?? ''} />);
