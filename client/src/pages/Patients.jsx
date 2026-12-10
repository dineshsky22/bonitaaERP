import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useAuth } from '../auth.jsx';
import { age, fmtDate } from '../format.js';
import { Empty, ErrorNote } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import PatientForm from './PatientForm.jsx';

export default function Patients() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      api.get(`/patients${qs({ q })}`).then(setRows).catch((e) => setError(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div className="stack">
      <div className="toolbar">
        <div className="search">
          <Icon name="search" size={18} />
          <input placeholder="Search by name, phone or patient ID" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {can('receptionist', 'doctor') && (
          <button className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" size={18} /> New patient</button>
        )}
      </div>
      <ErrorNote error={error} />
      <div className="card flush">
        {!rows ? <div className="pad muted">Loading…</div> : rows.length === 0 ? <Empty>No patients found.</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>ID</th><th>Name</th><th>Age / Gender</th><th>Phone</th><th>Blood</th><th>Last visit</th></tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id} className="clickable" onClick={() => navigate(`/patients/${p.id}`)}>
                    <td className="mono">{p.code}</td>
                    <td><Link to={`/patients/${p.id}`} className="strong" onClick={(e) => e.stopPropagation()}>{p.name}</Link>
                      {p.allergies && <div className="small warn-text">Allergy: {p.allergies}</div>}</td>
                    <td>{[age(p.dob) !== '' ? `${age(p.dob)} yrs` : null, p.gender].filter(Boolean).join(' · ') || '—'}</td>
                    <td>{p.phone}</td>
                    <td>{p.blood_group || '—'}</td>
                    <td>{fmtDate(p.last_visit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {adding && (
        <PatientForm onClose={() => setAdding(false)} onSaved={(p) => navigate(`/patients/${p.id}`)} />
      )}
    </div>
  );
}
