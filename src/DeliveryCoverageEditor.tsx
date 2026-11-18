import { useMemo, useState } from 'react';
import { Field, Notice } from './components';
import type { DeliveryZone } from '../shared/fulfillment';
import {
  addUbigeoCoverage,
  removeUbigeoCoverage,
  coverageUbigeo,
  foldCoverage,
  MAX_DELIVERY_ZONES,
  deliveryZoneEnabled,
} from '../shared/delivery-coverage';
import {
  ubigeoDepartments,
  ubigeoProvinces,
  ubigeoDistricts,
  findUbigeo,
} from '../shared/peru-ubigeo';
import './delivery-coverage-editor.css';

export default function DeliveryCoverageEditor({
  zones,
  onChange,
}: {
  zones: DeliveryZone[];
  onChange: (zones: DeliveryZone[]) => void;
}) {
  const [departmentCode, setDepartmentCode] = useState('');
  const [provinceCode, setProvinceCode] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const departments = ubigeoDepartments();
  const provinces = ubigeoProvinces(departmentCode);
  const districts = ubigeoDistricts(provinceCode);
  const selected = useMemo(
    () =>
      new Set(
        zones
          .filter(deliveryZoneEnabled)
          .map(coverageUbigeo)
          .filter((code): code is string => !!code),
      ),
    [zones],
  );
  const coveredProvinces = useMemo(() => {
    const groups = new Map<
      string,
      { code: string; departmentCode: string; department: string; province: string; count: number }
    >();
    for (const code of selected) {
      const district = findUbigeo(code);
      if (!district) continue;
      const existing = groups.get(district.provinceCode);
      if (existing) existing.count++;
      else
        groups.set(district.provinceCode, {
          code: district.provinceCode,
          departmentCode: district.departmentCode,
          department: district.department,
          province: district.province,
          count: 1,
        });
    }
    return [...groups.values()].sort((a, b) =>
      (a.department + ' ' + a.province).localeCompare(b.department + ' ' + b.province, 'es-PE'),
    );
  }, [selected]);
  const selectedCount = districts.filter((district) => selected.has(district.code)).length;
  const visibleDistricts = districts.filter((district) =>
    foldCoverage(district.district).includes(foldCoverage(search)),
  );
  const missing = districts.filter((district) => !selected.has(district.code));
  const province = provinces.find((item) => item.code === provinceCode);
  const known = new Set(zones.map(coverageUbigeo));
  const newDistricts = missing.filter((district) => !known.has(district.code));
  const exceedsLimit = zones.length + newDistricts.length > MAX_DELIVERY_ZONES;
  const inactiveCount = zones.filter((zone) => !deliveryZoneEnabled(zone)).length;
  const unrecognized = zones.filter((zone) => !coverageUbigeo(zone)).length;

  function change(codes: string[], enabled: boolean) {
    setError('');
    try {
      onChange(enabled ? addUbigeoCoverage(zones, codes) : removeUbigeoCoverage(zones, codes));
    } catch {
      setError(
        'No pudimos actualizar esta selección. Revisa la cobertura y el límite de zonas antes de continuar.',
      );
    }
  }

  return (
    <section className="rn-delivery-coverage" aria-label="Cobertura nacional de delivery">
      <div>
        <strong>Cobertura por provincia</strong>
        <p className="muted">
          Elige dónde atiende tu negocio. Puedes combinar distritos de distintas provincias y
          departamentos.
        </p>
      </div>
      <div className="rn-coverage-selectors">
        <Field label="Departamento de cobertura">
          <select
            value={departmentCode}
            onChange={(event) => {
              setDepartmentCode(event.target.value);
              setProvinceCode('');
              setSearch('');
              setError('');
            }}
          >
            <option value="">Selecciona un departamento</option>
            {departments.map((department) => (
              <option key={department.code} value={department.code}>
                {department.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Provincia de cobertura">
          <select
            disabled={!departmentCode}
            value={provinceCode}
            onChange={(event) => {
              setProvinceCode(event.target.value);
              setSearch('');
              setError('');
            }}
          >
            <option value="">Selecciona una provincia</option>
            {provinces.map((item) => (
              <option key={item.code} value={item.code}>
                {item.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {province ? (
        <>
          <p className="rn-coverage-count" role="status">
            {province.name}: {selectedCount} de {districts.length} distritos seleccionados.
          </p>
          <div className="rn-coverage-actions">
            <button
              type="button"
              className="button secondary small"
              disabled={!missing.length || exceedsLimit}
              aria-label={'Seleccionar todos los distritos de ' + province.name}
              onClick={() =>
                change(
                  districts.map((district) => district.code),
                  true,
                )
              }
            >
              Seleccionar todos
            </button>
            <button
              type="button"
              className="button secondary small"
              disabled={!selectedCount}
              aria-label={'Desmarcar todos los distritos de ' + province.name}
              onClick={() =>
                change(
                  districts.map((district) => district.code),
                  false,
                )
              }
            >
              Desmarcar provincia
            </button>
          </div>
          {exceedsLimit && (
            <p className="rn-coverage-help">
              La selección completa supera el límite de {MAX_DELIVERY_ZONES} zonas. Puedes elegir
              distritos individualmente.
            </p>
          )}
          <Field label="Buscar distrito de cobertura">
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Escribe un distrito"
            />
          </Field>
          <div
            className="rn-coverage-district-list"
            role="group"
            aria-label={'Distritos de ' + province.name}
          >
            {visibleDistricts.map((district) => {
              const checked = selected.has(district.code);
              return (
                <label key={district.code} className={checked ? 'is-selected' : undefined}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={
                      !checked && !known.has(district.code) && zones.length >= MAX_DELIVERY_ZONES
                    }
                    onChange={(event) => change([district.code], event.target.checked)}
                  />
                  <span>{district.district}</span>
                </label>
              );
            })}
          </div>
          {!visibleDistricts.length && (
            <p role="status">No encontramos un distrito con ese nombre en esta provincia.</p>
          )}
        </>
      ) : (
        <p className="rn-coverage-help">
          Selecciona una provincia para ver sus distritos. Cambiar estos selectores conserva tu
          cobertura guardada.
        </p>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      <div className="rn-coverage-summary">
        <strong>Provincias con cobertura ({coveredProvinces.length})</strong>
        <p className="rn-coverage-help">
          {selected.size} distritos seleccionados. Se aplican al guardar la configuración.
        </p>
        {inactiveCount > 0 && (
          <p className="rn-coverage-help">
            {inactiveCount} zonas desactivadas conservan su configuración y pueden reactivarse.
          </p>
        )}
        {coveredProvinces.length ? (
          <ul className="rn-coverage-provinces">
            {coveredProvinces.map((item) => (
              <li key={item.code}>
                <button
                  type="button"
                  aria-label={'Ver cobertura de ' + item.province + ', ' + item.department}
                  onClick={() => {
                    setDepartmentCode(item.departmentCode);
                    setProvinceCode(item.code);
                    setSearch('');
                    setError('');
                  }}
                >
                  <span>
                    {item.province}
                    <small>{item.department}</small>
                  </span>
                  <span>{item.count} distritos</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rn-coverage-help">Aún no seleccionaste distritos del directorio.</p>
        )}
        {unrecognized > 0 && (
          <p className="rn-coverage-help">
            Además, conservas {unrecognized} zonas manuales sin correspondencia en el directorio.
            Puedes revisarlas en la edición manual.
          </p>
        )}
      </div>
      <small>
        División territorial del INEI. La selección indica la cobertura de tu negocio; no garantiza
        disponibilidad de una transportista.
      </small>
    </section>
  );
}
