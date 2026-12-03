// Diferencias visibles entre el valor actual de un registro y lo que propone un cambio pendiente.
import type { DocumentData } from 'firebase/firestore';
import { etiquetaCampo } from '../etiquetas';
import { camposReferenciaCompania, canonizarReferencia, siglaDeReferencia, type CompaniaRef } from '../referenciaCompania';
import { iguales } from './propuestas';
import { sinCamposRetirados, type Propuesta } from './publicar';

export interface Diferencia {
  campo: string;
  etiqueta: string;
  actual: string;
  propuesto: string;
}

function texto(valor: unknown, esCompania: boolean, companias: CompaniaRef[]): string {
  if (valor === undefined) return '(no existe)';
  if (valor === null) return '(sin valor)';
  if (valor === '') return '(vacío)';
  if (esCompania && canonizarReferencia(valor) !== '') return siglaDeReferencia(valor, companias);
  if (typeof valor === 'boolean') return valor ? 'Sí' : 'No';
  if (typeof valor === 'object') {
    const fecha = (valor as { toDate?: () => Date }).toDate;
    return typeof fecha === 'function' ? (valor as { toDate(): Date }).toDate().toLocaleString('es') : JSON.stringify(valor);
  }
  return String(valor);
}

const TIPOS: Record<string, string> = { string: 'texto', number: 'número', boolean: 'sí/no' };
const compacto = (t: string) => t.normalize('NFC').replace(/\s+/g, ' ').trim();

/**
 * Campos que cambian si se publica la propuesta. En una edición, `datos` actualiza solo sus campos;
 * en un borrado desaparece todo el registro. Los campos retirados no se publican ni se muestran.
 */
export function diferencias(p: Propuesta, actual: DocumentData | undefined, companias: CompaniaRef[]): Diferencia[] {
  const antes = actual === undefined ? {} : sinCamposRetirados(p.coleccion, actual);
  const datos = p.datos === null ? null : sinCamposRetirados(p.coleccion, p.datos);
  const despues: DocumentData = datos === null ? {} : p.tipo === 'edicion' ? { ...antes, ...datos } : datos;
  const referencias = camposReferenciaCompania(p.coleccion);
  const campos = [...new Set([...Object.keys(antes), ...Object.keys(despues)])]
    .sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));

  return campos.filter(c => !iguales(antes[c], despues[c])).map(campo => {
    const esCompania = referencias.includes(campo);
    let valorActual = texto(antes[campo], esCompania, companias);
    let propuesto = datos === null ? '(se elimina)' : texto(despues[campo], esCompania, companias);
    // Dos valores distintos nunca deben verse iguales.
    if (compacto(valorActual) === compacto(propuesto)) {
      const [a, b] = [TIPOS[typeof antes[campo]], TIPOS[typeof despues[campo]]];
      if (a && b && a !== b) {
        valorActual += ` (${a})`;
        propuesto += ` (${b})`;
      } else {
        propuesto += ' (difiere del actual en espacios o en el dato guardado)';
      }
    }
    return { campo, etiqueta: etiquetaCampo(campo), actual: valorActual, propuesto };
  });
}
