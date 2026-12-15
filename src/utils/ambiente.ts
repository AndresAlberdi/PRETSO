// Etiqueta del ambiente de pruebas (staging). En producción y en las pruebas automáticas no hay etiqueta.
export const ETIQUETA_PRUEBAS = import.meta.env.MODE === 'staging' ? 'PRUEBAS' : '';

/** Antepone «[PRUEBAS]» al título de la pestaña solo en staging. */
export function tituloConAmbiente(titulo: string): string {
  return ETIQUETA_PRUEBAS ? `[${ETIQUETA_PRUEBAS}] ${titulo}` : titulo;
}
