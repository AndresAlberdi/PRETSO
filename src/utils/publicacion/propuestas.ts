import {
  collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, where,
  type DocumentData, type DocumentReference,
} from 'firebase/firestore';
import { auth, db } from '../../firebase';
import { leerSiglasCompanias } from '../integridadCompanias';
import type { CompaniaSigla } from '../siglas';
import type { ColeccionCorpus } from './escritor';

// Propuestas de cambio al corpus (revisión previa activa). Viven solo en la colección raíz
// `propuestas`; su forma exacta la exige `propuestaNuevaValida` en firestore.rules.
export type TipoPropuesta = 'alta' | 'edicion' | 'borrado';

export const AVISO_CAMBIO_PENDIENTE = 'El cambio quedó pendiente de revisión; se verá en el corpus cuando se publique.';
export const AVISO_BORRADO_PENDIENTE = 'La eliminación quedó pendiente de revisión.';
export const MENSAJE_YA_PENDIENTE = 'Este registro ya tiene un cambio pendiente de revisión.';
export const TEXTO_ENVIAR_A_REVISION = 'Enviar a revisión';

export class CambioPendienteError extends Error {
  readonly code = 'CAMBIO_PENDIENTE';
  constructor() {
    super(MENSAJE_YA_PENDIENTE);
    this.name = 'CambioPendienteError';
  }
}

/** Copia sin el campo `id`, que la interfaz añade a las filas y no forma parte del registro. */
export function sinId(registro: DocumentData): DocumentData {
  const { id: _id, ...resto } = registro;
  return resto;
}

/** Comparación estructural de valores de Firestore. */
export function iguales(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const claves = Object.keys(a);
  return claves.length === Object.keys(b).length
    && claves.every(k => k in b && iguales((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

interface Solicitud {
  tipo: TipoPropuesta;
  coleccion: ColeccionCorpus;
  registroId: string;
  datos: DocumentData | null;
  // Objeto estable entre reintentos: a él queda atado el id de la propuesta.
  clave: object;
}

const reservas = new WeakMap<object, DocumentReference>();
const enCurso = new WeakMap<object, Promise<string>>();

async function leerRegistro(coleccion: ColeccionCorpus, id: string): Promise<DocumentData> {
  const datos = (await getDoc(doc(db, coleccion, id))).data();
  if (!datos) throw new Error('El registro ya no existe.');
  return sinId(datos);
}

async function enviar({ tipo, coleccion, registroId, datos, clave }: Solicitud): Promise<string> {
  // El id se genera una sola vez y los reintentos lo reutilizan (no se duplica la propuesta).
  const ref = reservas.get(clave) ?? doc(collection(db, 'propuestas'));
  reservas.set(clave, ref);
  const contenido = datos === null ? null : sinId(datos);

  // Un solo cambio pendiente por registro (solo igualdades: no requiere índice compuesto).
  const pendientes = await getDocs(query(
    collection(db, 'propuestas'),
    where('coleccion', '==', coleccion),
    where('registroId', '==', registroId),
    where('estado', '==', 'pendiente'),
  ));
  if (pendientes.docs.some(d => d.id !== ref.id)) throw new CambioPendienteError();
  const propia = pendientes.docs.find(d => d.id === ref.id)?.data();
  if (propia) {
    // Un intento anterior sí llegó a guardarse: la propuesta es inmutable.
    if (propia.tipo !== tipo || !iguales(propia.datos, contenido)) throw new CambioPendienteError();
  } else {
    // `antes` es la copia del registro tal como está guardado (no la fila de la interfaz, que
    // llega transformada), para que al publicar se pueda comparar con el destino.
    const antes = tipo === 'alta' ? null : await leerRegistro(coleccion, registroId);
    await setDoc(ref, {
      tipo,
      coleccion,
      registroId,
      datos: contenido,
      antes,
      estado: 'pendiente',
      autor: auth.currentUser?.email ?? 'desconocido',
      creadaEn: serverTimestamp(),
    });
  }
  reservas.delete(clave);
  return ref.id;
}

/** Crea la propuesta y devuelve su id. Dos llamadas simultáneas sobre la misma clave son una sola. */
export function proponer(solicitud: Solicitud): Promise<string> {
  const previa = enCurso.get(solicitud.clave);
  if (previa) return previa;
  const envio = enviar(solicitud).finally(() => enCurso.delete(solicitud.clave));
  enCurso.set(solicitud.clave, envio);
  return envio;
}

/** Identificadores de los registros de la colección con un cambio pendiente. */
export async function leerRegistrosPendientes(coleccion: ColeccionCorpus): Promise<string[]> {
  const snap = await getDocs(query(
    collection(db, 'propuestas'),
    where('coleccion', '==', coleccion),
    where('estado', '==', 'pendiente'),
  ));
  return snap.docs.map(d => String(d.data().registroId));
}

export async function leerAltasPendientes(coleccion: ColeccionCorpus): Promise<{ registroId: string; datos: DocumentData }[]> {
  const snap = await getDocs(query(
    collection(db, 'propuestas'),
    where('coleccion', '==', coleccion),
    where('estado', '==', 'pendiente'),
    where('tipo', '==', 'alta'),
  ));
  return snap.docs.map(d => ({ registroId: String(d.data().registroId), datos: d.data().datos as DocumentData }));
}

/** Siglas contra las que se verifica la unicidad: lo publicado y, con la revisión activa, las altas pendientes. */
export async function leerSiglasVigentes(revisionPrevia: boolean): Promise<CompaniaSigla[]> {
  const publicadas = await leerSiglasCompanias();
  if (!revisionPrevia) return publicadas;
  const altas = await leerAltasPendientes('companias');
  return [...publicadas, ...altas.map(a => ({ id: a.registroId, 'Sigla Compañía': a.datos['Sigla Compañía'] }))];
}
