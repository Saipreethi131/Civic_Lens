import { Link, NavLink } from 'react-router-dom';
import { Plus } from 'lucide-react';

export default function Header() {
  return (
    <header className="header">
      <div className="header-inner">
        <Link to="/" className="brand">
          Civic<span>Lens</span>
        </Link>
        <Link to="/report" className="btn btn-primary header-cta">
          <Plus size={18} aria-hidden="true" /> Report an issue
        </Link>
        <nav className="nav" aria-label="Main">
          <NavLink to="/" end>Map</NavLink>
          <NavLink to="/track">Track</NavLink>
          <NavLink to="/staff">Staff login</NavLink>
        </nav>
      </div>
    </header>
  );
}
