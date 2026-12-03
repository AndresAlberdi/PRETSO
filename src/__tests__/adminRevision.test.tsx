import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';

type AuthCb = (u: unknown) => void;
let authCb: AuthCb;
const getIdTokenResult = vi.fn();
const getDoc = vi.fn();

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth: unknown, cb: AuthCb) => {
    authCb = cb;
    return () => undefined;
  },
  getIdTokenResult: (...a: unknown[]) => getIdTokenResult(...a),
  signOut: vi.fn(() => Promise.resolve()),
}));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...ruta: string[]) => ruta.join('/'),
  getDoc: (...a: unknown[]) => getDoc(...a),
}));
vi.mock('../firebase', () => ({ auth: {}, db: {} }));

import { useAdmin } from '../context/AdminContext';
import { AdminProvider } from '../context/AdminProvider';
import { useDebeProponer } from '../hooks/useDebeProponer';
import { hasReviewerClaim } from '../utils/adminClaims';

function Probe() {
  const { adminLoading, isReviewer, revisionPrevia } = useAdmin();
  const debeProponer = useDebeProponer();
  return <span data-testid="estado">{[adminLoading, isReviewer, revisionPrevia, debeProponer].join(' ')}</span>;
}

const usuario = { uid: 'a', email: 'a@example.com' };
const documento = (datos?: Record<string, unknown>) => ({ data: () => datos });
const estado = () => screen.getByTestId('estado').textContent;
const entrar = async (claims: Record<string, unknown>) => {
  getIdTokenResult.mockResolvedValue({ claims, signInProvider: 'google.com' });
  await act(async () => { authCb(usuario); });
};

beforeEach(() => {
  getIdTokenResult.mockReset();
  getDoc.mockReset().mockResolvedValue(documento());
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  render(<AdminProvider><Probe /></AdminProvider>);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('hasReviewerClaim', () => {
  it('solo el booleano verdadero concede el rol', () => {
    expect(hasReviewerClaim({ reviewer: true })).toBe(true);
    expect(hasReviewerClaim({ reviewer: 'true' })).toBe(false);
    expect(hasReviewerClaim(null)).toBe(false);
  });
});

describe('AdminProvider: revisión previa', () => {
  it('sin documento de configuración queda apagada', async () => {
    await entrar({ admin: true });
    expect(getDoc).toHaveBeenCalledWith('config/publicacion');
    expect(estado()).toBe('false false false false');
  });

  it.each([[false], ['true']])('con revisionPrevia=%j queda apagada', async (valor) => {
    getDoc.mockResolvedValue(documento({ revisionPrevia: valor }));
    await entrar({ admin: true });
    expect(estado()).toBe('false false false false');
  });

  it('activada: el administrador sin revisor debe proponer', async () => {
    getDoc.mockResolvedValue(documento({ revisionPrevia: true }));
    await entrar({ admin: true });
    expect(estado()).toBe('false false true true');
  });

  it('activada: quien revisa publica directo', async () => {
    getDoc.mockResolvedValue(documento({ revisionPrevia: true }));
    await entrar({ admin: true, reviewer: true });
    expect(estado()).toBe('false true true false');
  });

  it('si la lectura falla, queda activada y registra solo el código', async () => {
    getDoc.mockRejectedValue({ code: 'unavailable', message: 'a@example.com' });
    await entrar({ admin: true });
    expect(estado()).toBe('false false true true');
    expect(vi.mocked(console.error).mock.calls).toContainEqual(['No se pudo leer la configuración de publicación:', 'unavailable']);
  });

  it('si la lectura no responde, a los 5 segundos deja de cargar y queda activada', async () => {
    vi.useFakeTimers();
    try {
      getDoc.mockReturnValue(new Promise(() => undefined));
      await entrar({ admin: true });
      await act(async () => { await vi.advanceTimersByTimeAsync(4999); });
      expect(estado()).toBe('true false false false');
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(estado()).toBe('false false true true');
      expect(vi.mocked(console.error).mock.calls).toContainEqual(['No se pudo leer la configuración de publicación:', 'deadline-exceeded']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('un lector no lee la configuración ni es revisor sin admin', async () => {
    await entrar({ reader: true, reviewer: true });
    expect(getDoc).not.toHaveBeenCalled();
    expect(estado()).toBe('false false false false');
  });

  it('al cerrar sesión se limpian ambos valores', async () => {
    getDoc.mockResolvedValue(documento({ revisionPrevia: true }));
    await entrar({ admin: true, reviewer: true });
    await act(async () => { authCb(null); });
    expect(estado()).toBe('false false false false');
  });

  it('descarta una configuración que llega después de cerrar sesión', async () => {
    let resolver!: (v: unknown) => void;
    getDoc.mockReturnValue(new Promise((r) => { resolver = r; }));
    await entrar({ admin: true, reviewer: true });
    expect(estado()).toBe('true false false false');
    await act(async () => { authCb(null); });
    await act(async () => { resolver(documento({ revisionPrevia: true })); });
    expect(estado()).toBe('false false false false');
  });
});
