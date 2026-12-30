import { Link, Route, Routes } from 'react-router-dom';
import Header from './components/Header.jsx';
import Home from './pages/Home.jsx';
import Landing from './pages/Landing.jsx';
import Report from './pages/Report.jsx';
import Staff from './pages/Staff.jsx';
import Track from './pages/Track.jsx';

function NotFound() {
  return (
    <main className="page narrow">
      <h1>Page not found</h1>
      <p><Link to="/map">Back to the map</Link></p>
    </main>
  );
}

export default function App() {
  return (
    <>
      <Header />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/map" element={<Home />} />
        <Route path="/report" element={<Report />} />
        <Route path="/track" element={<Track />} />
        <Route path="/track/:id" element={<Track />} />
        <Route path="/staff" element={<Staff />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  );
}
