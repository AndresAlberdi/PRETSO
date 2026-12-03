import {
  collection, doc, getDoc, getDocs, runTransaction, serverTimestamp, updateDoc, type DocumentData,
} from 'firebase/firestore';
import { auth, db } from '../../firebase';
import { invalidarIndice } from '../busquedaGuia/cargaIndice';
import { esCampoRetirado } from '../camposRetirados';
import { CAMPOS_DOC } from '../documentosTransaccion';
import { vinculosDeCompania, vinculosDeDocumento, vinculosDeTransaccion } from '../integridadBorrado';
import { leerSiglasCompanias } from '../integridadCompanias';
import { camposReferenciaCompania, canonizarReferencia, resolverCompania } from '../referenciaCompania';
import { claveSigla, evaluarSigla } from '../siglas';
import type { ColeccionCorpus } from './escritor';
import { iguales, sinId, type TipoPropuesta } from './propuestas';

// Publicación y descarte de propuestas. Las reglas de Firestore deciden quién puede hacerlo.

export interface Propuesta {
  tipo: TipoPropuesta;
  coleccion: ColeccionCorpus;
  registroId: string;
  // En una edición son los campos que se actualizan (no reemplazan el documento).
  datos: DocumentData | null;
  antes: DocumentData | null;
  estado: 'pendiente' | 'publicada' | 'descartada';
  autor: string;
  creadaEn?: { toMillis(): number; toDate(): Date };
}

export const MAX_LONGITUD_MOTIVO = 500;
export const MENSAJE_CONFLICTO = 'El registro cambió después de proponerse este cambio. Descarte la propuesta y vuelva a proponerla.';
export const MENSAJE_NO_PENDIENTE = 'Esta propuesta ya no está pendiente.';
export const MENSAJE_COMPANIA_NO_PUBLICADA = 'No se puede publicar: la compañía referenciada aún no está publicada.';
export const mensajeTransaccionNoPublicada = (n: string) => `No se puede publicar: la transacción N.º ${n} aún no está publicada.`;
export const mensajeDocumentoNoPublicado = (n: string) => `No se puede publicar: el documento N.º ${n} aún no está publicado.`;
export const mensajeCodigoRepetido = (n: string) => `No se puede publicar: ya existe un registro con el código ${n}.`;

/** Error cuyo mensaje, propio y en español, se puede mostrar tal cual. */
export class PublicacionError extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'PublicacionError';
  }
}

const CON_TRANSACCION: readonly ColeccionCorpus[] = ['manejo_de_caja', 'salarios', 'corpus_christi', 'indicadores'];

function campoCodigo(coleccion: ColeccionCorpus): string | null {
  if (coleccion === 'documentos') return 'Doc';
  if (coleccion === 'transacciones') return 'Num';
  if (coleccion === 'bibliografia') return null;
  return 'Indicador de registro';
}

export function sinCamposRetirados(coleccion: ColeccionCorpus, datos: DocumentData): DocumentData {
  return Object.fromEntries(Object.entries(sinId(datos)).filter(([campo]) => !esCampoRetirado(coleccion, campo)));
}

async function leerColeccion(nombre: string): Promise<{ id: string; datos: DocumentData }[]> {
  const snap = await getDocs(collection(db, nombre));
  return snap.docs.map(d => ({ id: d.id, datos: d.data() }));
}

// Referencias y códigos contra lo publicado. En una edición solo se verifica lo que cambia: un dato
// heredado que ya estaba publicado no impide corregir otros campos.
async function verificarContenido(p: Propuesta, datos: DocumentData): Promise<void> {
  const { coleccion, registroId } = p;
  const cambia = (campo: string) => campo in datos
    && (p.tipo === 'alta' || canonizarReferencia(datos[campo]) !== canonizarReferencia(p.antes?.[campo]));

  if (CON_TRANSACCION.includes(coleccion) && cambia('Transacción')) {
    const num = canonizarReferencia(datos['Transacción']);
    if (num !== '' && !(await leerColeccion('transacciones')).some(t => canonizarReferencia(t.datos['Num']) === num)) {
      throw new PublicacionError(mensajeTransaccionNoPublicada(num));
    }
  }

  if (coleccion === 'transacciones') {
    const nuevos = CAMPOS_DOC.filter(cambia).map(c => canonizarReferencia(datos[c])).filter(n => n !== '' && n !== '0');
    if (nuevos.length > 0) {
      const publicados = new Set((await leerColeccion('documentos')).map(d => canonizarReferencia(d.datos['Doc'])));
      const falta = nuevos.find(n => !publicados.has(n));
      if (falta !== undefined) throw new PublicacionError(mensajeDocumentoNoPublicado(falta));
    }
  }

  const referencias = camposReferenciaCompania(coleccion).filter(c => cambia(c) && canonizarReferencia(datos[c]) !== '');
  if (referencias.length > 0) {
    const companias = (await leerColeccion('companias')).map(c => c.datos);
    if (referencias.some(c => resolverCompania(datos[c], companias) === null)) {
      throw new PublicacionError(MENSAJE_COMPANIA_NO_PUBLICADA);
    }
  }

  const codigo = campoCodigo(coleccion);
  if (codigo !== null && cambia(codigo)) {
    const valor = canonizarReferencia(datos[codigo]);
    if (valor !== '' && (await leerColeccion(coleccion)).some(d => d.id !== registroId && canonizarReferencia(d.datos[codigo]) === valor)) {
      throw new PublicacionError(mensajeCodigoRepetido(valor));
    }
  }

  const sigla = 'Sigla Compañía';
  if (coleccion === 'companias' && sigla in datos
    && (p.tipo === 'alta' || claveSigla(datos[sigla]) !== claveSigla(p.antes?.[sigla]))) {
    const r = evaluarSigla(datos[sigla], await leerSiglasCompanias(), registroId);
    if (r.estado === 'error') throw new PublicacionError(r.mensaje);
  }
}

async function verificarBorrado(coleccion: ColeccionCorpus, antes: DocumentData): Promise<void> {
  let motivo: string | null = null;
  if (coleccion === 'transacciones') motivo = await vinculosDeTransaccion(Number(antes['Num']));
  else if (coleccion === 'documentos') motivo = await vinculosDeDocumento(antes['Doc']);
  else if (coleccion === 'companias') motivo = await vinculosDeCompania(antes);
  if (motivo !== null) throw new PublicacionError(motivo);
}

/**
 * Publica una propuesta pendiente: en una sola transacción escribe el registro, el estado de la
 * propuesta y la bitácora.
 *
 * Dentro de la transacción solo se verifican el estado de la propuesta y el conflicto del registro
 * de destino. Las referencias, la unicidad (códigos y siglas) y los vínculos que impiden un borrado
 * requieren consultas y se comprueban antes de ella: queda una ventana de concurrencia en la que
 * otro cambio puede invalidarlos sin que la transacción lo advierta.
 */
export async function publicarPropuesta(id: string): Promise<void> {
  const refPropuesta = doc(db, 'propuestas', id);
  const p = (await getDoc(refPropuesta)).data() as Propuesta | undefined;
  if (p?.estado !== 'pendiente') throw new PublicacionError(MENSAJE_NO_PENDIENTE);

  // El contenido de una propuesta es inmutable (reglas): lo verificado aquí es lo que se publica.
  const datos = p.datos === null ? null : sinCamposRetirados(p.coleccion, p.datos);
  if (datos === null) await verificarBorrado(p.coleccion, p.antes ?? {});
  else await verificarContenido(p, datos);

  const destino = doc(db, p.coleccion, p.registroId);
  const entrada = doc(collection(db, 'logs'));
  const revisor = auth.currentUser?.email ?? 'desconocido';

  await runTransaction(db, async tx => {
    const vigente = (await tx.get(refPropuesta)).data();
    if (vigente?.estado !== 'pendiente') throw new PublicacionError(MENSAJE_NO_PENDIENTE);
    const actual = (await tx.get(destino)).data();
    const conflicto = p.tipo === 'alta'
      ? actual !== undefined
      : actual === undefined || !iguales(sinId(actual), p.antes);
    if (conflicto) throw new PublicacionError(MENSAJE_CONFLICTO);

    if (datos === null) tx.delete(destino);
    else if (p.tipo === 'alta') tx.set(destino, datos);
    else tx.update(destino, datos);

    tx.update(refPropuesta, { estado: 'publicada', revisadaPor: revisor, revisadaEn: serverTimestamp() });
    tx.set(entrada, {
      action: p.tipo === 'alta' ? 'CREATE' : p.tipo === 'edicion' ? 'EDIT' : 'DELETE',
      collection: p.coleccion,
      recordId: p.registroId,
      user: revisor,
      timestamp: serverTimestamp(),
      details: { propuestaId: id, propuestoPor: p.autor, registro: datos ?? p.antes },
    });
  });
  // La escritura no pasa por logAction: se descarta aquí el índice de búsqueda en caché.
  invalidarIndice();
}

/** Descarta una propuesta pendiente. El motivo es opcional y se omite si está vacío. */
export async function descartarPropuesta(id: string, motivo = ''): Promise<void> {
  const texto = motivo.trim();
  if (texto.length > MAX_LONGITUD_MOTIVO) {
    throw new PublicacionError(`El motivo no puede superar los ${MAX_LONGITUD_MOTIVO} caracteres.`);
  }
  await updateDoc(doc(db, 'propuestas', id), {
    estado: 'descartada',
    revisadaPor: auth.currentUser?.email ?? 'desconocido',
    revisadaEn: serverTimestamp(),
    ...(texto === '' ? {} : { motivo: texto }),
  });
}
