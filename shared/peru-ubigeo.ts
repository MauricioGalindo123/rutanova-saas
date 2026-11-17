import data from './peru-ubigeo-data.json' with { type: 'json' };

export interface UbigeoDistrict {
  code: string;
  departmentCode: string;
  provinceCode: string;
  department: string;
  province: string;
  district: string;
}
export const PERU_UBIGEO_METADATA = Object.freeze(data.source);
export const foldUbigeoName = (name: string) =>
  name.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/gu, ' ').trim().toLowerCase();
const collator = new Intl.Collator('es-PE');
const alphabetical = <T extends { name: string }>(rows: readonly T[]) =>
  [...rows].sort((a, b) => collator.compare(a.name, b.name));
const departmentsByCode = new Map(data.departments.map((row) => [row.code, row]));
const provincesByCode = new Map(data.provinces.map((row) => [row.code, row]));
export const PERU_UBIGEO_DISTRICTS: readonly UbigeoDistrict[] = Object.freeze(
  data.districts.map((row) => {
    const province = provincesByCode.get(row.provinceCode)!;
    const department = departmentsByCode.get(province.departmentCode)!;
    return Object.freeze({
      code: row.code,
      departmentCode: department.code,
      provinceCode: province.code,
      department: department.name,
      province: province.name,
      district: row.name,
    });
  }),
);
export const PERU_UBIGEO_DISTRICT_COUNT = PERU_UBIGEO_DISTRICTS.length;
const districtsByCode = new Map(PERU_UBIGEO_DISTRICTS.map((row) => [row.code, row]));
const nameKey = (row: Pick<UbigeoDistrict, 'department' | 'province' | 'district'>) =>
  [row.department, row.province, row.district].map(foldUbigeoName).join('|');
const districtsByName = new Map(PERU_UBIGEO_DISTRICTS.map((row) => [nameKey(row), row]));
const departments = Object.freeze(alphabetical(data.departments).map((row) => Object.freeze(row)));
const provinces = new Map(
  data.departments.map((department) => [
    department.code,
    Object.freeze(
      alphabetical(data.provinces.filter((row) => row.departmentCode === department.code)).map(
        (row) => Object.freeze(row),
      ),
    ),
  ]),
);
const districts = new Map(
  data.provinces.map((province) => [
    province.code,
    Object.freeze(
      [...PERU_UBIGEO_DISTRICTS.filter((row) => row.provinceCode === province.code)].sort((a, b) =>
        collator.compare(a.district, b.district),
      ),
    ),
  ]),
);

export const ubigeoDepartments = () => departments;
export const ubigeoProvinces = (departmentCode: string) => provinces.get(departmentCode) || [];
export const ubigeoDistricts = (provinceCode: string) => districts.get(provinceCode) || [];
export const findUbigeo = (code: string) => districtsByCode.get(code);
export const findUbigeoByNames = (
  row: Pick<UbigeoDistrict, 'department' | 'province' | 'district'>,
) => districtsByName.get(nameKey(row));
