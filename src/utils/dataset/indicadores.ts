/** «Identificación de indicadores» en las descargas de consulta (no forma parte del ZIP del dataset). */
import { canonizarReferencia, resolverCompania, siglaParaExportar } from '../referenciaCompania';
import { CAMPOS_DATASET, type CampoDataset } from './campos';
import { transaccionXml, type Enlaces } from './enlaces';
import { asignarNombresUnicos, sanearNombreArchivo } from './nombres';
import { esRegistro } from './orden';
import { ordenarPorIndicador } from './porUnidad';
import { crearAvisos, type Registro } from './tipos';
import { atributoXml, cabeceraXml, camposXml, CIERRE_XML } from './xml';

export const SECCION_INDICADORES = 'Identificación de indicadores';
export const SIN_CATEGORIA = 'Sin categoría';

/** Lista blanca de campos; los nombres de elemento son los del volcado XML (`backup.ts`). */
export const CAMPOS_INDICADORES: readonly CampoDataset[] = [
  { campo: 'Ciudad', elemento: 'city', etiqueta: 'Ciudad' },
  { campo: 'Años', elemento: 'years', etiqueta: 'Años' },
  { campo: 'Concepto', elemento: 'concept', etiqueta: 'Concepto' },
  { campo: 'Monto', elemento: 'amount', etiqueta: 'Monto' },
  { campo: 'Nota', elemento: 'note', etiqueta: 'Nota' },
];

export const CAMPOS_ENCABEZADO_INDICADORES: readonly CampoDataset[] = [
  { campo: 'Categorías', elemento: 'categories', etiqueta: 'Categorías' },
];

function companiaXml(referencia: unknown, companias: Registro[]): string {
  if (canonizarReferencia(referencia) === '') return '';
  const compania = resolverCompania(referencia, companias);
  if (compania) return '      <company>\n' + camposXml(CAMPOS_DATASET.companias.slice(0, 2), compania, 4) + '      </company>\n';
  return (
    `      <company${atributoXml('found', 'false')}>\n` +
    camposXml([CAMPOS_DATASET.companias[0]], { 'Sigla Compañía': siglaParaExportar(referencia, companias) }, 4) +
    '      </company>\n'
  );
}

/** Un archivo XML por categoría; los registros sin categoría van en un archivo final. */
export function generarCarpetaIndicadores(
  indicadores: Registro[],
  companias: Registro[],
  enlaces: Enlaces,
  generadoEn: Date,
): Array<{ nombre: string; unidad: string; registros: number; contenido: string }> {
  const porCategoria = new Map<string, Registro[]>();
  const sinCategoria: Registro[] = [];
  for (const r of indicadores.filter(esRegistro)) {
    const categoria = String(r['Categorías'] ?? '').normalize('NFC').trim();
    if (categoria === '') {
      sinCategoria.push(r);
      continue;
    }
    const lista = porCategoria.get(categoria);
    if (lista) lista.push(r);
    else porCategoria.set(categoria, [r]);
  }

  const grupos = Array.from(porCategoria, ([nombre, lista]) => ({ nombre, lista, huerfano: false }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  if (sinCategoria.length > 0) grupos.push({ nombre: SIN_CATEGORIA, lista: sinCategoria, huerfano: true });

  const nombres = asignarNombresUnicos(grupos.map((g) => sanearNombreArchivo(g.nombre)));
  return grupos.map((g, i) => {
    let contenido = cabeceraXml({ seccion: SECCION_INDICADORES, unidad: g.nombre, registros: g.lista.length, generadoEn });
    if (!g.huerfano) {
      contenido += '  <category>\n' + camposXml(CAMPOS_ENCABEZADO_INDICADORES, { Categorías: g.nombre }, 2) + '  </category>\n';
    }
    contenido += '  <indicators>\n';
    for (const r of ordenarPorIndicador(g.lista)) {
      contenido += '    <indicator>\n';
      if (g.huerfano) contenido += camposXml(CAMPOS_ENCABEZADO_INDICADORES, { Categorías: '' }, 3);
      contenido +=
        camposXml(CAMPOS_INDICADORES, r, 3) +
        companiaXml(r['Sigla Compañía'], companias) +
        transaccionXml(r['Transacción'], enlaces, 3, crearAvisos()) +
        '    </indicator>\n';
    }
    contenido += '  </indicators>\n' + CIERRE_XML;
    return { nombre: nombres[i], unidad: g.nombre, registros: g.lista.length, contenido };
  });
}
