import { useId, useState } from 'react';
import type { PublicFulfillmentSettings } from '../shared/fulfillment';
import { foldCoverage } from '../shared/delivery-coverage';
type Zone = PublicFulfillmentSettings['delivery']['zones'][number];
export default function PublicDeliveryPicker({
  zones,
  selected,
  onChange,
  disabled,
  error,
}: {
  zones: Zone[];
  selected?: Zone;
  onChange: (zone: Zone) => void;
  disabled: boolean;
  error?: string;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const label = (zone: Zone) => zone.district + ' · ' + zone.province + ' · ' + zone.department;
  const matches = zones.filter((zone) => foldCoverage(label(zone)).includes(foldCoverage(query)));
  const select = (zone: Zone) => {
    onChange(zone);
    setQuery('');
    setOpen(false);
    setActive(-1);
  };
  return (
    <div className="field pf-district-picker">
      <label htmlFor={id}>Distrito de entrega</label>
      <input
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={id + '-list'}
        aria-activedescendant={open && active >= 0 ? id + '-' + active : undefined}
        aria-invalid={!!error}
        aria-describedby={error ? id + '-error' : undefined}
        autoComplete="off"
        placeholder="Busca tu distrito"
        value={open ? query : selected ? label(selected) : query}
        disabled={disabled}
        onFocus={() => {
          setOpen(true);
          setActive(-1);
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onBlur={(event) => {
          if (!event.currentTarget.parentElement?.contains(event.relatedTarget)) setOpen(false);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
            setActive((current) =>
              event.key === 'ArrowDown'
                ? Math.min(matches.length - 1, current + 1)
                : Math.max(0, current - 1),
            );
          } else if (event.key === 'Enter' && open) {
            event.preventDefault();
            if (active >= 0 && matches[active]) select(matches[active]);
          } else if (event.key === 'Escape') {
            setOpen(false);
            setQuery('');
          }
        }}
      />
      {open && (
        <div
          id={id + '-list'}
          role="listbox"
          aria-label="Distritos cubiertos"
          className="pf-district-options"
        >
          {matches.map((zone, index) => (
            <button
              key={zone.id}
              id={id + '-' + index}
              type="button"
              role="option"
              aria-selected={zone.id === selected?.id}
              data-zone-id={zone.id}
              className={active === index ? 'is-active' : ''}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(zone)}
            >
              {label(zone)}
            </button>
          ))}
          {!matches.length && <p role="status">Este negocio no cubre ese distrito.</p>}
        </div>
      )}
      {error && (
        <small id={id + '-error'} className="v2-field-error">
          {error}
        </small>
      )}
      <small>Sólo aparecen los distritos habilitados por este negocio.</small>
      <input type="hidden" name="department" value={selected?.department || ''} />
      <input type="hidden" name="province" value={selected?.province || ''} />
      <input type="hidden" name="district" value={selected?.district || ''} />
    </div>
  );
}
