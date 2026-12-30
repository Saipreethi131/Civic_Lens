import { useEffect, useState } from 'react';
import { LogOut } from 'lucide-react';
import { clearSession, getSession, onUnauthorized } from '../session.js';
import Login from './staff/Login.jsx';
import AdminView from './staff/AdminView.jsx';
import OfficerView from './staff/OfficerView.jsx';

export default function Staff() {
  const [session, setSession] = useState(getSession);
  const [notice, setNotice] = useState('');

  // Any 401 from an authenticated call (expired or revoked token) returns to the login form.
  useEffect(
    () => onUnauthorized(() => {
      setSession(null);
      setNotice('Your session ended. Please sign in again.');
    }),
    [],
  );

  if (!session) {
    return <Login notice={notice} onLogin={(s) => { setNotice(''); setSession(s); }} />;
  }

  const { staff } = session;
  const isAdmin = staff.role === 'admin';

  return (
    <main className={`page${isAdmin ? '' : ' narrow-wide'} stack`}>
      <div className="card row between">
        <div>
          <strong>{staff.name}</strong>
          <div className="muted">
            {isAdmin ? 'Administrator' : `Officer, ${staff.department}`}
          </div>
        </div>
        <button
          className="btn btn-ghost btn-small"
          onClick={() => { clearSession(); setNotice(''); setSession(null); }}
        >
          <LogOut size={16} aria-hidden="true" /> Sign out
        </button>
      </div>
      <h1>{isAdmin ? 'All reports' : 'My jobs'}</h1>
      {isAdmin ? <AdminView /> : <OfficerView />}
    </main>
  );
}
