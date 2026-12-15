import { afterEach, describe, expect, it, vi } from 'vitest';

describe('etiqueta del ambiente de pruebas', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

  it('en staging antepone [PRUEBAS] al título de la pestaña', async () => {
    vi.stubEnv('MODE', 'staging');
    vi.resetModules();
    const { ETIQUETA_PRUEBAS, tituloConAmbiente } = await import('../utils/ambiente');
    expect(ETIQUETA_PRUEBAS).toBe('PRUEBAS');
    expect(tituloConAmbiente('Manejo de caja — PRETSO')).toBe('[PRUEBAS] Manejo de caja — PRETSO');
  });

  it('en producción no cambia el título ni muestra etiqueta', async () => {
    vi.stubEnv('MODE', 'production');
    vi.resetModules();
    const { ETIQUETA_PRUEBAS, tituloConAmbiente } = await import('../utils/ambiente');
    expect(ETIQUETA_PRUEBAS).toBe('');
    expect(tituloConAmbiente('Manejo de caja — PRETSO')).toBe('Manejo de caja — PRETSO');
  });
});
