import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Patients from './pages/Patients.jsx';
import PatientDetail from './pages/PatientDetail.jsx';
import Appointments from './pages/Appointments.jsx';
import Billing from './pages/Billing.jsx';
import Projections from './pages/Projections.jsx';
import Expenses from './pages/Expenses.jsx';
import DoctorPerformance from './pages/DoctorPerformance.jsx';
import DoctorSchedule from './pages/DoctorSchedule.jsx';
import InvoiceNew from './pages/InvoiceNew.jsx';
import InvoiceView from './pages/InvoiceView.jsx';
import Inventory from './pages/Inventory.jsx';
import Services from './pages/Services.jsx';
import Users from './pages/Users.jsx';
import Roles from './pages/Roles.jsx';
import Assistant from './pages/Assistant.jsx';
import Alerts from './pages/Alerts.jsx';
import Cctv from './pages/Cctv.jsx';
import OrgChart from './pages/OrgChart.jsx';
import ModuleMap from './pages/ModuleMap.jsx';
import WalkIns from './pages/WalkIns.jsx';
import Leads from './pages/Leads.jsx';
import Calls from './pages/Calls.jsx';
import Tasks from './pages/Tasks.jsx';
import Attendance from './pages/Attendance.jsx';
import Payroll from './pages/Payroll.jsx';
import Hiring from './pages/Hiring.jsx';
import Probation from './pages/Probation.jsx';
import Doctors from './pages/Doctors.jsx';
import Machines from './pages/Machines.jsx';
import Sops from './pages/Sops.jsx';
import Settings from './pages/Settings.jsx';

/** module: a key from the module list (see server/src/modules.js); 'super' = owner/admin only. */
function Guard({ module, children }) {
  const { has, isSuper } = useAuth();
  if (module === 'super' ? !isSuper : !has(module)) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  const { user, loading } = useAuth();
  if (loading) return <div className="center-screen">Loading…</div>;
  if (!user) {
    return (
      <Routes>
        <Route path="*" element={<Login />} />
      </Routes>
    );
  }
  const g = (module, el) => <Guard module={module}>{el}</Guard>;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="assistant" element={g('assistant', <Assistant />)} />
        <Route path="alerts" element={g('alerts', <Alerts />)} />
        <Route path="cctv" element={g('cctv', <Cctv />)} />
        <Route path="walk-ins" element={g('walkins', <WalkIns />)} />
        <Route path="leads" element={g('leads', <Leads />)} />
        <Route path="calls" element={g('calls', <Calls />)} />
        <Route path="patients" element={g('patients', <Patients />)} />
        <Route path="patients/:id" element={g('patients', <PatientDetail />)} />
        <Route path="appointments" element={g('appointments', <Appointments />)} />
        <Route path="doctors" element={g('doctors', <Doctors />)} />
        <Route path="doctors/schedule" element={g('doctors', <DoctorSchedule />)} />
        <Route path="doctors/performance" element={g('doctor_performance', <DoctorPerformance />)} />
        <Route path="machines" element={g('machines', <Machines />)} />
        <Route path="inventory" element={g('inventory', <Inventory />)} />
        <Route path="services" element={g('services', <Services />)} />
        <Route path="sops" element={g('sops', <Sops />)} />
        <Route path="billing" element={g('billing', <Billing />)} />
        <Route path="reports/projections" element={g('projections', <Projections />)} />
        <Route path="expenses" element={g('expenses', <Expenses />)} />
        <Route path="billing/new" element={g('billing', <InvoiceNew />)} />
        <Route path="billing/:id" element={g('billing', <InvoiceView />)} />
        <Route path="tasks" element={g('tasks', <Tasks />)} />
        <Route path="hr/attendance" element={<Attendance />} />
        <Route path="hr/payroll" element={g('payroll', <Payroll />)} />
        <Route path="hr/hiring" element={g('hiring', <Hiring />)} />
        <Route path="hr/probation" element={g('probation', <Probation />)} />
        <Route path="org-chart" element={g('org', <OrgChart />)} />
        <Route path="module-map" element={g('org', <ModuleMap />)} />
        <Route path="users" element={g('super', <Users />)} />
        <Route path="roles" element={g('super', <Roles />)} />
        <Route path="settings" element={g('super', <Settings />)} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
