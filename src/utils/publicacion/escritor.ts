import { deleteDoc, doc, setDoc, updateDoc, type DocumentData, type DocumentReference } from 'firebase/firestore';
import { db } from '../../firebase';
import { logAction } from '../audit';

// Punto único de escritura del corpus (altas, ediciones y borrados desde la interfaz).
export type ColeccionCorpus =
  | 'companias' | 'manejo_de_caja' | 'salarios' | 'corpus_christi'
  | 'indicadores' | 'transacciones' | 'documentos' | 'bibliografia';

export type Resultado = { modo: 'publicado' } | { modo: 'propuesto'; propuestaId: string };

// `_rev` indica que la persona debe proponer en lugar de publicar (revisión previa activa y sin rol
// revisor). Las propuestas aún no existen: por ahora se escribe igual en ambos casos y son las
// reglas de Firestore las que deniegan la escritura a quien no revisa.

export async function escribirAlta(
  col: ColeccionCorpus,
  ref: DocumentReference,
  datos: DocumentData,
  _rev: boolean,
  // Se llama apenas el documento queda escrito, antes de auditar: permite no repetir la escritura.
  alEscribir?: () => void,
): Promise<Resultado> {
  await setDoc(ref, datos);
  alEscribir?.();
  await logAction('CREATE', col, ref.id, datos);
  return { modo: 'publicado' };
}

export async function escribirEdicion(
  col: ColeccionCorpus,
  id: string,
  datos: DocumentData,
  _antes: DocumentData,
  _rev: boolean,
): Promise<Resultado> {
  await updateDoc(doc(db, col, id), datos);
  await logAction('EDIT', col, id, datos);
  return { modo: 'publicado' };
}

export async function escribirBorrado(
  col: ColeccionCorpus,
  id: string,
  antes: DocumentData,
  _rev: boolean,
): Promise<Resultado> {
  await deleteDoc(doc(db, col, id));
  await logAction('DELETE', col, id, antes);
  return { modo: 'publicado' };
}
