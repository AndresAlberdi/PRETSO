import { beforeEach, describe, expect, it, vi } from 'vitest';

type Doc = Record<string, unknown>;
type Ref = { ruta: string; id: string };
const estado = vi.hoisted(() => ({ base: {} as Record<string, Record<string, Doc>>, n: 0 }));
const tx = vi.hoisted(() => ({ set: vi.fn(), update: vi.fn(), delete: vi.fn() }));
const updateDoc = vi.hoisted(() => vi.fn());
const invalidarIndice = vi.hoisted(() => vi.fn());
const antesDeTransaccion = vi.hoisted(() => vi.fn());

const instantanea = vi.hoisted(() => (r: { ruta: string; id: string }) => ({
  data: () => estado.base[r.ruta]?.[r.id],
}));

vi.mock('../firebase', () => ({ db: {}, auth: { currentUser: { email: 'revisor@example.com' } } }));
vi.mock('../utils/busquedaGuia/cargaIndice', () => ({ invalidarIndice }));
vi.mock('firebase/firestore', () => {
  const consulta = (nombre: string, filtros: [string, unknown][] = []) => ({ nombre, filtros });
  return {
    collection: (_db: unknown, nombre: string) => consulta(nombre),
    query: (c: { nombre: string }, ...f: [string, unknown][]) => consulta(c.nombre, f),
    where: (campo: string, _op: string, valor: unknown) => [campo, valor],
    doc: (a: { nombre?: string }, ruta?: string, id?: string) =>
      ruta === undefined ? { ruta: a.nombre, id: `nuevo-${++estado.n}` } : { ruta, id },
    getDoc: async (r: Ref) => instantanea(r),
    getDocs: async (c: { nombre: string; filtros: [string, unknown][] }) => {
      const docs = Object.entries(estado.base[c.nombre] ?? {})
        .filter(([, d]) => c.filtros.every(([k, v]) => d[k] === v))
        .map(([id, d]) => ({ id, data: () => d }));
      return { docs, size: docs.length, empty: docs.length === 0 };
    },
    runTransaction: async (_db: unknown, fn: (t: unknown) => Promise<void>) => {
      antesDeTransaccion();
      await fn({ get: async (r: Ref) => instantanea(r), ...tx });
    },
    serverTimestamp: () => 'ahora',
    updateDoc: (...a: unknown[]) => updateDoc(...a),
    addDoc: vi.fn(), setDoc: vi.fn(), deleteDoc: vi.fn(), writeBatch: vi.fn(),
  };
});

import { descartarPropuesta, publicarPropuesta, MENSAJE_CONFLICTO, MENSAJE_NO_PENDIENTE, MENSAJE_COMPANIA_NO_PUBLICADA } from '../utils/publicacion/publicar';
import { diferencias } from '../utils/publicacion/diferencias';

const propuesta = (extra: Doc) => ({
  tipo: 'alta', coleccion: 'bibliografia', registroId: 'r1', datos: { Autores: 'Ana' }, antes: null,
  estado: 'pendiente', autor: 'autor@example.com', ...extra,
});
const proponer = (extra: Doc) => { estado.base.propuestas = { p1: propuesta(extra) }; };
const sinEscrituras = () => {
  for (const f of [tx.set, tx.update, tx.delete, invalidarIndice]) expect(f).not.toHaveBeenCalled();
};

beforeEach(() => {
  estado.n = 0;
  estado.base = {
    transacciones: { t1: { Num: 1, Doc1: 4 } },
    documentos: { d1: { Doc: 4 } },
    companias: { c1: { 'Indicador de registro': 1, 'Sigla Compañía': 'AB' } },
  };
  for (const f of [tx.set, tx.update, tx.delete, updateDoc, invalidarIndice, antesDeTransaccion]) f.mockReset();
});

describe('publicarPropuesta', () => {
  it('publica un alta sin campos retirados, con estado y bitácora en la transacción', async () => {
    proponer({
      coleccion: 'manejo_de_caja',
      datos: { Ciudad: 'Sevilla', 'Transacción': 1, 'Sigla Compañía': 1, 'Indicador de registro': 2, 'Datos sobre normativa de manejo de caja': 'no' },
    });
    await publicarPropuesta('p1');
    const registro = { Ciudad: 'Sevilla', 'Transacción': 1, 'Sigla Compañía': 1, 'Indicador de registro': 2 };
    expect(tx.set.mock.calls[0]).toEqual([{ ruta: 'manejo_de_caja', id: 'r1' }, registro]);
    expect(tx.update.mock.calls[0]).toEqual([{ ruta: 'propuestas', id: 'p1' }, { estado: 'publicada', revisadaPor: 'revisor@example.com', revisadaEn: 'ahora' }]);
    expect(tx.set.mock.calls[1][1]).toEqual({
      action: 'CREATE', collection: 'manejo_de_caja', recordId: 'r1', user: 'revisor@example.com', timestamp: 'ahora',
      details: { propuestaId: 'p1', propuestoPor: 'autor@example.com', registro },
    });
    expect(invalidarIndice).toHaveBeenCalledTimes(1);
  });

  it('publica una edición como actualización de campos, comparando «antes» sin id', async () => {
    estado.base.bibliografia = { r1: { Autores: 'Ana', Nota: 'x' } };
    proponer({ tipo: 'edicion', datos: { Autores: 'Eva' }, antes: { Nota: 'x', Autores: 'Ana' } });
    await publicarPropuesta('p1');
    expect(tx.set).toHaveBeenCalledTimes(1);
    expect(tx.update.mock.calls[0]).toEqual([{ ruta: 'bibliografia', id: 'r1' }, { Autores: 'Eva' }]);
    expect(tx.set.mock.calls[0][1]).toMatchObject({ action: 'EDIT' });
  });

  it('publica un borrado y deja en la bitácora el registro anterior', async () => {
    estado.base.bibliografia = { r1: { Autores: 'Ana' } };
    proponer({ tipo: 'borrado', datos: null, antes: { Autores: 'Ana' } });
    await publicarPropuesta('p1');
    expect(tx.delete).toHaveBeenCalledWith({ ruta: 'bibliografia', id: 'r1' });
    expect(tx.set.mock.calls[0][1]).toMatchObject({ action: 'DELETE', details: { registro: { Autores: 'Ana' } } });
  });

  it.each([
    ['alta cuyo destino ya existe', {}, { Autores: 'Otra' }],
    ['edición de un registro que cambió', { tipo: 'edicion', antes: { Autores: 'Ana' } }, { Autores: 'Ana', Extra: 1 }],
    ['edición con otro tipo de dato', { tipo: 'edicion', antes: { Autores: '1' } }, { Autores: 1 }],
    ['borrado de un registro que ya no existe', { tipo: 'borrado', datos: null, antes: { Autores: 'Ana' } }, undefined],
  ])('bloquea por conflicto: %s', async (_caso, extra, actual) => {
    estado.base.bibliografia = actual ? { r1: actual } : {};
    proponer(extra);
    await expect(publicarPropuesta('p1')).rejects.toThrow(MENSAJE_CONFLICTO);
    sinEscrituras();
  });

  it('ventana de concurrencia documentada: una referencia retirada tras comprobarla no frena la publicación', async () => {
    proponer({ coleccion: 'indicadores', datos: { 'Transacción': 1 } });
    antesDeTransaccion.mockImplementation(() => { estado.base.transacciones = {}; });
    await publicarPropuesta('p1');
    expect(antesDeTransaccion).toHaveBeenCalledTimes(1);
    expect(tx.set.mock.calls[0]).toEqual([{ ruta: 'indicadores', id: 'r1' }, { 'Transacción': 1 }]);
  });

  it('no publica una propuesta que ya no está pendiente', async () => {
    proponer({ estado: 'descartada' });
    await expect(publicarPropuesta('p1')).rejects.toThrow(MENSAJE_NO_PENDIENTE);
    sinEscrituras();
  });

  it.each([
    ['transacción sin publicar', 'indicadores', { 'Transacción': 9 }, 'No se puede publicar: la transacción N.º 9 aún no está publicada.'],
    ['documento sin publicar', 'transacciones', { Num: 2, Doc1: 4, Doc10: 8 }, 'No se puede publicar: el documento N.º 8 aún no está publicado.'],
    ['compañía sin publicar', 'corpus_christi', { 'Compañía': 1, Compañía2: 7 }, MENSAJE_COMPANIA_NO_PUBLICADA],
    ['código repetido', 'transacciones', { Num: '1.0' }, 'No se puede publicar: ya existe un registro con el código 1.'],
    ['sigla repetida', 'companias', { 'Indicador de registro': 2, 'Sigla Compañía': 'ab' }, 'Ya existe una compañía con la sigla «AB». Use una sigla distinta.'],
  ])('bloquea un alta con %s', async (_caso, coleccion, datos, mensaje) => {
    proponer({ coleccion, datos });
    await expect(publicarPropuesta('p1')).rejects.toThrow(mensaje);
    sinEscrituras();
  });

  it('una edición no exige las referencias heredadas que no cambia', async () => {
    const antes = { 'Transacción': 99, Nota: 'a' };
    estado.base.indicadores = { r1: antes };
    proponer({ tipo: 'edicion', coleccion: 'indicadores', antes, datos: { 'Transacción': 99, Nota: 'b' } });
    await publicarPropuesta('p1');
    expect(tx.update).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['transacciones', { Num: 1 }, 'indicadores', { 'Transacción': 1 }, 'vinculada a 1 registro(s) en Indicadores'],
    ['documentos', { Doc: 4 }, 'documentos', { Doc: 4 }, 'vinculado a 1 transacción(es)'],
    ['companias', { 'Indicador de registro': 1, 'Sigla Compañía': 'AB' }, 'salarios', { 'Sigla Compañía': 1 }, '1 en Remuneraciones'],
  ])('bloquea el borrado en %s si hay registros vinculados', async (coleccion, antes, vinculada, vinculo, mensaje) => {
    estado.base[vinculada] = { ...estado.base[vinculada], v: vinculo };
    estado.base[coleccion] = { ...estado.base[coleccion], r1: antes };
    proponer({ tipo: 'borrado', coleccion, datos: null, antes });
    await expect(publicarPropuesta('p1')).rejects.toThrow(mensaje);
    sinEscrituras();
  });
});

describe('descartarPropuesta', () => {
  it.each([['', {}], ['   ', {}], [' Repetida ', { motivo: 'Repetida' }]])('motivo «%s»', async (motivo, extra) => {
    await descartarPropuesta('p1', motivo);
    expect(updateDoc).toHaveBeenCalledWith({ ruta: 'propuestas', id: 'p1' }, { estado: 'descartada', revisadaPor: 'revisor@example.com', revisadaEn: 'ahora', ...extra });
    expect(updateDoc.mock.calls[0][1]).toStrictEqual({ estado: 'descartada', revisadaPor: 'revisor@example.com', revisadaEn: 'ahora', ...extra });
  });

  it('admite 500 caracteres y rechaza 501', async () => {
    await descartarPropuesta('p1', 'a'.repeat(500));
    await expect(descartarPropuesta('p1', 'a'.repeat(501))).rejects.toThrow('500 caracteres');
    expect(updateDoc).toHaveBeenCalledTimes(1);
  });
});

describe('diferencias', () => {
  const p = (extra: Doc) => propuesta(extra) as never;

  it('muestra todo lo que cambia, incluso lo que a la vista parecería igual', () => {
    const r = diferencias(
      p({ tipo: 'edicion', datos: { A: '', B: 7, C: 'igual', D: null, E: 'a ' } }),
      { A: 'x', B: '7', C: 'igual', E: 'a', F: 'se conserva' }, [],
    );
    expect(r.map(d => [d.campo, d.actual, d.propuesto])).toEqual([
      ['A', 'x', '(vacío)'],
      ['B', '7 (texto)', '7 (número)'],
      ['D', '(no existe)', '(sin valor)'],
      ['E', 'a', 'a  (difiere del actual en espacios o en el dato guardado)'],
    ]);
  });

  it('muestra la sigla de las referencias a compañías y omite los campos retirados', () => {
    const r = diferencias(
      p({ coleccion: 'manejo_de_caja', datos: { 'Sigla Compañía': 1, 'Datos sobre normativa de manejo de caja': 'no' } }),
      undefined, [{ 'Indicador de registro': 1, 'Sigla Compañía': 'AB' }],
    );
    expect(r).toEqual([{ campo: 'Sigla Compañía', etiqueta: 'Compañía', actual: '(no existe)', propuesto: 'AB' }]);
  });

  it('en un borrado muestra todos los campos actuales', () => {
    const r = diferencias(p({ tipo: 'borrado', datos: null }), { Autores: 'Ana', Nota: null }, []);
    expect(r.map(d => d.propuesto)).toEqual(['(se elimina)', '(se elimina)']);
  });
});
