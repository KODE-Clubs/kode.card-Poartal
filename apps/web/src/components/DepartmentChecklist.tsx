import { useId } from 'react';
import { t } from '../lib/i18n.js';

type Department = { id: number; name: string; active: boolean };

/// The Admin's checklist of the departments a Coordinator may open requests for. It is separate from
/// the single "Department" box, which stays the person's home department. Leaving every box empty
/// means "home department only", which is how every account worked before this list existed.
///
/// A department that has since been switched off stays visible while it is ticked, so the Admin can
/// untick it, but cannot be newly ticked.
export function DepartmentChecklist({ departments, selected, onChange, disabled = false, label, hint }: {
  departments: Department[];
  selected: number[];
  onChange: (next: number[]) => void;
  disabled?: boolean;
  label: string;
  hint?: string;
}) {
  const hintId = useId();
  const choices = departments.filter((department) => department.active || selected.includes(department.id));
  const toggle = (id: number, on: boolean) => onChange(on ? [...new Set([...selected, id])] : selected.filter((value) => value !== id));
  return <fieldset className="dept-checklist" disabled={disabled} aria-describedby={hint ? hintId : undefined}>
    <legend>{label}</legend>
    {hint && <p className="dept-hint" id={hintId}>{hint}</p>}
    <div className="dept-checks">
      {choices.map((department) => <label className="dept-check" key={department.id}>
        <input type="checkbox" checked={selected.includes(department.id)} onChange={(event) => toggle(department.id, event.target.checked)} />
        <span>{department.name}{department.active ? '' : ` · ${t('inactive')}`}</span>
      </label>)}
      {!choices.length && <span className="dept-hint">{t('No departments have been added yet.')}</span>}
    </div>
  </fieldset>;
}
