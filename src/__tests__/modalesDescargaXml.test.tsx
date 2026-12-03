import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import CompaniaModal from '../components/CompaniaModal';
import DocumentModal from '../components/DocumentModal';
import TransactionModal from '../components/TransactionModal';
import { descargarBlob } from '../utils/dataset/descarga';

let colecciones: Record<string, any[]> = {};
let fallaEn: string | null = null;

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('../utils/dataset/descarga', () => ({ descargarBlob: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, nombre: string) => nombre,
  query: (nombre: string) => nombre,
  where: vi.fn(),
  getDocs: async (nombre: string) => {
    if (nombre === fallaEn) throw Object.assign(new Error('sin permiso'), { code: 'permission-denied' });
    const lista = colecciones[nombre] ?? [];
    return { empty: lista.length === 0, docs: lista.map(d => ({ data: () => d })) };
  },
}));

beforeEach(() => { colecciones = {}; fallaEn = null; vi.mocked(descargarBlob).mockClear(); });
afterEach(cleanup);

const leerTexto = (blob: Blob) => new Promise<string>((resolve) => {
  const lector = new FileReader();
  lector.onload = () => resolve(String(lector.result));
  lector.readAsText(blob);
});

async function descargar(texto: string) {
  fireEvent.click(await screen.findByRole('button', { name: texto }));
  await waitFor(() => expect(descargarBlob).toHaveBeenCalledTimes(1));
  const [blob, nombre] = vi.mocked(descargarBlob).mock.calls[0];
  const xml = await leerTexto(blob);
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
  return { doc, nombre };
}

const modales: [string, () => React.ReactElement][] = [
  ['TransactionModal', () => <TransactionModal transactionCode={7} onClose={vi.fn()} />],
  ['DocumentModal', () => <DocumentModal documentCode="D-1" onClose={vi.fn()} />],
  ['CompaniaModal', () => <CompaniaModal sigla="X" onClose={vi.fn()} />],
];

describe.each(modales)('%s sin datos', (_n, crear) => {
  it('no muestra el botón de descarga', async () => {
    render(crear());
    expect(screen.queryByRole('button', { name: /^Descargar/ })).toBeNull();
    await screen.findByText(/No se encontró información/);
    expect(screen.queryByRole('button', { name: /^Descargar/ })).toBeNull();
  });
});

describe('descarga desde los visores', () => {
  it('transacción: anida los documentos y marca el que no está', async () => {
    colecciones = {
      transacciones: [{ Num: 7, Noticia: 'Noticia de prueba', Doc1: 1, Doc2: 2 }],
      documentos: [{ Doc: 1, Documento: 'Texto uno' }],
    };
    render(<TransactionModal transactionCode={7} onClose={vi.fn()} />);
    const { doc, nombre } = await descargar('Descargar esta transacción (XML)');
    expect(nombre).toMatch(/^PRETSO_transaccion_7_\d{4}-\d{2}-\d{2}\.xml$/);
    const documentos = doc.getElementsByTagName('documents')[0].getElementsByTagName('document');
    expect(documentos).toHaveLength(2);
    expect(documentos[0].getElementsByTagName('document_text')[0].textContent).toBe('Texto uno');
    expect(documentos[1].getAttribute('found')).toBe('false');
  });

  it('transacción: si falla la lectura de documentos, avisa y no ofrece la descarga', async () => {
    const consola = vi.spyOn(console, 'error').mockImplementation(() => {});
    colecciones = { transacciones: [{ Num: 7, Noticia: 'Noticia de prueba', Doc1: 1 }] };
    fallaEn = 'documentos';
    render(<TransactionModal transactionCode={7} onClose={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toContain('No se pudieron leer los documentos asociados');
    expect(screen.queryByText('No hay documentos asociados.')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Descargar/ })).toBeNull();
    expect(screen.getAllByRole('status')).toHaveLength(1);
    consola.mockRestore();
  });

  it('documento', async () => {
    colecciones = { documentos: [{ Doc: 'D-1', Documento: 'Texto del documento' }] };
    render(<DocumentModal documentCode="D-1" onClose={vi.fn()} />);
    const { doc, nombre } = await descargar('Descargar este documento (XML)');
    expect(nombre).toMatch(/^PRETSO_documento_D-1_\d{4}-\d{2}-\d{2}\.xml$/);
    expect(doc.getElementsByTagName('document_text')[0].textContent).toBe('Texto del documento');
    expect(doc.getElementsByTagName('unit')[0].textContent).toBe('Documento D-1');
  });

  it('compañía ya resuelta', async () => {
    render(<CompaniaModal compania={{ 'Sigla Compañía': 'GA-JR', Autores: 'Autor de prueba' }} onClose={vi.fn()} />);
    const { doc, nombre } = await descargar('Descargar esta compañía (XML)');
    expect(nombre).toMatch(/^PRETSO_compania_GA-JR_\d{4}-\d{2}-\d{2}\.xml$/);
    expect(doc.getElementsByTagName('authors')[0].textContent).toBe('Autor de prueba');
    expect(doc.getElementsByTagName('unit')[0].textContent).toBe('Compañía GA-JR');
  });
});
