// Comprobaciones de integridad referencial previas a un borrado. Las usan las páginas del corpus y
// la publicación de borrados propuestos. Devuelven el motivo del bloqueo o null; si una lectura
// falla, el error se propaga (fallo cerrado).
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { contarReferenciasACompania } from './integridadCompanias';
import type { CompaniaRef } from './referenciaCompania';

const SECCIONES_VINCULADAS = [
  { name: 'manejo_de_caja', label: 'Caja' },
  { name: 'salarios', label: 'Remuneraciones' },
  { name: 'corpus_christi', label: 'Corpus Christi' },
  { name: 'indicadores', label: 'Indicadores' },
];

export async function vinculosDeTransaccion(transactionNum: number): Promise<string | null> {
  for (const coll of SECCIONES_VINCULADAS) {
    const q = query(collection(db, coll.name), where('Transacción', '==', transactionNum));
    const snap = await getDocs(q);
    if (!snap.empty) {
      return `Esta transacción está vinculada a ${snap.size} registro(s) en ${coll.label}. No se puede borrar.`;
    }
  }
  return null;
}

export async function vinculosDeDocumento(docId: unknown): Promise<string | null> {
  const snap = await getDocs(query(collection(db, 'transacciones')));
  let linkedCount = 0;

  snap.docs.forEach(d => {
    const t = d.data();
    for (let i = 1; i <= 10; i++) {
      if (t[`Doc${i}`] === Number(docId)) {
        linkedCount++;
        break;
      }
    }
  });

  if (linkedCount > 0) {
    return `Este documento está vinculado a ${linkedCount} transacción(es). No se puede borrar.`;
  }
  return null;
}

export async function vinculosDeCompania(compania: CompaniaRef): Promise<string | null> {
  let totalLinks = 0;
  const messageParts: string[] = [];

  for (const coll of SECCIONES_VINCULADAS) {
    const count = await contarReferenciasACompania(coll.name, compania);
    if (count > 0) {
      totalLinks += count;
      messageParts.push(`${count} en ${coll.label}`);
    }
  }

  if (totalLinks > 0) {
    return `Esta compañía está vinculada a ${totalLinks} registro(s) (${messageParts.join(', ')}). No se puede borrar.`;
  }
  return null;
}
