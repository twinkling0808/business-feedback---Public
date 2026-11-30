import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App';
import './index.css';

// 체험판이 열리는 미리보기 창은 confirm() 대화상자를 즉시 '취소'로 처리하므로, 체험판에서는 확인 단계를 통과시킵니다.
if (import.meta.env.VITE_DEMO) window.confirm = () => true;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
