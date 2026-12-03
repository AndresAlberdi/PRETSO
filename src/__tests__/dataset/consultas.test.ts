import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { construirIndice } from '../../utils/busquedaGuia/indiceBusqueda';
import { COLECCIONES_INDICE } from '../../utils/busquedaGuia/cargaIndice';
import {
  archivosDeColeccion,
  blobConsulta,
  datosDesdeIndice,
  datosVacios,
  nombreDescarga,
  unidadConsulta,
  type ColeccionConsulta,
} from '../../utils/dataset/consultas';

vi.mock('../../firebase', () => ({ db: {} }));

const FECHA = new Date('2026-12-03T12:00:00.000Z');

const datos = () => ({
  ...datosVacios(),
  companias: [
    { 'Indicador de registro': 7, 'Sigla Compañía': 'GA-JR', 'Nombre Compañía': 'Compañía de Alarcón' },
    { 'Indicador de registro': 8, 'Sigla Compañía': 'VA', 'Nombre Compañía': 'Compañía de Vargas' },
  ],
});

function parsear(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
  return doc;
}

describe('archivosDeColeccion', () => {
  it('caja: solo salen los registros pasados y el encabezado se resuelve con todas las compañías', () => {
    const d = { ...datos(), manejo_de_caja: [{ 'Sigla Compañía': 7, Ciudad: 'Potosí' }, { 'Sigla Compañía': 8, Ciudad: 'Lima' }] };
    const archivos = archivosDeColeccion('manejo_de_caja', [d.manejo_de_caja[1]], d, FECHA, 'U');
    expect(archivos.map((a) => a.ruta)).toEqual(['Manejo de caja/VA.xml']);
    expect(archivos[0].registros).toBe(1);
    expect(archivos[0].contenido).toContain('Compañía de Vargas');
    expect(archivos[0].contenido).not.toContain('Potosí');
  });

  it('transacciones: con «Num» repetido sale el registro filtrado y no otro', () => {
    const d = { ...datosVacios(), transacciones: [{ Num: 4, Noticia: 'la-oculta' }, { Num: 4, Noticia: 'la-filtrada' }] };
    const [a] = archivosDeColeccion('transacciones', [d.transacciones[1]], d, FECHA, 'U');
    expect(a.contenido).toContain('la-filtrada');
    expect(a.contenido).not.toContain('la-oculta');
  });

  it('los campos retirados no aparecen', () => {
    const d = datos();
    const [caja] = archivosDeColeccion('manejo_de_caja', [{ 'Sigla Compañía': 7, 'Datos sobre normativa de manejo de caja': 'retirado-uno' }], d, FECHA, 'U');
    const [salarios] = archivosDeColeccion('salarios', [{ 'Sigla Compañía': 7, 'Días de ración en un año': 'retirado-dos' }], d, FECHA, 'U');
    expect(caja.contenido).not.toContain('retirado-uno');
    expect(salarios.contenido).not.toContain('retirado-dos');
  });

  it('la unidad llega a <unit> escapada', () => {
    const [a] = archivosDeColeccion('bibliografia', [{ Autores: 'X' }], datosVacios(), FECHA, unidadConsulta('a&b'));
    expect(a.ruta).toBe('Bibliografía/Bibliografía.xml');
    expect(a.contenido).toContain('<unit>Resultados de la consulta «a&amp;b»</unit>');
    expect(unidadConsulta(null)).toBe('Resultados de la consulta');
  });

  it('todo XML generado es válido, también con <, & y caracteres de control', () => {
    const sucio = 'a < b & c \u0001\u0000 d';
    const registro = {
      'Sigla Compañía': 7, 'Nombre Compañía': sucio, Ciudad: sucio, 'Año': 1600, 'Años': sucio, Concepto: sucio,
      'Categorías': sucio, Autores: sucio, Num: 1, Noticia: sucio, Doc: 1, Documento: sucio, 'Transacción': 1,
    };
    const d = { ...datos(), transacciones: [registro], documentos: [registro] };
    const colecciones: ColeccionConsulta[] = [
      'manejo_de_caja', 'salarios', 'corpus_christi', 'indicadores', 'companias', 'bibliografia', 'transacciones', 'documentos',
    ];
    for (const c of colecciones) {
      const archivos = archivosDeColeccion(c, [registro], d, FECHA, unidadConsulta(sucio));
      expect(archivos).toHaveLength(1);
      parsear(archivos[0].contenido);
    }
  });
});

describe('blobConsulta y nombreDescarga', () => {
  const archivo = { ruta: 'Manejo de caja/VA.xml', contenido: '<a/>', registros: 1 };

  it('«xml» exige exactamente un archivo', async () => {
    await expect(blobConsulta([], 'xml', FECHA)).rejects.toThrow('La descarga XML esperaba un solo archivo');
    await expect(blobConsulta([archivo, archivo], 'xml', FECHA)).rejects.toThrow('La descarga XML esperaba un solo archivo');
    const blob = await blobConsulta([archivo], 'xml', FECHA);
    expect(blob.type).toBe('application/xml;charset=utf-8');
  });

  it('«zip» contiene las rutas', async () => {
    const blob = await blobConsulta([archivo], 'zip', FECHA);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    expect(Object.keys(zip.files)).toContain('Manejo de caja/VA.xml');
  });

  it('sanea las partes del nombre', () => {
    expect(nombreDescarga(['busqueda', 'a/b:c'], new Date('2026-12-03T23:30:00Z'), 'zip')).toBe('PRETSO_busqueda_a-b-c_2026-12-03.zip');
  });
});

describe('fuente de datos', () => {
  it('datosDesdeIndice devuelve exactamente las 8 colecciones, sin logs ni users', () => {
    const d = datosDesdeIndice(construirIndice({ companias: [{ id: 'c' }], logs: [{ id: 'l' }], users: [{ id: 'u' }] }));
    expect(Object.keys(d).sort()).toEqual([...COLECCIONES_INDICE].sort());
    expect(d.companias).toHaveLength(1);
  });

  it('el índice no lee logs ni users', () => {
    expect(COLECCIONES_INDICE).not.toContain('logs');
    expect(COLECCIONES_INDICE).not.toContain('users');
  });
});
