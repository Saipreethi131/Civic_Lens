import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Plus, UserRound } from 'lucide-react';
import { getSession, subscribeSession } from '../session.js';

const ROLE = { admin: 'Admin', officer: 'Officer' };

export default function Header() {
  const [session, setSession] = useState(getSession);
  useEffect(() => subscribeSession(() => setSession(getSession())), []);
  const staff = session?.staff;

  return (
    <header className="header">
      <div className="header-inner">
        <Link to="/" className="brand" aria-label="CivicLens home">
          <span className="logo-diamond" aria-hidden="true" />
          <span className="brand-name">Civic<span>Lens</span></span>
        </Link>

        <nav className="nav" aria-label="Main">
          <NavLink to="/map">Map</NavLink>
          <NavLink to="/track">Track</NavLink>
        </nav>

        <div className="header-actions">
          <Link
            to="/staff"
            className={`hbtn hbtn-outline${staff ? ' hbtn-user' : ''}`}
            aria-label={staff ? `${staff.name}, ${ROLE[staff.role] ?? staff.role}. Open staff area` : 'Staff login'}
          >
            <UserRound size={18} aria-hidden="true" />
            {staff ? (
              <span className="who">
                <b>{staff.name}</b>
                <i>{ROLE[staff.role] ?? staff.role}</i>
              </span>
            ) : (
              <span className="hbtn-text">Login</span>
            )}
          </Link>
          <Link to="/report" className="hbtn hbtn-yellow">
            <Plus size={18} aria-hidden="true" className="hide-sm" />
            <span className="hide-sm">Report an issue</span>
            <span className="show-sm">Report</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
