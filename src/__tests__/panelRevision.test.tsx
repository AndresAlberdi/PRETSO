import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

type Doc = Record<string, unknown>;
const estado = vi.hoisted(() => ({
  admin: {} as Record<string, unknown>,
  base: {} as Record<string, Record<string, Record<string, unknown>>>,
}));
const publicarPropuesta = vi.hoisted(() => vi.fn());
const descartarPropuesta = vi.hoisted(() => vi.fn());

vi.mock('../firebase', () => ({ db: {}, auth: { currentUser: { email: 'admin@example.com' } } }));
vi.mock('../context/AdminContext', () => ({ useAdmin: () => estado.admin }));
vi.mock('../utils/publicacion/publicar', async (real) => ({
  ...(await real<typeof import('../utils/publicacion/publicar')>()),
  publicarPropuesta,
  descartarPropuesta,
}));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, nombre: string) => ({ nombre }),
  query: (c: unknown) => c,
  where: vi.fn(),
  doc: (_db: unknown, ruta: string, id: string) => ({ ruta, id }),
  getDoc: async (r: { ruta: string; id: string }) => ({ data: () => estado.base[r.ruta]?.[r.id] }),
  getDocs: async (c: { nombre: string }) => ({
    docs: Object.entries(estado.base[c.nombre] ?? {}).map(([id, d]) => ({ id, data: () => d })),
  }),
}));

import CambiosPendientes from '../pages/CambiosPendientes';
import { PublicacionError, MENSAJE_CONFLICTO, MENSAJE_NO_PENDIENTE } from '../utils/publicacion/publicar';

const propuesta = (n: number, extra: Doc = {}) => ({
  tipo: 'edicion', coleccion: 'documentos', registroId: `d${n}`, datos: { Doc: n, Documento: `nuevo ${n}` },
  antes: { Doc: n, Documento: `viejo ${n}` }, estado: 'pendiente', autor: 'otro@example.com',
  creadaEn: { toMillis: () => n, toDate: () => new Date(0) }, ...extra,
});
const admin = (extra: Doc) => ({ isAdmin: true, isReviewer: false, revisionPrevia: true, user: { email: 'admin@example.com' }, ...extra });
const encabezado = (n: number) => `Edición en Documentos: N.º ${n}`;
const seccion = (n: number) => screen.getByRole('region', { name: encabezado(n) });
const boton = (n: number, name: string) => within(seccion(n)).getByRole('button', { name });
const pulsar = (el: HTMLElement) => { el.focus(); fireEvent.click(el); };

async function montar() {
  render(<main id="contenido" tabIndex={-1}><CambiosPendientes /></main>);
  await screen.findByRole('region', { name: encabezado(1) });
}

beforeEach(() => {
  estado.admin = admin({ isReviewer: true });
  estado.base = {
    propuestas: { p2: propuesta(2), p1: propuesta(1) },
    documentos: { d1: { Doc: 1, Documento: 'viejo 1' }, d2: { Doc: 2, Documento: 'viejo 2' } },
  };
  publicarPropuesta.mockReset().mockResolvedValue(undefined);
  descartarPropuesta.mockReset().mockResolvedValue(undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('panel de cambios pendientes', () => {
  it('muestra una tabla con título, encabezados y las diferencias, de la más antigua a la más reciente', async () => {
    await montar();
    expect(screen.getByRole('heading', { level: 1, name: 'Cambios pendientes de publicación' })).toBeTruthy();
    expect(screen.getByText('Revisión previa activada.')).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)).toEqual([encabezado(1), encabezado(2)]);
    const tabla = within(seccion(1)).getByRole('table', { name: `Diferencias. ${encabezado(1)}` });
    expect(within(tabla).getAllByRole('columnheader').map(t => [t.textContent, t.getAttribute('scope')])).toEqual([
      ['Campo', 'col'], ['Valor actual', 'col'], ['Valor propuesto', 'col'],
    ]);
    const fila = within(tabla).getByRole('rowheader', { name: 'Documento' });
    expect(fila.getAttribute('scope')).toBe('row');
    expect(within(fila.closest('tr')!).getAllByRole('cell').map(c => c.textContent)).toEqual(['viejo 1', 'nuevo 1']);
  });

  it('quien revisa publica; el foco pasa a la propuesta siguiente y luego al título', async () => {
    await montar();
    pulsar(boton(1, 'Publicar'));
    await waitFor(() => expect(screen.queryByRole('region', { name: encabezado(1) })).toBeNull());
    expect(publicarPropuesta).toHaveBeenCalledWith('p1');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: encabezado(2) }));
    expect(screen.getByText('El cambio se publicó.')).toBeTruthy();
    pulsar(boton(2, 'Publicar'));
    await screen.findByText('No hay cambios pendientes de publicación.');
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });

  it('ignora una segunda activación mientras publica y conserva los botones enfocables', async () => {
    let terminar = () => {};
    publicarPropuesta.mockImplementation(() => new Promise<void>(r => { terminar = r; }));
    await montar();
    const b = boton(1, 'Publicar');
    pulsar(b);
    fireEvent.click(b);
    fireEvent.click(boton(2, 'Descartar'));
    expect(b.getAttribute('aria-disabled')).toBe('true');
    expect((b as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(publicarPropuesta).toHaveBeenCalledTimes(1);
    terminar();
    await screen.findByText('El cambio se publicó.');
  });

  it('muestra el motivo propio del bloqueo y conserva la propuesta y el foco', async () => {
    publicarPropuesta.mockRejectedValue(new PublicacionError(MENSAJE_CONFLICTO));
    await montar();
    const b = boton(1, 'Publicar');
    pulsar(b);
    expect((await within(seccion(1)).findByRole('alert')).textContent).toBe(MENSAJE_CONFLICTO);
    expect(document.activeElement).toBe(b);
  });

  it('un error ajeno se muestra con texto genérico', async () => {
    publicarPropuesta.mockRejectedValue(Object.assign(new Error('detalle'), { code: 'permission-denied' }));
    await montar();
    pulsar(boton(1, 'Publicar'));
    expect((await screen.findByRole('alert')).textContent).toBe('No se pudo publicar el cambio. Inténtelo de nuevo.');
  });

  it('descartar pide un motivo opcional y mueve el foco a la propuesta siguiente', async () => {
    await montar();
    pulsar(boton(1, 'Descartar'));
    const dialogo = screen.getByRole('alertdialog', { name: 'Descartar propuesta' });
    const campo = within(dialogo).getByLabelText('Motivo (opcional)') as HTMLTextAreaElement;
    expect(campo.maxLength).toBe(500);
    expect(document.activeElement).toBe(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    fireEvent.change(campo, { target: { value: 'Repetida' } });
    pulsar(within(dialogo).getByRole('button', { name: 'Descartar' }));
    await screen.findByText('La propuesta se descartó.');
    expect(descartarPropuesta).toHaveBeenCalledWith('p1', 'Repetida');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: encabezado(2) }));
  });

  it('cancelar el descarte no descarta y devuelve el foco al botón', async () => {
    await montar();
    const b = boton(1, 'Descartar');
    pulsar(b);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(descartarPropuesta).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(b);
  });

  it('con la revisión activa, un administrador sin revisor solo puede descartar las suyas', async () => {
    estado.admin = admin({});
    estado.base.propuestas.p1.autor = 'admin@example.com';
    await montar();
    expect(screen.queryByRole('button', { name: 'Publicar' })).toBeNull();
    expect(boton(1, 'Descartar')).toBeTruthy();
    expect(within(seccion(2)).queryByRole('button')).toBeNull();
  });

  it('con la revisión apagada, cualquier administrador publica o descarta los pendientes', async () => {
    estado.admin = admin({ revisionPrevia: false });
    await montar();
    expect(screen.queryByText('Revisión previa activada.')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Publicar' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Descartar' })).toHaveLength(2);
  });

  const AVISO_CONFLICTO = 'El registro cambió después de proponerse este cambio. Descarte la propuesta y vuelva a proponerla.';

  it('avisa del conflicto solo en la tarjeta cuyo registro actual difiere de «antes», sin contar el id', async () => {
    estado.base.documentos = { d1: { Doc: 1, Documento: 'cambiado' }, d2: { id: 'd2', Doc: 2, Documento: 'viejo 2' } };
    await montar();
    expect(within(seccion(1)).getByText(AVISO_CONFLICTO)).toBeTruthy();
    expect(within(seccion(2)).queryByText(AVISO_CONFLICTO)).toBeNull();
  });

  it('en un alta avisa del conflicto si el destino ya existe', async () => {
    const alta = { tipo: 'alta', antes: null };
    estado.base.propuestas = { p1: propuesta(1, alta), p2: propuesta(2, alta) };
    delete estado.base.documentos.d2;
    render(<CambiosPendientes />);
    await screen.findByRole('region', { name: 'Alta en Documentos: N.º 1' });
    expect(within(screen.getByRole('region', { name: 'Alta en Documentos: N.º 1' })).getByText(AVISO_CONFLICTO)).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Alta en Documentos: N.º 2' })).queryByText(AVISO_CONFLICTO)).toBeNull();
  });

  it('no repite el aviso de conflicto cuando la publicación lo rechaza', async () => {
    estado.base.documentos.d1 = { Doc: 1, Documento: 'cambiado' };
    publicarPropuesta.mockRejectedValue(new PublicacionError(MENSAJE_CONFLICTO));
    await montar();
    pulsar(boton(1, 'Publicar'));
    await within(seccion(1)).findByRole('alert');
    expect(within(seccion(1)).getAllByText(AVISO_CONFLICTO)).toHaveLength(1);
  });

  it('si la propuesta ya no está pendiente, quita la fila, lo anuncia y mueve el foco', async () => {
    publicarPropuesta.mockRejectedValue(new PublicacionError(MENSAJE_NO_PENDIENTE));
    await montar();
    pulsar(boton(1, 'Publicar'));
    await waitFor(() => expect(screen.queryByRole('region', { name: encabezado(1) })).toBeNull());
    expect(screen.getByRole('status').textContent).toBe(MENSAJE_NO_PENDIENTE);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: encabezado(2) }));
    pulsar(boton(2, 'Publicar'));
    await screen.findByText('No hay cambios pendientes de publicación.');
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });
});
