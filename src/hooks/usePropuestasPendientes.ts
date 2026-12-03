import { useCallback, useEffect, useState } from 'react';
import { useAdmin } from '../context/AdminContext';
import { codigoError } from '../utils/codigoError';
import type { ColeccionCorpus } from '../utils/publicacion/escritor';
import {
  AVISO_BORRADO_PENDIENTE, AVISO_CAMBIO_PENDIENTE, leerRegistrosPendientes, type TipoPropuesta,
} from '../utils/publicacion/propuestas';

// Cambios pendientes de una colección, solo para administradores y solo con la revisión previa
// activa: en cualquier otro caso no consulta nada.
export function usePropuestasPendientes(coleccion: ColeccionCorpus) {
  const { isAdmin, revisionPrevia } = useAdmin();
  const activa = isAdmin === true && revisionPrevia === true;
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set());
  // `n` distingue dos avisos seguidos con el mismo texto, para que se anuncien ambos.
  const [aviso, setAviso] = useState({ texto: '', n: 0 });

  useEffect(() => {
    if (!activa) return;
    let vigente = true;
    leerRegistrosPendientes(coleccion)
      .then(leidos => { if (vigente) setIds(previos => new Set([...previos, ...leidos])); })
      .catch((error: unknown) => console.error('No se pudieron leer los cambios pendientes:', codigoError(error)));
    return () => { vigente = false; };
  }, [activa, coleccion]);

  const anunciar = useCallback((tipo: TipoPropuesta, registroId: string) => {
    setIds(previos => new Set([...previos, registroId]));
    const texto = tipo === 'borrado' ? AVISO_BORRADO_PENDIENTE : AVISO_CAMBIO_PENDIENTE;
    setAviso(previo => ({ texto, n: previo.n + 1 }));
  }, []);

  return { activa, estaPendiente: (id: string) => activa && ids.has(id), aviso, anunciar };
}
