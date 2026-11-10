import { strFromU8 } from 'fflate';
import { readBoundedZip } from './bounded-zip.ts';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import type { CatalogWorkbook } from '../shared/catalog-workbook.ts';

type Node = Record<string, any>;
const array = (value: any): any[] => (value == null ? [] : Array.isArray(value) ? value : [value]);
function text(value: any): string {
  if (value == null) return '';
  if (typeof value !== 'object') return String(value);
  if (Array.isArray(value)) return value.map(text).join('');
  if (value.t !== undefined) return text(value.t);
  if (value.r !== undefined) return text(value.r);
  return text(value['#text']);
}
function openWorkbook(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > 2 * 1024 * 1024)
    throw Error('El Excel debe pesar como máximo 2 MB.');
  let files: Record<string, Uint8Array>;
  try {
    files = readBoundedZip(bytes);
  } catch {
    throw Error('Excel inválido o demasiado grande al descomprimir. Usa un .xlsx simple.');
  }
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    removeNSPrefix: true,
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: false,
    processEntities: true,
    htmlEntities: false,
  });
  const parsed = new Map<string, Node>();
  function xml(name: string): Node {
    if (parsed.has(name)) return parsed.get(name)!;
    const file = files[name];
    if (!file) throw Error('El archivo no contiene un libro Excel válido.');
    const source = strFromU8(file);
    if (/<!DOCTYPE|<!ENTITY/i.test(source))
      throw Error('No se admiten entidades ni declaraciones externas.');
    if (XMLValidator.validate(source) !== true) throw Error('El XML del libro no es válido.');
    const result = parser.parse(source);
    parsed.set(name, result);
    return result;
  }
  if (/macroEnabled|vbaProject/i.test(strFromU8(files['[Content_Types].xml'] || new Uint8Array())))
    throw Error('No se admiten macros.');
  // Relationship targets are data only. No external relationship is accepted or fetched.
  for (const name of Object.keys(files).filter((name) => name.endsWith('.rels')))
    if (
      array(xml(name).Relationships?.Relationship).some(
        (r) => r['@_TargetMode'] !== undefined && r['@_TargetMode'] !== 'Internal',
      )
    )
      throw Error('No se admiten relaciones externas.');
  const workbook = xml('xl/workbook.xml');
  const sheets = array(workbook.workbook?.sheets?.sheet);
  if (!sheets.length || sheets.length > 8) throw Error('Número de hojas no permitido.');
  const relationships = array(xml('xl/_rels/workbook.xml.rels').Relationships?.Relationship);
  const strings = files['xl/sharedStrings.xml']
    ? array(xml('xl/sharedStrings.xml').sst?.si).map(text)
    : [];
  if (strings.length > 30000) throw Error('El libro contiene demasiados textos.');
  const epoch = workbook.workbook?.workbookPr?.['@_date1904'];
  if (epoch !== undefined && !['0', '1', 'true', 'false'].includes(epoch))
    throw Error('Calendario Excel desconocido.');
  return {
    date1904: epoch === '1' || epoch === 'true',
    sheets,
    read(sheet: Node, maxRows: number, maxColumns: number, allowFormulas: boolean) {
      const relation = relationships.find((r) => r['@_Id'] === (sheet['@_id'] || sheet['@_r:id']));
      const target = String(relation?.['@_Target'] || '');
      if (!/^(?:\/xl\/|xl\/)?worksheets\/[A-Za-z0-9_.-]+\.xml$/.test(target))
        throw Error('La hoja no tiene una ruta válida.');
      const path = target.replace(/^\//, '');
      const rows = array(
        xml(path.startsWith('xl/') ? path : 'xl/' + path).worksheet?.sheetData?.row,
      );
      if (rows.length > maxRows + 1) throw Error('El libro supera el número de filas permitido.');
      const result: string[][] = [];
      let formulaCells = 0;
      for (const row of rows) {
        const cells = array(row.c);
        if (cells.length > maxColumns) throw Error('El directorio contiene demasiadas columnas.');
        const values: string[] = [];
        const used = new Set<number>();
        for (const cell of cells) {
          if ('f' in cell) {
            formulaCells++;
            if (!allowFormulas) throw Error('No se admiten fórmulas. Pega los datos como valores.');
          }
          const match = String(cell['@_r'] || '').match(/^([A-Z]{1,2})\d+$/);
          if (!match) throw Error('Referencia de celda inválida.');
          let column = 0;
          for (const ch of match[1]) column = column * 26 + ch.charCodeAt(0) - 64;
          column--;
          if (column >= maxColumns || used.has(column))
            throw Error('Columnas repetidas o fuera del directorio.');
          used.add(column);
          const type = cell['@_t'];
          let value: string;
          if (type === 's') {
            const index = Number(text(cell.v));
            if (!Number.isInteger(index) || index < 0 || index >= strings.length)
              throw Error('Texto compartido inválido.');
            value = strings[index];
          } else if (type === 'inlineStr') value = text(cell.is);
          else if (
            type === undefined ||
            type === 'n' ||
            type === 'str' ||
            (maxColumns > 20 && type === 'b')
          )
            value = text(cell.v);
          else throw Error('Solo se admiten celdas de texto o números sin fórmulas.');
          if (value.length > 2000) throw Error('Una celda supera el tamaño permitido.');
          while (values.length <= column) values.push('');
          values[column] = value;
        }
        if (values.some((v) => v.trim())) result.push(values);
      }
      return { name: String(sheet['@_name'] || ''), rows: result, formulaCells };
    },
  };
}
/** Legacy six-field administrative importer retains its 500-row/20-column contract. */
export function readAgencyWorkbook(bytes: Uint8Array): string[][] {
  const book = openWorkbook(bytes);
  return book.read(book.sheets[0], 500, 20, false).rows;
}
/** Named data sheets only; Guia formula text is never executed or used as import instructions. */
export function readCatalogWorkbook(bytes: Uint8Array): CatalogWorkbook {
  const book = openWorkbook(bytes);
  const names = book.sheets.map((s) => String(s['@_name'] || ''));
  if (
    names.length !== 3 ||
    new Set(names).size !== 3 ||
    !['Agencias', 'No_publicadas', 'Guia'].every((name) => names.includes(name))
  )
    throw Error('Se requieren únicamente Agencias, No_publicadas y Guia.');
  const tables = book.sheets.map((sheet) => book.read(sheet, 1000, 64, sheet['@_name'] === 'Guia'));
  if (tables.reduce((n, t) => n + t.rows.length, 0) > 1200)
    throw Error('El libro supera el límite total de filas.');
  return { date1904: book.date1904, tables };
}
