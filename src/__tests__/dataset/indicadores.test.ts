import { describe, expect, it } from 'vitest';
import { construirEnlaces } from '../../utils/dataset/enlaces';
import { generarCarpetaIndicadores, SECCION_INDICADORES, SIN_CATEGORIA } from '../../utils/dataset/indicadores';

const FECHA = new Date('2026-12-03T12:00:00.000Z');
const companias = [{ 'Indicador de registro': 7, 'Sigla Compañía': 'GA-JR', 'Nombre Compañía': 'Compañía de Alarcón' }];
const enlaces = construirEnlaces({
  transacciones: [{ Num: 12, Noticia: 'Noticia doce', Doc1: 3 }],
  documentos: [{ Doc: 3, Documento: 'Texto tres' }],
});

function parsear(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
  return doc;
}
const textos = (doc: Document, tag: string) => Array.from(doc.getElementsByTagName(tag)).map((e) => e.textContent);
const generar = (registros: Record<string, unknown>[]) => generarCarpetaIndicadores(registros, companias, enlaces, FECHA);

describe('generarCarpetaIndicadores', () => {
  it('agrupa por categoría sin espacios, deja «Sin categoría» al final y no repite nombres', () => {
    const r = generar([
      { Concepto: 'sin' },
      { 'Categorías': 'Vestuario ', Concepto: 'a' },
      { 'Categorías': 'Comida', Concepto: 'b', 'Indicador de registro': 2 },
      { 'Categorías': ' Comida', Concepto: 'c', 'Indicador de registro': 1 },
      { 'Categorías': 'comida', Concepto: 'd' },
    ]);
    expect(r.map((a) => a.unidad)).toContain('Vestuario');
    expect(r.at(-1)?.unidad).toBe(SIN_CATEGORIA);
    expect(new Set(r.map((a) => a.nombre.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase())).size).toBe(r.length);
    const comida = r.find((a) => a.unidad === 'Comida')!;
    expect(textos(parsear(comida.contenido), 'concept')).toEqual(['c', 'b']);
    expect(textos(parsear(comida.contenido), 'section')).toEqual([SECCION_INDICADORES]);
    expect(parsear(comida.contenido).getElementsByTagName('category')).toHaveLength(1);
    const huerfano = parsear(r.at(-1)!.contenido);
    expect(huerfano.getElementsByTagName('category')).toHaveLength(0);
    expect(huerfano.getElementsByTagName('categories')).toHaveLength(1);
  });

  it('compañía resuelta, no encontrada y ausente', () => {
    const [resuelta] = generar([{ 'Categorías': 'A', 'Sigla Compañía': 7 }]);
    const c = parsear(resuelta.contenido).getElementsByTagName('company')[0];
    expect(c.getAttribute('found')).toBeNull();
    expect(Array.from(c.children).map((e) => e.textContent)).toEqual(['GA-JR', 'Compañía de Alarcón']);

    const [perdida] = generar([{ 'Categorías': 'A', 'Sigla Compañía': 99 }]);
    const p = parsear(perdida.contenido).getElementsByTagName('company')[0];
    expect(p.getAttribute('found')).toBe('false');
    expect(p.textContent?.trim()).toBe('Compañía no encontrada');

    const [sin] = generar([{ 'Categorías': 'A', 'Sigla Compañía': '' }]);
    expect(parsear(sin.contenido).getElementsByTagName('company')).toHaveLength(0);
  });

  it('anida la transacción con sus documentos', () => {
    const [a] = generar([{ 'Categorías': 'A', 'Transacción': 12 }]);
    const tx = parsear(a.contenido).getElementsByTagName('transaction')[0];
    expect(tx.getElementsByTagName('transaction_news')[0].textContent).toBe('Noticia doce');
    expect(tx.getElementsByTagName('document_text')[0].textContent).toBe('Texto tres');
  });

  it('no incluye campos ajenos a la lista blanca', () => {
    const [a] = generar([{ 'Categorías': 'A', 'Indicador de registro': 4321, id: 'secreto-id', Otro: 'ajeno' }]);
    expect(a.contenido).not.toContain('4321');
    expect(a.contenido).not.toContain('secreto-id');
    expect(a.contenido).not.toContain('ajeno');
  });
});
