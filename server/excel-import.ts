import { unzipSync, strFromU8 } from 'fflate';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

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
/** Bounded, data-only OpenXML import. No macros, formulas, links, code, or network access. */
export function readAgencyWorkbook(bytes: Uint8Array): string[][] {
  if (bytes.length === 0 || bytes.length > 2 * 1024 * 1024)
    throw new Error('El Excel debe pesar como máximo 2 MB.');
  let files: Record<string, Uint8Array>;
  let total = 0;
  let entries = 0;
  try {
    files = unzipSync(bytes, {
      filter(file) {
        entries++;
        total += file.originalSize;
        if (entries > 120 || total > 8 * 1024 * 1024 || file.originalSize > 2 * 1024 * 1024)
          throw new Error('Límite de descompresión excedido.');
        if (
          file.name.includes('..') ||
          file.name.includes('\\') ||
          file.name.startsWith('/') ||
          /vbaProject|\.bin$/i.test(file.name)
        )
          throw new Error('Contenido Excel no permitido.');
        return file.name.endsWith('.xml') || file.name.endsWith('.rels');
      },
    });
  } catch {
    throw new Error(
      'Excel inválido o demasiado grande al descomprimir. Usa un .xlsx simple de hasta 500 agencias.',
    );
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
  function xml(name: string): Node {
    const file = files[name];
    if (!file) throw new Error('El archivo no contiene un libro Excel válido.');
    const source = strFromU8(file);
    if (/<!DOCTYPE|<!ENTITY/i.test(source))
      throw new Error('No se admiten entidades ni declaraciones externas.');
    if (XMLValidator.validate(source) !== true) throw new Error('El XML del libro no es válido.');
    return parser.parse(source);
  }
  if (/macroEnabled|vbaProject/i.test(strFromU8(files['[Content_Types].xml'] || new Uint8Array())))
    throw new Error('No se admiten macros.');
  const workbook = xml('xl/workbook.xml');
  const first = array(workbook.workbook?.sheets?.sheet)[0];
  if (!first) throw new Error('El libro no tiene hojas.');
  const relationships = array(xml('xl/_rels/workbook.xml.rels').Relationships?.Relationship);
  if (relationships.some((r) => r['@_TargetMode'] === 'External'))
    throw new Error('No se admiten relaciones externas.');
  const relation = relationships.find((r) => r['@_Id'] === (first['@_id'] || first['@_r:id']));
  const target = String(relation?.['@_Target'] || '');
  if (!/^(?:\/xl\/|xl\/)?worksheets\/[A-Za-z0-9_.-]+\.xml$/.test(target))
    throw new Error('La primera hoja no tiene una ruta válida.');
  const name = target.replace(/^\//, '');
  const sheet = xml(name.startsWith('xl/') ? name : 'xl/' + name);
  let strings: string[] = [];
  if (files['xl/sharedStrings.xml']) {
    const shared = array(xml('xl/sharedStrings.xml').sst?.si);
    if (shared.length > 10000) throw new Error('El libro contiene demasiados textos.');
    strings = shared.map(text);
  }
  const rows = array(sheet.worksheet?.sheetData?.row);
  if (rows.length > 501) throw new Error('Importa un máximo de 500 agencias y una cabecera.');
  const result: string[][] = [];
  for (const row of rows) {
    const cells = array(row.c);
    if (cells.length > 20) throw new Error('El directorio contiene demasiadas columnas.');
    const values: string[] = [];
    const used = new Set<number>();
    for (const cell of cells) {
      if ('f' in cell) throw new Error('No se admiten fórmulas. Pega los datos como valores.');
      const ref = String(cell['@_r'] || '');
      const match = ref.match(/^([A-Z]{1,2})\d+$/);
      if (!match) throw new Error('Referencia de celda inválida.');
      let column = 0;
      for (const character of match[1]) column = column * 26 + character.charCodeAt(0) - 64;
      column--;
      if (column > 19 || used.has(column))
        throw new Error('Columnas repetidas o fuera del directorio.');
      used.add(column);
      const type = cell['@_t'];
      let value: string;
      if (type === 's') {
        const index = Number(text(cell.v));
        if (!Number.isInteger(index) || index < 0 || index >= strings.length)
          throw new Error('Texto compartido inválido.');
        value = strings[index];
      } else if (type === 'inlineStr') value = text(cell.is);
      else if (type === undefined || type === 'n' || type === 'str') value = text(cell.v);
      else throw new Error('Solo se admiten celdas de texto o números sin fórmulas.');
      if (value.length > 2000) throw new Error('Una celda supera el tamaño permitido.');
      while (values.length <= column) values.push('');
      values[column] = value;
    }
    if (values.some((v) => v.trim())) result.push(values);
  }
  return result;
}
