import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { DocumentReference } from 'firebase/firestore';

const orden = vi.hoisted(() => [] as unknown[][]);
const setDoc = vi.hoisted(() => vi.fn());
const updateDoc = vi.hoisted(() => vi.fn());
const deleteDoc = vi.hoisted(() => vi.fn());
const logAction = vi.hoisted(() => vi.fn());
vi.mock('../firebase', () => ({ db: {} }));
vi.mock('../utils/audit', () => ({ logAction: (...a: unknown[]) => logAction(...a) }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, coleccion: string, id: string) => `${coleccion}/${id}`,
  setDoc: (...a: unknown[]) => setDoc(...a),
  updateDoc: (...a: unknown[]) => updateDoc(...a),
  deleteDoc: (...a: unknown[]) => deleteDoc(...a),
}));

import { escribirAlta, escribirBorrado, escribirEdicion } from '../utils/publicacion/escritor';

const ref = { id: 'nuevo' } as DocumentReference;

beforeEach(() => {
  orden.length = 0;
  for (const [nombre, espia] of Object.entries({ setDoc, updateDoc, deleteDoc, logAction })) {
    espia.mockReset().mockImplementation(async (...a: unknown[]) => { orden.push([nombre, ...a]); });
  }
});

describe('escritor central con la revisión apagada', () => {
  it('el alta escribe, avisa y audita, en ese orden', async () => {
    const r = await escribirAlta('bibliografia', ref, { Autores: 'Ana' }, false, () => { orden.push(['alEscribir']); });
    expect(r).toEqual({ modo: 'publicado' });
    expect(orden).toEqual([
      ['setDoc', ref, { Autores: 'Ana' }],
      ['alEscribir'],
      ['logAction', 'CREATE', 'bibliografia', 'nuevo', { Autores: 'Ana' }],
    ]);
  });

  it('la edición actualiza y audita los datos nuevos', async () => {
    const r = await escribirEdicion('salarios', 's1', { 'Año': 1650 }, { id: 's1', 'Año': 1649 }, false);
    expect(r).toEqual({ modo: 'publicado' });
    expect(orden).toEqual([
      ['updateDoc', 'salarios/s1', { 'Año': 1650 }],
      ['logAction', 'EDIT', 'salarios', 's1', { 'Año': 1650 }],
    ]);
  });

  it('el borrado elimina y audita el registro anterior', async () => {
    const antes = { id: 'c1', 'Sigla Compañía': 'AB' };
    const r = await escribirBorrado('companias', 'c1', antes, false);
    expect(r).toEqual({ modo: 'publicado' });
    expect(orden).toEqual([
      ['deleteDoc', 'companias/c1'],
      ['logAction', 'DELETE', 'companias', 'c1', antes],
    ]);
  });

  it.each([
    ['alta', setDoc, () => escribirAlta('documentos', ref, {}, false)],
    ['edición', updateDoc, () => escribirEdicion('documentos', 'd1', {}, {}, false)],
    ['borrado', deleteDoc, () => escribirBorrado('documentos', 'd1', {}, false)],
  ])('si falla la escritura (%s) no audita y propaga el error', async (_nombre, espia, accion) => {
    espia.mockRejectedValue(new Error('denegado'));
    await expect(accion()).rejects.toThrow('denegado');
    expect(logAction).not.toHaveBeenCalled();
  });
});
