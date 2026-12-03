import React, { useEffect, useId, useRef, useState } from 'react';
import { collection, query, getDocs } from 'firebase/firestore';
import { db } from '../firebase';
import { cleanFirebaseData } from '../utils';
import { canonizarReferencia, esCampoCompaniaCorpus } from '../utils/referenciaCompania';
import { CAMPOS_EMPLEADOR_OTRO, esEmpleadorOtro, textoManual, validarEmpleadorOtro } from '../utils/empleadorSalario';
import CamposEmpleadorSalario, { type TipoEmpleador } from './CamposEmpleadorSalario';
import { useAdmin } from '../context/AdminContext';
import { useDebeProponer } from '../hooks/useDebeProponer';
import { CambioPendienteError, TEXTO_ENVIAR_A_REVISION, leerSiglasVigentes } from '../utils/publicacion/propuestas';
import {
  prepararSigla, claveSigla, errorFormatoSigla, evaluarSigla, lineaParecido, introAvisoSigla,
  TITULO_AVISO_SIGLA, CIERRE_AVISO_SIGLA, MENSAJE_VERIFICACION_SIGLA, type ParecidoSigla,
} from '../utils/siglas';
import { propsCorrector } from '../utils/correctorOrtografico';
import SelectorCompania from './SelectorCompania';
import Modal from './Modal';
import ConfirmModal from './ConfirmModal';
import { esCampoRetirado } from '../utils/camposRetirados';
import { etiquetaCampo, nombreColeccion } from '../utils/etiquetas';
import { codigoError } from '../utils/codigoError';

interface GenericEditModalProps {
  collectionName: string;
  record: any;
  onSave: (updatedRecord: any) => Promise<void>;
  onClose: () => void;
}

const TEXTAREA_FIELDS = [
  'Documento',
  'Noticia',
  'Referencias bibliográficas',
  'Fuentes para la generación del dato'
];

const READONLY_FIELDS = [
  'Doc',
  'Num',
  'Indicador de registro'
];

const overlayStyle: React.CSSProperties = {
  position: 'fixed',
  top: 0, left: 0, right: 0, bottom: 0,
  backgroundColor: 'rgba(0,0,0,0.6)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 2000
};

const panelStyle: React.CSSProperties = {
  background: 'var(--bg-card)',
  padding: '2rem',
  borderRadius: '12px',
  maxWidth: '600px',
  width: '90%',
  maxHeight: '90vh',
  overflowY: 'auto',
  border: '1px solid var(--border-color)',
  boxShadow: '0 8px 32px rgba(0,0,0,0.3)'
};

export default function GenericEditModal({ collectionName, record, onSave, onClose }: GenericEditModalProps) {
  const [formData, setFormData] = useState<any>({ ...record });
  const [loading, setLoading] = useState(false);
  const submitRef = useRef<HTMLButtonElement>(null);
  const debeProponer = useDebeProponer();
  const revisionPrevia = useAdmin().revisionPrevia === true;
  const savingRef = useRef(false);
  // Se activa con cualquier edición del usuario; decide si Escape pide confirmar el descarte.
  const [touched, setTouched] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const titleId = useId();
  const fieldIdBase = useId();
  const errorId = `${fieldIdBase}-error`;
  const [error, setError] = useState<string | null>(null);
  const [errorEnSigla, setErrorEnSigla] = useState(false);
  // Remuneraciones: el empleador es una compañía de la lista u «otro», escrito a mano.
  const esSalarios = collectionName === 'salarios';
  const [tipoEmpleador, setTipoEmpleador] = useState<TipoEmpleador>(() => (esSalarios && esEmpleadorOtro(record) ? 'otro' : 'compania'));
  const [errorCampo, setErrorCampo] = useState<string | null>(null);
  const camposEmpleador: readonly string[] = ['Sigla Compañía', ...CAMPOS_EMPLEADOR_OTRO];
  // Aviso (no bloqueante) de sigla parecida a otra; la aceptación queda atada a la sigla aceptada.
  const [avisoSigla, setAvisoSigla] = useState<{ sigla: string; parecidos: ParecidoSigla[] } | null>(null);
  const avisoAceptadoRef = useRef<string | null>(null);
  const [documents, setDocuments] = useState<any[]>([]);
  const [companias, setCompanias] = useState<any[]>([]);
  const [companiasCargadas, setCompaniasCargadas] = useState(false);

  // Colecciones cuyo campo de compañía es una referencia (número de registro), no texto libre
  const referenciaCompania = (key: string) =>
    (['manejo_de_caja', 'salarios', 'indicadores'].includes(collectionName) && key === 'Sigla Compañía') ||
    (collectionName === 'corpus_christi' && esCampoCompaniaCorpus(key));

  useEffect(() => {
    async function loadDocuments() {
      if (collectionName === 'transacciones') {
        try {
          const qDocs = query(collection(db, 'documentos'));
          const snapDocs = await getDocs(qDocs);
          const docList = snapDocs.docs.map(cleanFirebaseData).sort((a, b) => Number(a.Doc) - Number(b.Doc));
          setDocuments(docList);
        } catch (error) {
          console.error('No se pudieron cargar los documentos:', codigoError(error));
        }
      }
    }
    async function loadCompanias() {
      if (['manejo_de_caja', 'salarios', 'indicadores', 'corpus_christi'].includes(collectionName)) {
        try {
          const snap = await getDocs(query(collection(db, 'companias')));
          setCompanias(snap.docs.map(cleanFirebaseData));
        } catch (error) {
          console.error('No se pudieron cargar las compañías:', codigoError(error));
        } finally {
          setCompaniasCargadas(true);
        }
      }
    }
    loadDocuments();
    loadCompanias();
  }, [collectionName]);

  const handleChange = (key: string, value: any) => {
    setTouched(true);
    setFormData((prev: any) => ({ ...prev, [key]: value }));
    if (esSalarios && errorCampo) {
      setErrorCampo(null);
      setError(null);
    }
    // Al corregir la sigla se limpia el error que la señalaba.
    if (esSiglaCompania(key)) {
      setErrorEnSigla(false);
      setError(null);
    }
  };

  const esSiglaCompania = (key: string) => collectionName === 'companias' && key === 'Sigla Compañía';

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    void guardar();
  };

  const guardar = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    // El botón sigue enfocable mientras guarda: se le entrega el foco (WCAG 2.4.3).
    submitRef.current?.focus();
    setLoading(true);

    try {
      setError(null);
      setErrorEnSigla(false);
      setErrorCampo(null);
      // Auto-convert fields back to their original types (number, boolean) before saving
      const processedData = { ...formData };
      for (const key of Object.keys(processedData)) {
        if (key === 'id') continue;
        // El selector de compañía ya entrega el número (o conserva el valor original)
        if (referenciaCompania(key)) continue;
        if (esSalarios && (CAMPOS_EMPLEADOR_OTRO as readonly string[]).includes(key)) continue;
        const originalValue = record[key];

        // Handle number type conversions
        if (typeof originalValue === 'number') {
          processedData[key] = processedData[key] === '' ? null : Number(processedData[key]);
        } 
        // Handle boolean type conversions
        else if (typeof originalValue === 'boolean') {
          processedData[key] = processedData[key] === 'true' || processedData[key] === true;
        }
      }

      // Compañías: solo si la sigla cambió de verdad se exige formato y unicidad (bloquea) y se
      // avisa de las parecidas (no bloquea). Así no se obliga a corregir siglas antiguas al editar otros campos.
      if (collectionName === 'companias' && 'Sigla Compañía' in processedData) {
        const sigla = prepararSigla(processedData['Sigla Compañía']);
        const textoCambio = formData['Sigla Compañía'] !== record['Sigla Compañía'];
        const claveCambio = claveSigla(sigla) !== claveSigla(record['Sigla Compañía']);
        // Si la persona no tocó la sigla, se conserva el valor original tal cual (tipo y espacios incluidos).
        if (textoCambio || claveCambio) processedData['Sigla Compañía'] = sigla;
        else processedData['Sigla Compañía'] = record['Sigla Compañía'];
        if (claveCambio) {
          const fmt = errorFormatoSigla(sigla);
          if (fmt) {
            setError(fmt);
            setErrorEnSigla(true);
            return;
          }
          let lista;
          try {
            lista = await leerSiglasVigentes(revisionPrevia);
          } catch (err) {
            console.error('No se pudieron verificar las siglas de compañías:', codigoError(err));
            setError(MENSAJE_VERIFICACION_SIGLA);
            return;
          }
          const r = evaluarSigla(sigla, lista, record.id);
          if (r.estado === 'error') {
            setError(r.mensaje);
            setErrorEnSigla(true);
            return;
          }
          if (r.estado === 'aviso' && avisoAceptadoRef.current !== claveSigla(sigla)) {
            setAvisoSigla({ sigla, parecidos: r.parecidos });
            return;
          }
        }
      }

      if (esSalarios) {
        if (tipoEmpleador === 'otro') {
          const falla = validarEmpleadorOtro(processedData);
          if (falla) {
            setError(falla.mensaje);
            setErrorCampo(falla.campo);
            return;
          }
          processedData['Sigla Compañía'] = null;
          for (const c of CAMPOS_EMPLEADOR_OTRO) processedData[c] = textoManual(processedData[c]);
        } else {
          if (canonizarReferencia(processedData['Sigla Compañía']) === '') {
            setError('Debe elegir una compañía existente.');
            setErrorCampo('Sigla Compañía');
            return;
          }
          // Los datos del empleador «otro» dejan de valer; solo se anulan los que el registro ya tenía.
          for (const c of CAMPOS_EMPLEADOR_OTRO) {
            if (c in record) processedData[c] = null;
            else delete processedData[c];
          }
        }
      }

      await onSave(processedData);
    } catch (err) {
      if (!(err instanceof CambioPendienteError)) throw err;
      setError(err.message);
    } finally {
      savingRef.current = false;
      setLoading(false);
    }
  };

  // Sort keys custom function to place primary keys first and Doc1..Doc10 last
  const getSortedKeys = () => {
    const keys = Object.keys(record).filter(k => k !== 'id' && !esCampoRetirado(collectionName, k) && !(esSalarios && camposEmpleador.includes(k)));
    
    let indexField = '';
    if (collectionName === 'documentos') indexField = 'Doc';
    else if (collectionName === 'transacciones') indexField = 'Num';
    else if (keys.includes('Indicador de registro')) indexField = 'Indicador de registro';

    keys.sort((a, b) => {
      // 1. Index field always goes first
      if (a === indexField) return -1;
      if (b === indexField) return 1;

      // 2. Doc1..Doc10 go to the end for transacciones
      const isDocA = /^Doc\d+$/.test(a);
      const isDocB = /^Doc\d+$/.test(b);
      if (isDocA && !isDocB) return 1;
      if (!isDocA && isDocB) return -1;
      if (isDocA && isDocB) {
        const numA = Number(a.replace('Doc', ''));
        const numB = Number(b.replace('Doc', ''));
        return numA - numB;
      }

      // 3. Alphabetical sort for all other fields
      return a.localeCompare(b);
    });

    return keys;
  };

  // Escape no hace nada mientras guarda; sin cambios cierra; con cambios pide confirmar el descarte.
  const handleEscape = () => {
    if (loading) return;
    if (touched) setConfirmDiscard(true);
    else onClose();
  };

  return (
    <>
      <Modal labelledBy={titleId} onEscape={handleEscape} overlayStyle={overlayStyle} panelStyle={panelStyle}>
        <h2 id={titleId} style={{ marginTop: 0, color: 'var(--primary-color)' }}>
          Editar registro: {nombreColeccion(collectionName).toUpperCase()}
        </h2>
        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem', marginTop: '1.5rem' }}>
          {esSalarios && (
            <CamposEmpleadorSalario
              idBase={`${fieldIdBase}-empleador`}
              tipo={tipoEmpleador}
              onTipo={t => { setTouched(true); setErrorCampo(null); setError(null); setTipoEmpleador(t); }}
              companias={companias}
              cargando={!companiasCargadas}
              datos={formData}
              onCampo={handleChange}
              errorCampo={errorCampo}
              errorId={errorId}
              disabled={loading}
            />
          )}
          {getSortedKeys().map((key, i) => {
            const isReadOnly = READONLY_FIELDS.includes(key);
            const isTextarea = TEXTAREA_FIELDS.includes(key);
            const isDocField = /^Doc\d+$/.test(key);
            const displayLabel = etiquetaCampo(key);
            const fieldId = `${fieldIdBase}-campo-${i}`;

            return (
              <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <label htmlFor={fieldId} style={{ fontWeight: 'bold', fontSize: '0.95rem' }}>
                  {displayLabel} {isReadOnly && <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 'normal' }}>(no editable)</span>}
                </label>
                
                {referenciaCompania(key) ? (
                  <SelectorCompania
                    id={fieldId}
                    companias={companias}
                    cargando={!companiasCargadas}
                    value={formData[key]}
                    onChange={v => handleChange(key, v)}
                    disabled={isReadOnly || loading}
                    style={{
                      padding: '0.6rem',
                      borderRadius: '4px',
                      border: '1px solid var(--input-border)',
                      background: 'var(--bg-body)',
                      color: 'var(--text-primary)',
                      fontSize: '0.95rem'
                    }}
                  />
                ) : isDocField ? (
                  <select
                    id={fieldId}
                    value={formData[key] !== null && formData[key] !== undefined ? formData[key] : ''}
                    onChange={e => handleChange(key, e.target.value === '' ? null : Number(e.target.value))}
                    disabled={isReadOnly || loading}
                    style={{
                      padding: '0.6rem',
                      borderRadius: '4px',
                      border: '1px solid var(--input-border)',
                      background: 'var(--bg-body)',
                      color: 'var(--text-primary)',
                      fontSize: '0.95rem'
                    }}
                  >
                    <option value="">Ninguno</option>
                    {documents.map(d => (
                      <option key={d.id} value={d.Doc}>
                        Doc {d.Doc} - {d.Documento ? d.Documento.substring(0, 50) + '...' : ''}
                      </option>
                    ))}
                  </select>
                ) : isTextarea ? (
                  <textarea
                    id={fieldId}
                    {...propsCorrector(key, record[key])}
                    value={formData[key] || ''}
                    onChange={e => handleChange(key, e.target.value)}
                    disabled={isReadOnly || loading}
                    rows={5}
                    style={{
                      padding: '0.6rem',
                      borderRadius: '4px',
                      border: '1px solid var(--input-border)',
                      background: isReadOnly ? 'rgba(255,255,255,0.05)' : 'var(--bg-body)',
                      color: 'var(--text-primary)',
                      fontFamily: 'inherit',
                      fontSize: '0.95rem'
                    }}
                  />
                ) : (
                  <input
                    id={fieldId}
                    {...propsCorrector(key, record[key])}
                    type="text"
                    value={formData[key] !== null && formData[key] !== undefined ? formData[key] : ''}
                    onChange={e => handleChange(key, e.target.value)}
                    disabled={isReadOnly || loading}
                    {...(esSiglaCompania(key) && errorEnSigla ? { 'aria-invalid': true, 'aria-describedby': errorId } : {})}
                    style={{
                      padding: '0.6rem',
                      borderRadius: '4px',
                      border: '1px solid var(--input-border)',
                      background: isReadOnly ? 'rgba(255,255,255,0.05)' : 'var(--bg-body)',
                      color: 'var(--text-primary)',
                      fontSize: '0.95rem'
                    }}
                  />
                )}
              </div>
            );
          })}

          {error && <div id={errorId} role="alert" style={{ color: '#ff4d4f', background: 'rgba(255,77,79,0.1)', padding: '0.8rem', borderRadius: '4px', textAlign: 'center', fontSize: '0.95rem' }}>{error}</div>}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem', marginTop: '1.5rem' }}>
            <button 
              type="button"
              onClick={onClose}
              style={{ padding: '0.5rem 1.2rem', background: '#ccc', color: '#333', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
              disabled={loading}
            >
              Cancelar
            </button>
            <button 
              type="submit"
              ref={submitRef}
              style={{ padding: '0.5rem 1.2rem', background: 'var(--primary-color)', color: 'var(--on-primary)', border: 'none', borderRadius: '4px', cursor: loading ? 'not-allowed' : 'pointer' }}
              aria-disabled={loading || undefined}
            >
              {loading ? 'Guardando...' : debeProponer ? TEXTO_ENVIAR_A_REVISION : 'Guardar cambios'}
            </button>
          </div>
        </form>
      </Modal>
      {confirmDiscard && (
        <ConfirmModal
          title="Descartar cambios"
          message="Hay cambios sin guardar. ¿Desea cerrar el formulario y descartarlos?"
          confirmText="Descartar"
          cancelText="Seguir editando"
          onConfirm={() => { setConfirmDiscard(false); onClose(); }}
          onCancel={() => setConfirmDiscard(false)}
        />
      )}
      {avisoSigla && (
        <ConfirmModal
          title={TITULO_AVISO_SIGLA}
          message={(
            <>
              <p>{introAvisoSigla(avisoSigla.sigla, avisoSigla.parecidos.length)}</p>
              <ul>{avisoSigla.parecidos.map(p => <li key={p.id}>{lineaParecido(p)}</li>)}</ul>
              <p>{CIERRE_AVISO_SIGLA}</p>
            </>
          )}
          confirmText="Guardar de todos modos"
          cancelText="Revisar la sigla"
          onConfirm={() => {
            avisoAceptadoRef.current = claveSigla(avisoSigla.sigla);
            setAvisoSigla(null);
            void guardar();
          }}
          onCancel={() => setAvisoSigla(null)}
        />
      )}
    </>
  );
}
