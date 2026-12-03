import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';

const estado = vi.hoisted(() => ({
  admin: { isAdmin: true, isEditMode: true, isReviewer: false, revisionPrevia: true },
  colecciones: {} as Record<string, any[]>,
}));
const setDoc = vi.hoisted(() => vi.fn());
const updateDoc = vi.hoisted(() => vi.fn());
const deleteDoc = vi.hoisted(() => vi.fn());
const getDocs = vi.hoisted(() => vi.fn());
const getDoc = vi.hoisted(() => vi.fn());
const logAction = vi.hoisted(() => vi.fn());
const contador = vi.hoisted(() => ({ n: 0 }));

type Consulta = { nombre: string; filtros: [string, unknown][] };

vi.mock('../firebase', () => ({ db: {}, auth: { currentUser: { email: 'admin@example.com' } } }));
vi.mock('../utils/audit', () => ({ logAction: (...a: unknown[]) => logAction(...a) }));
vi.mock('../context/AdminContext', () => ({ useAdmin: () => estado.admin }));
vi.mock('react-router', () => ({
  useNavigate: () => vi.fn(),
  useLocation: () => ({ pathname: '/x', search: '', state: null }),
}));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, nombre: string) => ({ nombre, filtros: [] }),
  query: (c: Consulta, ...filtros: [string, unknown][]) => ({ nombre: c.nombre, filtros }),
  where: (campo: string, _op: string, valor: unknown) => [campo, valor],
  doc: (a: { nombre?: string }, coleccion?: string, id?: string) =>
    coleccion === undefined
      ? { id: `id-${++contador.n}`, ruta: a.nombre }
      : { id, ruta: coleccion },
  getDocs: (c: Consulta) => getDocs(c),
  getDoc: (ref: unknown) => getDoc(ref),
  setDoc: (...a: unknown[]) => setDoc(...a),
  updateDoc: (...a: unknown[]) => updateDoc(...a),
  deleteDoc: (...a: unknown[]) => deleteDoc(...a),
  addDoc: vi.fn(),
  writeBatch: vi.fn(),
  serverTimestamp: () => 'ahora',
}));

import GenericCreateModal from '../components/GenericCreateModal';
import GenericEditModal from '../components/GenericEditModal';
import Bibliografia from '../pages/Bibliografia';
import Indicadores from '../pages/Indicadores';
import { escribirAlta, escribirBorrado, escribirEdicion } from '../utils/publicacion/escritor';
import { CambioPendienteError } from '../utils/publicacion/propuestas';

const filas = (docs: any[]) => ({
  docs: docs.map(d => ({ id: d.id, data: () => { const { id: _id, ...resto } = d; return resto; } })),
});
const AVISO = 'El cambio quedó pendiente de revisión; se verá en el corpus cuando se publique.';
const consultasDePropuestas = () => getDocs.mock.calls.filter(([c]) => c.nombre === 'propuestas');

beforeEach(() => {
  contador.n = 0;
  estado.admin = { isAdmin: true, isEditMode: true, isReviewer: false, revisionPrevia: true };
  estado.colecciones = {
    bibliografia: [{ id: 'b1', Autores: 'Ana', 'Referencias bibliográficas': 'Ref', Nota: 'x' }],
    indicadores: [{ id: 'i1', 'Indicador de registro': 1, 'Categorías': 'Pan' }],
    documentos: [{ id: 'd1', Doc: 4, Documento: 'uno' }],
    companias: [{ id: 'c1', 'Indicador de registro': 1, 'Sigla Compañía': 'AB' }],
    propuestas: [],
  };
  getDocs.mockReset().mockImplementation(async (c: Consulta) =>
    filas((estado.colecciones[c.nombre] ?? []).filter(d => c.filtros.every(([k, v]) => d[k] === v))));
  getDoc.mockReset().mockImplementation(async (ref: { ruta: string; id: string }) => {
    const d = estado.colecciones[ref.ruta]?.find(x => x.id === ref.id);
    return { data: () => d && Object.fromEntries(Object.entries(d)) };
  });
  setDoc.mockReset().mockResolvedValue(undefined);
  updateDoc.mockReset().mockResolvedValue(undefined);
  deleteDoc.mockReset().mockResolvedValue(undefined);
  logAction.mockReset().mockResolvedValue(undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const sinEscrituraPublicada = () => {
  expect(updateDoc).not.toHaveBeenCalled();
  expect(deleteDoc).not.toHaveBeenCalled();
  expect(logAction).not.toHaveBeenCalled();
};

describe('escritor con la revisión activa', () => {
  it('el alta crea solo la propuesta en la colección raíz, con la forma exacta', async () => {
    const r = await escribirAlta('bibliografia', { id: 'reservado' } as never, { Autores: 'Ana' }, true);
    expect(r).toEqual({ modo: 'propuesto', propuestaId: 'id-1' });
    expect(setDoc).toHaveBeenCalledTimes(1);
    expect(setDoc.mock.calls[0]).toEqual([{ id: 'id-1', ruta: 'propuestas' }, {
      tipo: 'alta', coleccion: 'bibliografia', registroId: 'reservado', datos: { Autores: 'Ana' },
      antes: null, estado: 'pendiente', autor: 'admin@example.com', creadaEn: 'ahora',
    }]);
    sinEscrituraPublicada();
  });

  it('la edición y el borrado guardan en «antes» el registro almacenado, sin id', async () => {
    const fila = { id: 'b1', Autores: 'Ana', Nota: '' };
    await escribirEdicion('bibliografia', 'b1', { Autores: 'Eva' }, fila, true);
    await escribirBorrado('bibliografia', 'b1', { ...fila }, true);
    const antes = { Autores: 'Ana', 'Referencias bibliográficas': 'Ref', Nota: 'x' };
    expect(setDoc.mock.calls[0][1]).toMatchObject({ tipo: 'edicion', datos: { Autores: 'Eva' }, antes });
    expect(setDoc.mock.calls[0][1].antes).not.toHaveProperty('id');
    expect(setDoc.mock.calls[1][1]).toMatchObject({ tipo: 'borrado', datos: null, antes });
    sinEscrituraPublicada();
  });

  it('bloquea si ya hay un cambio pendiente sobre el registro', async () => {
    estado.colecciones.propuestas = [{ id: 'otra', coleccion: 'bibliografia', registroId: 'b1', estado: 'pendiente' }];
    await expect(escribirBorrado('bibliografia', 'b1', {}, true)).rejects.toBeInstanceOf(CambioPendienteError);
    expect(setDoc).not.toHaveBeenCalled();
  });

  it('el reintento reutiliza el id de la propuesta', async () => {
    setDoc.mockRejectedValueOnce(new Error('sin red'));
    const fila = { id: 'b1' };
    await expect(escribirEdicion('bibliografia', 'b1', { Autores: 'Eva' }, fila, true)).rejects.toThrow('sin red');
    await escribirEdicion('bibliografia', 'b1', { Autores: 'Eva' }, fila, true);
    expect(setDoc.mock.calls[1][0].id).toBe(setDoc.mock.calls[0][0].id);
  });

  it('si el intento fallido sí se guardó, el reintento igual no vuelve a escribir y uno distinto se bloquea', async () => {
    const fila = { id: 'b1' };
    const ref = { id: 'reservado' } as never;
    for (const [registroId, accion] of [
      ['b1', (datos: object) => escribirEdicion('bibliografia', 'b1', datos, fila, true)],
      ['reservado', (datos: object) => escribirAlta('bibliografia', ref, datos, true)],
    ] as const) {
      setDoc.mockReset().mockImplementationOnce(async (r: { id: string }, p: Record<string, unknown>) => {
        estado.colecciones.propuestas = [{ ...p, id: r.id, registroId }];
        throw new Error('se perdió la respuesta');
      });
      await expect(accion({ Autores: 'Eva' })).rejects.toThrow('se perdió');
      await expect(accion({ Autores: 'Otra' })).rejects.toBeInstanceOf(CambioPendienteError);
      await expect(accion({ Autores: 'Eva' })).resolves.toMatchObject({ modo: 'propuesto' });
      expect(setDoc).toHaveBeenCalledTimes(1);
      estado.colecciones.propuestas = [];
    }
  });

  it('dos llamadas simultáneas producen una sola propuesta', async () => {
    const fila = { id: 'b1' };
    const [a, b] = await Promise.all([
      escribirBorrado('bibliografia', 'b1', fila, true),
      escribirBorrado('bibliografia', 'b1', fila, true),
    ]);
    expect(a).toEqual(b);
    expect(setDoc).toHaveBeenCalledTimes(1);
  });
});

describe('formularios con la revisión activa', () => {
  const abrirAlta = async (coleccion: 'documentos' | 'companias') => {
    const props = { onCreated: vi.fn(), onProposed: vi.fn(), onClose: vi.fn() };
    render(<GenericCreateModal collectionName={coleccion} {...props} />);
    await waitFor(() => expect(screen.queryByText('Cargando opciones...')).toBeNull());
    return props;
  };

  it('el alta numera tras las altas pendientes, envía a revisión y no entrega el registro', async () => {
    estado.colecciones.propuestas = [
      { id: 'p1', coleccion: 'documentos', registroId: 'n1', tipo: 'alta', estado: 'pendiente', datos: { Doc: 9 } },
    ];
    const props = await abrirAlta('documentos');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Carta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a revisión' }));
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
    expect(setDoc.mock.calls[0][1]).toMatchObject({ tipo: 'alta', datos: { Documento: 'Carta', Doc: 10 } });
    expect(setDoc.mock.calls[0][1].registroId).toBe(props.onProposed.mock.calls[0][0]);
    expect(props.onCreated).not.toHaveBeenCalled();
    sinEscrituraPublicada();
  });

  it('la sigla de un alta pendiente bloquea otra igual', async () => {
    estado.colecciones.propuestas = [
      { id: 'p1', coleccion: 'companias', registroId: 'n1', tipo: 'alta', estado: 'pendiente', datos: { 'Sigla Compañía': 'GA-JR' } },
    ];
    await abrirAlta('companias');
    fireEvent.change(screen.getByPlaceholderText('Ej: GA-JR'), { target: { value: 'ga-jr' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a revisión' }));
    expect(await screen.findByText(/Ya existe una compañía con la sigla «GA-JR»/)).toBeTruthy();
    expect(setDoc).not.toHaveBeenCalled();
  });

  it('el formulario de edición muestra el motivo si ya hay un cambio pendiente', async () => {
    const onSave = vi.fn().mockRejectedValue(new CambioPendienteError());
    render(<GenericEditModal collectionName="bibliografia" record={{ id: 'b1', Autores: 'Ana' }} onSave={onSave} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a revisión' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Este registro ya tiene un cambio pendiente de revisión.');
  });
});

describe('páginas con la revisión activa', () => {
  it('editar anuncia el envío, marca la fila y no cambia la lista', async () => {
    render(<Bibliografia />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    expect(screen.queryByText('Pendiente de revisión')).toBeNull();
    fireEvent.change(screen.getByLabelText('Autores'), { target: { value: 'Eva' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a revisión' }));
    expect(await screen.findByText(AVISO)).toBeTruthy();
    expect(screen.getByText(AVISO).closest('output')).toBeTruthy();
    expect(screen.getByText('Pendiente de revisión')).toBeTruthy();
    expect(screen.getByRole('cell', { name: /^Ana/ })).toBeTruthy();
    expect(screen.queryByRole('cell', { name: /^Eva/ })).toBeNull();
    sinEscrituraPublicada();
  });

  it('borrar anuncia la eliminación pendiente y conserva la fila; un segundo cambio se bloquea', async () => {
    render(<Bibliografia />);
    const borrar = async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Borrar' }));
      const dialogo = await screen.findByRole('alertdialog');
      fireEvent.click(within(dialogo).getByRole('button', { name: 'Borrar' }));
    };
    setDoc.mockImplementation(async (r: { id: string }, p: Record<string, unknown>) => {
      estado.colecciones.propuestas = [{ ...p, id: r.id }];
    });
    await borrar();
    expect(await screen.findByText('La eliminación quedó pendiente de revisión.')).toBeTruthy();
    expect(screen.getByRole('cell', { name: /^Ana/ })).toBeTruthy();
    await borrar();
    expect(await screen.findByText('Este registro ya tiene un cambio pendiente de revisión.')).toBeTruthy();
    expect(setDoc).toHaveBeenCalledTimes(1);
    sinEscrituraPublicada();
  });

  it('quien no revisa no ve el botón de renombrar categoría y sí el motivo', async () => {
    render(<Indicadores />);
    await screen.findByRole('button', { name: 'LISTA' });
    expect(screen.queryByRole('button', { name: /Renombrar/ })).toBeNull();
    expect(screen.getByText('Con la revisión previa activada, solo quien revisa puede renombrar categorías.')).toBeTruthy();
  });

  it('quien revisa conserva el renombrado y ve las marcas de pendiente', async () => {
    estado.admin = { ...estado.admin, isReviewer: true };
    render(<Indicadores />);
    expect(await screen.findByRole('button', { name: /Renombrar/ })).toBeTruthy();
    expect(screen.queryByText(/solo quien revisa/)).toBeNull();
  });

  it('con la revisión apagada no consulta propuestas ni cambia los controles', async () => {
    estado.admin = { ...estado.admin, revisionPrevia: false };
    render(<Indicadores />);
    expect(await screen.findByRole('button', { name: /Renombrar/ })).toBeTruthy();
    cleanup();
    render(<Bibliografia />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeTruthy();
    expect(document.querySelector('.aviso-revision')).toBeNull();
    expect(consultasDePropuestas()).toHaveLength(0);
  });
});
