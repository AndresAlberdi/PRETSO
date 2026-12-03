import { useEffect, useId, useState } from 'react';
import type { CSSProperties } from 'react';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { db } from '../firebase';
import Modal from './Modal';
import { Resaltado } from './Resaltado';
import { raizDeModal, useDesplazarACoincidencia } from '../hooks/useDesplazarACoincidencia';
import { codigoError } from '../utils/codigoError';
import BotonDescargaXml from './BotonDescargaXml';
import { archivosDeColeccion, blobConsulta, datosVacios, nombreDescarga } from '../utils/dataset/consultas';

const overlayStyle: CSSProperties = { position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(0,0,0,0.7)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' };
const panelStyle: CSSProperties = { background: 'var(--bg-card)', padding: '2rem', borderRadius: '12px', width: '90%', maxWidth: '800px', maxHeight: '90vh', overflowY: 'auto', border: '1px solid var(--border-color)', boxShadow: '0 8px 32px rgba(0,0,0,0.5)' };

interface DocumentModalProps {
  documentCode: string | number;
  termino?: string | null;
  onClose: () => void;
}

export default function DocumentModal({ documentCode, termino = null, onClose }: DocumentModalProps) {
  const [document, setDocument] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const titleId = useId();
  useDesplazarACoincidencia(termino && !loading && document ? `${termino}|${documentCode}` : null, raizDeModal(titleId));

  useEffect(() => {
    async function fetchDocumentDetails() {
      try {
        if (!documentCode) {
          setLoading(false);
          return;
        }

        const dQuery = query(collection(db, 'documentos'), where('Doc', '==', documentCode));
        const dSnapshot = await getDocs(dQuery);
        
        if (!dSnapshot.empty) {
          setDocument(dSnapshot.docs[0].data());
        }
      } catch (error) {
        console.error('No se pudo leer el documento:', codigoError(error));
      } finally {
        setLoading(false);
      }
    }
    fetchDocumentDetails();
  }, [documentCode]);

  return (
    <Modal labelledBy={titleId} onEscape={onClose} overlayStyle={overlayStyle} panelStyle={panelStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '1rem' }}>
        <h2 id={titleId} style={{ margin: 0, color: 'var(--primary-color)' }}>Documento {documentCode}</h2>
        <button onClick={onClose} style={{ padding: '0.4rem 1rem', background: '#e74c3c', color: 'var(--on-danger)', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>Cerrar</button>
      </div>

      <output style={{ display: 'block' }}>{loading ? <p>Cargando información...</p> : !document ? <p>No se encontró información para el documento {documentCode}.</p> : null}</output>
      {!loading && document && (
        <BotonDescargaXml
          texto="Descargar este documento (XML)"
          generar={async () => {
            const ahora = new Date();
            const archivos = archivosDeColeccion('documentos', [document], datosVacios(), ahora, `Documento ${documentCode}`);
            return { nombre: nombreDescarga(['documento', String(documentCode)], ahora, 'xml'), blob: await blobConsulta(archivos, 'xml', ahora) };
          }}
        />
      )}
      {!loading && document && (
        <div style={{ background: 'rgba(255,255,255,0.05)', padding: '1.5rem', borderRadius: '8px' }}>
          <p style={{ fontSize: '1.1rem', lineHeight: '1.6', whiteSpace: 'pre-wrap', margin: 0 }}>
            {document['Documento'] ? <Resaltado texto={document['Documento']} termino={termino} /> : 'No hay texto registrado.'}
          </p>
        </div>
      )}
    </Modal>
  );
}
