import { createRoot } from 'react-dom/client';
import { Root } from './Root';
import './fonts';

const root = document.getElementById('root');
if (!root) throw new Error('Renderer root is missing');
createRoot(root).render(<Root />);
