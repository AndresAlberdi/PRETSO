import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { collection, doc, getDoc, getDocs, query, where, type DocumentData } from 'firebase/firestore';
import { db } from '../firebase';
import { useAdmin } from '../context/AdminContext';
import ConfirmModal from '../components/ConfirmModal';
import { codigoError } from '../utils/codigoError';
import { TEXTO_LIBRE } from '../utils/correctorOrtografico';
import { nombreColeccion } from '../utils/etiquetas';
import { textoVisibleCompania } from '../utils/referenciaCompania';
import { diferencias } from '../utils/publicacion/diferencias';
import {
  MAX_LONGITUD_MOTIVO, MENSAJE_CONFLICTO, MENSAJE_NO_PENDIENTE, PublicacionError, descartarPropuesta,
  publicarPropuesta, type Propuesta,
} from '../utils/publicacion/publicar';
import { iguales, sinId, type TipoPropuesta } from '../utils/publicacion/propuestas';

interface Pendiente {
  id: string;
  propuesta: Propuesta;
  actual: DocumentData | undefined;
}

const ID_TITULO = 'titulo-cambios-pendientes';
const idPropuesta = (id: string) => `propuesta-${id}`;

const TIPOS: Record<TipoPropuesta, string> = { alta: 'Alta', edicion: 'Edición', borrado: 'Eliminación' };

function titulo({ propuesta: p, actual }: Pendiente): string {
  const registro: DocumentData = actual ?? p.antes ?? p.datos ?? {};
  let identificador: string;
  if (p.coleccion === 'companias') identificador = textoVisibleCompania(registro);
  else if (p.coleccion === 'bibliografia') identificador = String(registro['Autores'] ?? '');
  else {
    const campo = p.coleccion === 'documentos' ? 'Doc' : p.coleccion === 'transacciones' ? 'Num' : 'Indicador de registro';
    identificador = registro[campo] === undefined ? '' : `N.º ${registro[campo]}`;
  }
  return `${TIPOS[p.tipo]} en ${nombreColeccion(p.coleccion)}: ${identificador || p.registroId}`;
}

// El destino ya no es el que se tenía al proponer. Si desapareció, la tarjeta lo dice aparte.
function enConflicto(p: Propuesta, actual: DocumentData | undefined): boolean {
  return actual !== undefined && (p.tipo === 'alta' || !iguales(sinId(actual), p.antes));
}

async function leerPendientes() {
  const snap = await getDocs(query(collection(db, 'propuestas'), where('estado', '==', 'pendiente')));
  const lista = await Promise.all(snap.docs.map(async d => {
    const propuesta = d.data() as Propuesta;
    const actual = (await getDoc(doc(db, propuesta.coleccion, propuesta.registroId))).data();
    return { id: d.id, propuesta, actual };
  }));
  // De la más antigua a la más reciente: lo referenciado suele proponerse antes.
  lista.sort((a, b) => (a.propuesta.creadaEn?.toMillis() ?? 0) - (b.propuesta.creadaEn?.toMillis() ?? 0));
  const companias = lista.length === 0 ? [] : (await getDocs(collection(db, 'companias'))).docs.map(d => d.data());
  return { lista, companias };
}

export default function CambiosPendientes() {
  const { isReviewer, revisionPrevia, user } = useAdmin();
  // Publica y descarta quien revisa; con la revisión apagada, cualquier administrador.
  const resuelve = isReviewer === true || revisionPrevia !== true;
  const [pendientes, setPendientes] = useState<Pendiente[]>([]);
  const [companias, setCompanias] = useState<DocumentData[]>([]);
  const [estado, setEstado] = useState<'cargando' | 'listo' | 'error'>('cargando');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [anuncio, setAnuncio] = useState('');
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [aDescartar, setADescartar] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const motivoId = useId();
  const enCurso = useRef(false);
  const destinoFoco = useRef<string | null>(null);

  useEffect(() => {
    let vigente = true;
    leerPendientes()
      .then(({ lista, companias: leidas }) => {
        if (!vigente) return;
        setPendientes(lista);
        setCompanias(leidas);
        setEstado('listo');
      })
      .catch((error: unknown) => {
        console.error('No se pudieron leer los cambios pendientes:', codigoError(error));
        if (vigente) setEstado('error');
      });
    return () => { vigente = false; };
  }, []);

  // Cuando una propuesta sale de la lista, el foco va a la siguiente o, si no queda, al título.
  useLayoutEffect(() => {
    if (destinoFoco.current === null) return;
    document.getElementById(destinoFoco.current)?.focus();
    destinoFoco.current = null;
  }, [pendientes]);

  const resolver = async (id: string, accion: () => Promise<void>, hecho: string, fallo: string) => {
    if (enCurso.current) return;
    enCurso.current = true;
    setOcupada(id);
    setAnuncio('');
    setErrores(previos => ({ ...previos, [id]: '' }));
    const retirar = (aviso: string) => {
      const siguiente = pendientes[pendientes.findIndex(p => p.id === id) + 1];
      destinoFoco.current = siguiente ? idPropuesta(siguiente.id) : ID_TITULO;
      setPendientes(previos => previos.filter(p => p.id !== id));
      setAnuncio(aviso);
    };
    try {
      await accion();
      retirar(hecho);
    } catch (error) {
      // Otra persona ya la resolvió: la fila sobra y el motivo queda en el anuncio.
      if (error instanceof PublicacionError && error.message === MENSAJE_NO_PENDIENTE) {
        retirar(error.message);
        return;
      }
      const propio = error instanceof PublicacionError;
      if (!propio) console.error(fallo, codigoError(error));
      setErrores(previos => ({ ...previos, [id]: propio ? error.message : `${fallo} Inténtelo de nuevo.` }));
    } finally {
      enCurso.current = false;
      setOcupada(null);
    }
  };

  const publicar = (id: string) => void resolver(id, () => publicarPropuesta(id), 'El cambio se publicó.', 'No se pudo publicar el cambio.');

  const confirmarDescarte = () => {
    const id = aDescartar;
    if (id === null) return;
    setADescartar(null);
    void resolver(id, () => descartarPropuesta(id, motivo), 'La propuesta se descartó.', 'No se pudo descartar la propuesta.');
  };

  return (
    <div>
      <div className="cabecera-pagina">
        <h1 id={ID_TITULO} tabIndex={-1}>Cambios pendientes de publicación</h1>
      </div>
      {revisionPrevia === true && <p>Revisión previa activada.</p>}
      <output aria-live="polite" style={{ display: 'block' }}>{anuncio}</output>

      {estado === 'cargando' && <p>Cargando datos...</p>}
      {estado === 'error' && <p role="alert">No se pudieron cargar los cambios pendientes. Recargue la página para intentarlo de nuevo.</p>}
      {estado === 'listo' && pendientes.length === 0 && <p>No hay cambios pendientes de publicación.</p>}

      {pendientes.map(item => {
        const { id, propuesta, actual } = item;
        const encabezado = titulo(item);
        const cambios = diferencias(propuesta, actual, companias);
        const puedeDescartar = resuelve || (!!user?.email && propuesta.autor === user.email);
        const idEncabezado = idPropuesta(id);
        return (
          <section key={id} className="propuesta" aria-labelledby={idEncabezado}>
            <h2 id={idEncabezado} tabIndex={-1}>{encabezado}</h2>
            <p>Propuesto por {propuesta.autor}{propuesta.creadaEn ? ` el ${propuesta.creadaEn.toDate().toLocaleString('es')}` : ''}.</p>
            {propuesta.tipo !== 'alta' && actual === undefined && <p>El registro ya no existe.</p>}
            {enConflicto(propuesta, actual) && errores[id] !== MENSAJE_CONFLICTO && <p className="aviso-busqueda">{MENSAJE_CONFLICTO}</p>}
            {cambios.length === 0 ? <p>No hay diferencias con el valor actual.</p> : (
              <div className="tabla-desplazable">
                <table className="tabla-diferencias">
                  <caption className="visually-hidden">Diferencias. {encabezado}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Campo</th>
                      <th scope="col">Valor actual</th>
                      <th scope="col">Valor propuesto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cambios.map(c => (
                      <tr key={c.campo}>
                        <th scope="row">{c.etiqueta}</th>
                        <td>{c.actual}</td>
                        <td>{c.propuesto}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {errores[id] && <p role="alert" className="aviso-busqueda">{errores[id]}</p>}
            <div className="acciones-propuesta">
              {resuelve && (
                <button type="button" className="boton boton-primario" aria-describedby={idEncabezado} aria-disabled={ocupada !== null || undefined} onClick={() => publicar(id)}>
                  Publicar
                </button>
              )}
              {puedeDescartar && (
                <button type="button" className="boton boton-secundario" aria-describedby={idEncabezado} aria-disabled={ocupada !== null || undefined} onClick={() => { if (!enCurso.current) { setMotivo(''); setADescartar(id); } }}>
                  Descartar
                </button>
              )}
            </div>
          </section>
        );
      })}

      {aDescartar !== null && (
        <ConfirmModal
          title="Descartar propuesta"
          message={(
            <>
              <p>La propuesta quedará descartada y el registro no cambiará.</p>
              <div className="motivo-descarte">
                <label htmlFor={motivoId}>Motivo (opcional)</label>
                <textarea {...TEXTO_LIBRE} id={motivoId} rows={3} maxLength={MAX_LONGITUD_MOTIVO} value={motivo} onChange={e => setMotivo(e.target.value)} />
              </div>
            </>
          )}
          confirmText="Descartar"
          onConfirm={confirmarDescarte}
          onCancel={() => setADescartar(null)}
        />
      )}
    </div>
  );
}
