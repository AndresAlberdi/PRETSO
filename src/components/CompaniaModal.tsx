import { useEffect, useId, useState } from 'react';
import type { CSSProperties } from 'react';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { db } from '../firebase';
import Modal from './Modal';
import { Resaltado } from './Resaltado';
import { raizDeModal, useDesplazarACoincidencia } from '../hooks/useDesplazarACoincidencia';
import { etiquetaCampo } from '../utils/etiquetas';
import BotonDescargaXml from './BotonDescargaXml';
import { archivosDeColeccion, blobConsulta, datosVacios, nombreDescarga } from '../utils/dataset/consultas';

const overlayStyle: CSSProperties = {
  position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
  backgroundColor: 'rgba(0,0,0,0.7)', display: 'flex',
  alignItems: 'center', justifyContent: 'center', zIndex: 1000
};
const panelStyle: CSSProperties = {
  background: 'var(--bg-color)', padding: '2rem', borderRadius: '1rem',
  maxWidth: '800px', width: '90%', maxHeight: '90vh', overflowY: 'auto',
  boxShadow: '0 20px 40px rgba(0,0,0,0.5)'
};

interface CompaniaModalProps {
  // Referencia a consultar (número de registro o sigla). Se ignora si llega `compania`.
  sigla?: string;
  // Compañía ya resuelta: con ella no se consulta Firestore.
  compania?: any;
  termino?: string | null;
  onClose: () => void;
}

export default function CompaniaModal({ sigla = '', compania: companiaDada, termino = null, onClose }: CompaniaModalProps) {
  const [consultada, setConsultada] = useState<any | null>(null);
  const [loadingConsulta, setLoadingConsulta] = useState(true);
  const titleId = useId();
  const compania = companiaDada ?? consultada;
  const loading = companiaDada ? false : loadingConsulta;
  useDesplazarACoincidencia(termino && !loading && compania ? `${termino}|${sigla}` : null, raizDeModal(titleId));

  useEffect(() => {
    if (companiaDada) return;
    async function fetchCompania() {
      if (!sigla) return;
      let snap = await getDocs(query(collection(db, 'companias'), where('Indicador de registro', '==', Number(sigla))));
      if (snap.empty) {
        snap = await getDocs(query(collection(db, 'companias'), where('Indicador de registro', '==', sigla)));
      }
      if (snap.empty) {
        snap = await getDocs(query(collection(db, 'companias'), where('Sigla Compañía', '==', sigla)));
      }
      if (!snap.empty) {
        setConsultada(snap.docs[0].data());
      }
      setLoadingConsulta(false);
    }
    fetchCompania();
  }, [sigla, companiaDada]);

  return (
    <Modal labelledBy={titleId} onEscape={onClose} overlayStyle={overlayStyle} panelStyle={panelStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1.5rem', alignItems: 'center' }}>
        <h2 id={titleId}>Detalle de compañía</h2>
        <button onClick={onClose} style={{ padding: '0.5rem 1rem' }}>Cerrar</button>
      </div>
      
      <output style={{ display: 'block' }}>{loading ? <p>Cargando compañía...</p> : !compania ? <p>No se encontró información para la compañía '{sigla}'</p> : null}</output>
      {!loading && compania && (
        <BotonDescargaXml
          texto="Descargar esta compañía (XML)"
          generar={async () => {
            const ahora = new Date();
            const datos = { ...datosVacios(), companias: [compania] };
            const archivos = archivosDeColeccion('companias', [compania], datos, ahora, `Compañía ${String(compania['Sigla Compañía'] ?? sigla)}`);
            return { nombre: nombreDescarga(['compania', String(compania['Sigla Compañía'] || sigla || 'sin-sigla')], ahora, 'xml'), blob: await blobConsulta(archivos, 'xml', ahora) };
          }}
        />
      )}
      {!loading && compania && (
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '1rem' }}>
          <caption className="visually-hidden">Datos de la compañía</caption>
          <tbody>
            {Object.keys(compania).map((key) => {
              if (key === 'Indicador de registro' || key === 'id') return null;
              if (!compania[key] || compania[key] === '') return null;
              return (
                <tr key={key} style={{ borderBottom: '1px solid var(--border-color)' }}>
                  <th scope="row" style={{ padding: '0.75rem', textAlign: 'left', width: '30%', color: 'var(--accent-color)' }}>{etiquetaCampo(key)}</th>
                  <td style={{ padding: '0.75rem', textAlign: 'left' }}><Resaltado texto={compania[key]} termino={termino} anio={key === 'Temporadas teatrales'} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Modal>
  );
}
