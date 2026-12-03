import { deleteDoc, doc, setDoc, updateDoc, type DocumentData, type DocumentReference } from 'firebase/firestore';
import { db } from '../../firebase';
import { logAction } from '../audit';
import { proponer } from './propuestas';

// Punto único de escritura del corpus (altas, ediciones y borrados desde la interfaz).
export type ColeccionCorpus =
  | 'companias' | 'manejo_de_caja' | 'salarios' | 'corpus_christi'
  | 'indicadores' | 'transacciones' | 'documentos' | 'bibliografia';

export type Resultado = { modo: 'publicado' } | { modo: 'propuesto'; propuestaId: string };

// `rev` indica que la persona debe proponer en lugar de publicar (revisión previa activa y sin rol
// revisor): no se toca el corpus ni la bitácora, solo se crea una propuesta.

export async function escribirAlta(
  col: ColeccionCorpus,
  ref: DocumentReference,
  datos: DocumentData,
  rev: boolean,
  // Se llama apenas el documento (o la propuesta) queda escrito: permite no repetir la escritura.
  alEscribir?: () => void,
): Promise<Resultado> {
  if (rev) {
    // El id del registro queda reservado en `ref`; el documento se crea al publicar.
    const propuestaId = await proponer({ tipo: 'alta', coleccion: col, registroId: ref.id, datos, clave: ref });
    alEscribir?.();
    return { modo: 'propuesto', propuestaId };
  }
  await setDoc(ref, datos);
  alEscribir?.();
  await logAction('CREATE', col, ref.id, datos);
  return { modo: 'publicado' };
}

export async function escribirEdicion(
  col: ColeccionCorpus,
  id: string,
  datos: DocumentData,
  antes: DocumentData,
  rev: boolean,
): Promise<Resultado> {
  if (rev) {
    const propuestaId = await proponer({ tipo: 'edicion', coleccion: col, registroId: id, datos, clave: antes });
    return { modo: 'propuesto', propuestaId };
  }
  await updateDoc(doc(db, col, id), datos);
  await logAction('EDIT', col, id, datos);
  return { modo: 'publicado' };
}

export async function escribirBorrado(
  col: ColeccionCorpus,
  id: string,
  antes: DocumentData,
  rev: boolean,
): Promise<Resultado> {
  if (rev) {
    const propuestaId = await proponer({ tipo: 'borrado', coleccion: col, registroId: id, datos: null, clave: antes });
    return { modo: 'propuesto', propuestaId };
  }
  await deleteDoc(doc(db, col, id));
  await logAction('DELETE', col, id, antes);
  return { modo: 'publicado' };
}
