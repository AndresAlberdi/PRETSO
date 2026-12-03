import { cargarIndice } from '../busquedaGuia/cargaIndice';
import { datosDesdeIndice, type DatosConsulta } from './consultas';

/** Reutiliza el índice de la búsqueda (8 colecciones, nunca `logs` ni `users`). */
export async function leerDatosConsulta(): Promise<DatosConsulta> {
  return datosDesdeIndice(await cargarIndice());
}
