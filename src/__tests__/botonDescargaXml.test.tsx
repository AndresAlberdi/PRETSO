import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import BotonDescargaXml from '../components/BotonDescargaXml';
import { descargarBlob } from '../utils/dataset/descarga';

vi.mock('../utils/dataset/descarga', () => ({ descargarBlob: vi.fn() }));

beforeEach(() => { vi.mocked(descargarBlob).mockClear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

const boton = () => screen.getByRole('button', { name: 'Descargar' });

describe('BotonDescargaXml', () => {
  it('un doble clic genera una sola vez; mientras prepara queda aria-disabled y conserva el foco', async () => {
    let terminar!: (v: { nombre: string; blob: Blob }) => void;
    const generar = vi.fn(() => new Promise<{ nombre: string; blob: Blob }>((r) => { terminar = r; }));
    render(<BotonDescargaXml texto="Descargar" generar={generar} />);
    boton().focus();
    fireEvent.click(boton());
    fireEvent.click(boton());
    expect(generar).toHaveBeenCalledTimes(1);
    expect(boton().getAttribute('aria-disabled')).toBe('true');
    expect(boton().hasAttribute('disabled')).toBe(false);
    expect(document.activeElement).toBe(boton());
    screen.getByText('Preparando la descarga…');
    const blob = new Blob(['x']);
    await act(async () => terminar({ nombre: 'a.xml', blob }));
    screen.getByText('Descarga lista: a.xml.');
    expect(descargarBlob).toHaveBeenCalledWith(blob, 'a.xml');
    expect(boton().hasAttribute('aria-disabled')).toBe(false);
  });

  it('el mensaje de éxito desaparece a los 5 segundos', async () => {
    vi.useFakeTimers();
    render(<BotonDescargaXml texto="Descargar" generar={async () => ({ nombre: 'a.xml', blob: new Blob() })} />);
    await act(async () => { fireEvent.click(boton()); });
    screen.getByText('Descarga lista: a.xml.');
    act(() => { vi.advanceTimersByTime(5000); });
    expect(screen.queryByText('Descarga lista: a.xml.')).toBeNull();
  });

  it('ante un error muestra el mensaje y registra solo el código', async () => {
    const consola = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = Object.assign(new Error('dato privado'), { code: 'permission-denied' });
    render(<BotonDescargaXml texto="Descargar" generar={async () => { throw error; }} />);
    await act(async () => { fireEvent.click(boton()); });
    screen.getByText('No se pudo preparar la descarga. Vuelva a intentarlo; si el error persiste, avise al equipo técnico.');
    expect(consola.mock.calls).toEqual([['No se pudo preparar la descarga XML:', 'permission-denied']]);
    expect(descargarBlob).not.toHaveBeenCalled();
  });

  it('no usa role="status"', () => {
    render(<BotonDescargaXml texto="Descargar" generar={async () => ({ nombre: 'a.xml', blob: new Blob() })} />);
    expect(screen.queryByRole('status')).toBeNull();
    expect(document.querySelector('.descarga-xml output')).toBeNull();
  });
});
