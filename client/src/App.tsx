import { useEffect, useState } from 'react';
import AdminApp from './admin/AdminApp';
import StudentApp from './student/StudentApp';

export default function App() {
  const [pathname, setPathname] = useState(window.location.pathname);

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return <AdminApp />;
  }

  const tokenMatch = pathname.match(/^\/token\/([^/]+)/i);
  const initialTokenCode = tokenMatch ? decodeURIComponent(tokenMatch[1]) : null;

  return <StudentApp initialTokenCode={initialTokenCode} />;
}
