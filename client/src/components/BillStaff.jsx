import { Field } from './ui.jsx';
import Select from './Select.jsx';

/** "Consulted by" and "Deal closed by" pickers on a bill. A product purchase has no consultation, only a seller. */
export default function BillStaff({ staff, product, consultedBy, closedBy, onConsulted, onClosed }) {
  const options = (staff || []).map((u) => <option key={u.id} value={u.id}>{u.name}{u.title ? ` (${u.title})` : ''}</option>);
  return (
    <>
      {!product && (
        <Field label="Consulted by">
          <Select value={consultedBy} onChange={(e) => onConsulted(e.target.value)}><option value="">Select staff</option>{options}</Select>
        </Field>
      )}
      <Field label={product ? 'Sold by' : 'Deal closed by'}>
        <Select value={closedBy} onChange={(e) => onClosed(e.target.value)}><option value="">Select staff</option>{options}</Select>
      </Field>
    </>
  );
}
