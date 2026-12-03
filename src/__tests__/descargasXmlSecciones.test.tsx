import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router';
import JSZip from 'jszip';
import Busqueda from '../pages/Busqueda';
import Bibliografia from '../pages/Bibliografia';
import ManejoCaja from '../pages/ManejoCaja';
import Salarios from '../pages/Salarios';
import CorpusChristi from '../pages/CorpusChristi';
import { invalidarIndice } from '../utils/busquedaGuia/cargaIndice';
import { descargarBlob } from '../utils/dataset/descarga';

let colecciones: Record<string, any[]> = {};
let fallar = false;
const estado = vi.hoisted(() => ({ isAdmin: false }));

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('../utils/dataset/descarga', () => ({ descargarBlob: vi.fn() }));
vi.mock('../context/AdminContext', () => ({
  useAdmin: () => ({ isAdmin: estado.isAdmin, isReader: !estado.isAdmin, isEditMode: false, adminLoading: false, toggleEditMode: vi.fn(), setEditMode: vi.fn() }),
}));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, nombre: string) => nombre,
  query: (nombre: string) => nombre,
  where: vi.fn(), doc: vi.fn(), deleteDoc: vi.fn(), updateDoc: vi.fn(), addDoc: vi.fn(),
  getDocs: async (nombre: string) => {
    if (fallar && nombre === 'indicadores') throw new Error('sin índice');
    return { docs: (colecciones[nombre] ?? []).map(d => ({ id: d.id, data: () => d })) };
  },
}));

beforeEach(() => {
  estado.isAdmin = false;
  fallar = false;
  vi.mocked(descargarBlob).mockClear();
  invalidarIndice();
  colecciones = {
    companias: [
      { id: 'c7', 'Indicador de registro': 7, 'Sigla Compañía': 'GA-JR', 'Nombre Compañía': 'Compañía de Alarcón', 'Ámbito': 'Corte' },
      { id: 'c8', 'Indicador de registro': 8, 'Sigla Compañía': 'VA', 'Nombre Compañía': 'Compañía de Vargas', 'Ámbito': 'Indias' },
    ],
    manejo_de_caja: [
      { id: 'm1', 'Sigla Compañía': 7, Ciudad: 'Potosí', 'Año': 1600, 'Transacción': 12 },
      { id: 'm2', 'Sigla Compañía': 7, Ciudad: 'Lima', 'Año': 1601 },
      { id: 'm3', 'Sigla Compañía': 8, Ciudad: 'Sevilla', 'Año': 1602 },
    ],
    bibliografia: [
      { id: 'b1', Autores: 'Cervantes', 'Referencias bibliográficas': 'Obra primera' },
      { id: 'b2', Autores: 'Quevedo', 'Referencias bibliográficas': 'Obra segunda' },
    ],
    salarios: [], indicadores: [], documentos: [], corpus_christi: [],
    transacciones: [{ id: 't1', Num: 12, Noticia: 'Pagó Alberto en Potosí' }],
  };
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function abrir(elemento: React.ReactElement, ruta: string) {
  render(<MemoryRouter initialEntries={[ruta]}>{elemento}</MemoryRouter>);
}

async function descargar(texto: string): Promise<{ blob: Blob; nombre: string }> {
  fireEvent.click(await screen.findByRole('button', { name: texto }));
  await waitFor(() => expect(descargarBlob).toHaveBeenCalledTimes(1));
  const [blob, nombre] = vi.mocked(descargarBlob).mock.calls[0];
  return { blob, nombre };
}

const leerTexto = (blob: Blob) => new Promise<string>((resolve) => {
  const lector = new FileReader();
  lector.onload = () => resolve(String(lector.result));
  lector.readAsText(blob);
});

async function rutasZip(blob: Blob) {
  const zip = await JSZip.loadAsync(await new Promise<ArrayBuffer>((resolve) => {
    const lector = new FileReader();
    lector.onload = () => resolve(lector.result as ArrayBuffer);
    lector.readAsArrayBuffer(blob);
  }));
  return { zip, rutas: Object.values(zip.files).filter(f => !f.dir).map(f => f.name).sort() };
}

const BOTONES = /^Descargar/;

describe('Descargas en XML desde las pantallas de consulta', () => {
  it('lector en Bibliografía con búsqueda: el XML trae solo el registro filtrado', async () => {
    abrir(<Bibliografia />, '/bibliografia?q=Quevedo');
    await screen.findByText('Mostrando 1 de 2 registros');
    const { blob, nombre } = await descargar('Descargar resultados (XML)');
    expect(nombre).toMatch(/^PRETSO_bibliografia_resultados_\d{4}-\d{2}-\d{2}\.xml$/);
    const xml = await leerTexto(blob);
    expect(xml).toContain('Quevedo');
    expect(xml).not.toContain('Cervantes');
  });

  it('búsqueda general como lector: ZIP sin «Lista de transacciones»', async () => {
    abrir(<Busqueda />, '/buscar?q=Alberto');
    const { blob, nombre } = await descargar('Descargar resultados (ZIP con XML)');
    expect(nombre).toMatch(/^PRETSO_busqueda_Alberto_\d{4}-\d{2}-\d{2}\.zip$/);
    expect((await rutasZip(blob)).rutas).toEqual(['Manejo de caja/GA-JR.xml']);
  });

  it('la misma búsqueda como administrador incluye «Lista de transacciones»', async () => {
    estado.isAdmin = true;
    abrir(<Busqueda />, '/buscar?q=Alberto');
    const { blob } = await descargar('Descargar resultados (ZIP con XML)');
    expect((await rutasZip(blob)).rutas).toEqual(['Lista de transacciones/Lista de transacciones.xml', 'Manejo de caja/GA-JR.xml']);
  });

  it('Manejo de caja con filtro de ámbito: el ZIP solo trae las compañías visibles', async () => {
    abrir(<ManejoCaja />, '/caja');
    await screen.findByText('Mostrando 2 registros');
    fireEvent.change(screen.getByLabelText('Filtrar por ámbito'), { target: { value: 'Indias' } });
    await screen.findByText('Mostrando 1 registros');
    const { blob, nombre } = await descargar('Descargar resultados (ZIP con XML)');
    expect(nombre).toMatch(/^PRETSO_manejo-de-caja_resultados_\d{4}-\d{2}-\d{2}\.zip$/);
    expect((await rutasZip(blob)).rutas).toEqual(['Manejo de caja/VA.xml']);
  });

  it('detalle de caja: un XML con todas las filas del detalle, aunque no coincidan', async () => {
    abrir(<ManejoCaja />, '/caja?compania=7&q=Potos%C3%AD');
    await screen.findByText('2 registros para GA-JR');
    const { blob, nombre } = await descargar('Descargar esta caja (XML)');
    expect(nombre).toMatch(/^PRETSO_manejo-de-caja_GA-JR_\d{4}-\d{2}-\d{2}\.xml$/);
    const xml = await leerTexto(blob);
    expect(xml).toContain('Potosí');
    expect(xml).toContain('Lima');
    expect(xml).not.toContain('Sevilla');
  });

  it('Corpus Christi: exporta también los registros sin ciudad o sin año que la lista muestra', async () => {
    colecciones.corpus_christi = [
      { id: 'k1', Ciudad: 'Toledo', 'Año': 1600, Encargo: 'completo' },
      { id: 'k2', 'Año': 1601, Encargo: 'sin-ciudad' },
      { id: 'k3', Ciudad: 'Madrid', Encargo: 'sin-anio' },
      { id: 'k4', Ciudad: null, 'Año': null, Encargo: 'sin-ambos' },
    ];
    abrir(<CorpusChristi />, '/corpus');
    await screen.findByText('Mostrando 4 registros');
    const { zip, rutas } = await rutasZip((await descargar('Descargar resultados (ZIP con XML)')).blob);
    const todo = (await Promise.all(rutas.map((r) => zip.files[r].async('string')))).join('');
    for (const encargo of ['completo', 'sin-ciudad', 'sin-anio', 'sin-ambos']) expect(todo).toContain(encargo);
  });

  it('sin resultados no hay botón', async () => {
    abrir(<Bibliografia />, '/bibliografia?q=zzzz-inexistente');
    await screen.findByText('No se encontraron registros con los filtros aplicados.');
    expect(screen.queryByRole('button', { name: BOTONES })).toBeNull();
  });

  it('con error de búsqueda no hay botón', async () => {
    fallar = true;
    abrir(<Bibliografia />, '/bibliografia?q=Quevedo');
    await screen.findByText('No se pudo completar la búsqueda. Intente de nuevo.');
    expect(screen.queryByRole('button', { name: BOTONES })).toBeNull();
  });
});

function IrA({ ruta }: { ruta: string }) {
  const navegar = useNavigate();
  return <button type="button" onClick={() => navegar(ruta)}>Ir a otra vista</button>;
}

describe('El mensaje de la descarga se reinicia al cambiar la vista', () => {
  const sinMensaje = () => expect(screen.queryByText(/^Descarga lista/)).toBeNull();

  it('al cambiar un filtro', async () => {
    abrir(<ManejoCaja />, '/caja');
    await screen.findByText('Mostrando 2 registros');
    await descargar('Descargar resultados (ZIP con XML)');
    await screen.findByText(/^Descarga lista/);
    fireEvent.change(screen.getByLabelText('Filtrar por ámbito'), { target: { value: 'Indias' } });
    sinMensaje();
  });

  it('al cambiar el término de búsqueda', async () => {
    abrir(<><Bibliografia /><IrA ruta="/bibliografia?q=Cervantes" /></>, '/bibliografia?q=Quevedo');
    await screen.findByText('Mostrando 1 de 2 registros');
    await descargar('Descargar resultados (XML)');
    await screen.findByText(/^Descarga lista/);
    fireEvent.click(screen.getByRole('button', { name: 'Ir a otra vista' }));
    await screen.findByRole('button', { name: 'Descargar resultados (XML)' });
    sinMensaje();
  });

  it('al cambiar el detalle en la URL', async () => {
    abrir(<><ManejoCaja /><IrA ruta="/caja?compania=8" /></>, '/caja?compania=7');
    await screen.findByText('2 registros para GA-JR');
    await descargar('Descargar esta caja (XML)');
    await screen.findByText(/^Descarga lista/);
    fireEvent.click(screen.getByRole('button', { name: 'Ir a otra vista' }));
    await screen.findByText('1 registros para VA');
    sinMensaje();
  });
});

describe('Siglas compartidas entre compañías', () => {
  // El orden de la colección difiere del orden por «Indicador de registro» que usa la pantalla.
  const compartidas = [
    { id: 'c5', 'Indicador de registro': 5, 'Sigla Compañía': 'ABC', 'Nombre Compañía': 'Compañía Dos', Autores: 'Autor Dos' },
    { id: 'c3', 'Indicador de registro': 3, 'Sigla Compañía': 'ABC', 'Nombre Compañía': 'Compañía Uno', Autores: 'Autor Uno' },
  ];
  const filas = [
    { id: 'r1', 'Indicador de registro': 1, 'Sigla Compañía': 'ABC', Ciudad: 'Heredada' },
    { id: 'r2', 'Indicador de registro': 2, 'Sigla Compañía': 5, Ciudad: 'Quinta' },
    { id: 'r3', 'Indicador de registro': 3, 'Sigla Compañía': 3, Ciudad: 'Tercera' },
  ];

  beforeEach(() => {
    colecciones.companias = compartidas;
    colecciones.salarios = filas;
    colecciones.manejo_de_caja = filas;
  });

  async function xmlDelZip(blob: Blob) {
    const { zip, rutas } = await rutasZip(blob);
    return Promise.all(rutas.map((r) => zip.files[r].async('string')));
  }

  it.each([
    ['Remuneraciones', <Salarios key="s" />, '/salarios'],
    ['Manejo de caja', <ManejoCaja key="c" />, '/caja'],
  ])('lista de %s: cada registro sale una sola vez y con su compañía', async (_n, pagina, ruta) => {
    abrir(pagina, ruta);
    await screen.findByText('Mostrando 2 registros');
    const archivos = await xmlDelZip((await descargar('Descargar resultados (ZIP con XML)')).blob);
    const todo = archivos.join('');
    for (const ciudad of ['Heredada', 'Quinta', 'Tercera']) expect(todo.split(ciudad)).toHaveLength(2);
    const deUno = archivos.find((x) => x.includes('Tercera'))!;
    expect(deUno).toContain('Heredada');
    expect(deUno).not.toContain('Quinta');
  });

  it.each([
    ['Remuneraciones', <Salarios key="s" />, '/salarios?compania=5', 'Descargar este trato (XML)'],
    ['Manejo de caja', <ManejoCaja key="c" />, '/caja?compania=5', 'Descargar esta caja (XML)'],
  ])('detalle de %s: un XML con las filas visibles y el encabezado de la compañía seleccionada', async (_n, pagina, ruta, boton) => {
    // En este orden la sigla heredada resolvería a la otra compañía si se usara la lista completa.
    colecciones.companias = [...compartidas].reverse();
    abrir(pagina, ruta);
    await screen.findByText('2 registros para ABC');
    const xml = await leerTexto((await descargar(boton)).blob);
    expect(xml).toContain('Autor Dos');
    expect(xml).not.toContain('Autor Uno');
    expect(xml).toContain('Heredada');
    expect(xml).toContain('Quinta');
    expect(xml).not.toContain('Tercera');
  });
});
