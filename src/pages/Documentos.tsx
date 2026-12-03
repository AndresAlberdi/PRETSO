import { useEffect, useMemo, useState } from "react";
import { collection, getDocs, query } from "firebase/firestore";
import { db } from "../firebase";
import { cleanFirebaseData } from "../utils";
import { useCanLoad } from "../hooks/useCanEdit";
import CeldaAdmin from "../components/CeldaAdmin";
import ConfirmModal from "../components/ConfirmModal";
import { codigoError } from "../utils/codigoError";
import BusyModal from "../components/BusyModal";
import { escribirBorrado, escribirEdicion } from "../utils/publicacion/escritor";
import { useDebeProponer } from "../hooks/useDebeProponer";
import { usePropuestasPendientes } from "../hooks/usePropuestasPendientes";
import { AvisoRevision, MarcaPendiente } from "../components/AvisoRevision";
import { CambioPendienteError } from "../utils/publicacion/propuestas";
import GenericCreateModal from "../components/GenericCreateModal";
import GenericEditModal from "../components/GenericEditModal";
import { useSortableTable } from "../hooks/useSortableTable";
import SortableTh from "../components/SortableTh";
import SearchBar, { type SearchFilter } from "../components/SearchBar";
import { filtrarRegistros } from "../utils/filtrarRegistros";
import { CAMPOS_BUSQUEDA_DOCUMENTOS } from "../utils/camposBusqueda";
import BotonDescargaXml from "../components/BotonDescargaXml";
import { archivosDeColeccion, blobConsulta, nombreDescarga, unidadConsulta, SLUG_CONSULTA } from "../utils/dataset/consultas";
import { leerDatosConsulta } from "../utils/dataset/datosConsulta";

const SEARCH_CATEGORIES = [
  { id: 'doc', label: 'Doc ID' },
  { id: 'all', label: 'Texto libre' },
];

export default function Documentos() {
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const canLoad = useCanLoad();
  const [recordToDelete, setRecordToDelete] = useState<any>(null);
  const [errorOperacion, setErrorOperacion] = useState<string | null>(null);
  const [deleteErrorAlert, setDeleteErrorAlert] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [recordToEdit, setRecordToEdit] = useState<any | null>(null);
  const debeProponer = useDebeProponer();
  const revision = usePropuestasPendientes('documentos');

  const [filters, setFilters] = useState<SearchFilter[]>([]);
  const filteredData = useMemo(() => filtrarRegistros(data, filters, CAMPOS_BUSQUEDA_DOCUMENTOS), [data, filters]);

  const { items: sortedData, requestSort, sortConfig } = useSortableTable(filteredData);

  useEffect(() => {
    async function fetchData() {
      const q = query(collection(db, "documentos"));
      const snap = await getDocs(q);
      const sorted = snap.docs.map(cleanFirebaseData).sort(
        (a, b) => Number(a["Doc"] || 0) - Number(b["Doc"] || 0)
      );
      setData(sorted);
      setLoading(false);
    }
    fetchData();
  }, []);

  const checkReferentialIntegrity = async (docId: string) => {
    const tQuery = query(collection(db, "transacciones"));
    const snap = await getDocs(tQuery);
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
  };

  const attemptDelete = async (row: any) => {
    setIsAnalyzing(true);
    const [error] = await Promise.all([
      checkReferentialIntegrity(row["Doc"]),
      new Promise(resolve => setTimeout(resolve, 1000))
    ]);
    setIsAnalyzing(false);
    if (error) {
      setDeleteErrorAlert(error);
    } else {
      setRecordToDelete(row);
    }
  };

  const handleDelete = async () => {
    if (!recordToDelete) return;
    try {
      const resultado = await escribirBorrado('documentos', recordToDelete.id, recordToDelete, debeProponer);
      if (resultado.modo === 'propuesto') {
        revision.anunciar('borrado', recordToDelete.id);
        setRecordToDelete(null);
        return;
      }
      setData(data.filter(d => d.id !== recordToDelete.id));
      setRecordToDelete(null);
    } catch (error) {
      console.error('No se pudo borrar el documento:', codigoError(error));
      setRecordToDelete(null);
      setErrorOperacion(error instanceof CambioPendienteError ? error.message : 'No se pudo borrar el documento. Inténtelo de nuevo.');
    }
  };

  const handleSave = async (updatedRecord: any) => {
    try {
      const { id, ...dataToSave } = updatedRecord;
      const resultado = await escribirEdicion('documentos', id, dataToSave, recordToEdit, debeProponer);
      if (resultado.modo === 'propuesto') {
        revision.anunciar('edicion', id);
        setRecordToEdit(null);
        return;
      }
      setData(data.map(d => d.id === id ? updatedRecord : d).sort(
        (a, b) => Number(a["Doc"] || 0) - Number(b["Doc"] || 0)
      ));
      setRecordToEdit(null);
    } catch (error) {
      // El formulario muestra este motivo en su propio aviso.
      if (error instanceof CambioPendienteError) throw error;
      console.error('No se pudo actualizar el documento:', codigoError(error));
      alert("Error al actualizar el documento.");
    }
  };

  return (
    <div>
      <div className="cabecera-pagina" style={{ flexWrap: 'wrap' }}>
        <div>
          <h1>Documentos</h1>
        </div>
        <div className="acciones-cabecera">
          <SearchBar onSearch={setFilters} categories={SEARCH_CATEGORIES} />
          {canLoad && (
            <button type="button" className="boton boton-editor" onClick={() => setIsCreateOpen(true)}>Nuevo registro</button>
          )}
        </div>
      </div>
      
      <AvisoRevision revision={revision} />
      {loading ? <p>Cargando datos...</p> : (
        <>
        <output aria-live="polite" style={{ display: 'block', margin: '0 0 0.5rem' }}>
          {filteredData.length === 0 && filters.length > 0
            ? 'No se encontraron registros con los filtros aplicados.'
            : `Mostrando ${filteredData.length} de ${data.length} registros`}
        </output>
        {sortedData.length > 0 && (
          <BotonDescargaXml
            key={JSON.stringify(filters)}
            texto="Descargar resultados (XML)"
            generar={async () => {
              const ahora = new Date();
              const datos = await leerDatosConsulta();
              const archivos = archivosDeColeccion('documentos', sortedData, datos, ahora, unidadConsulta(filters.length ? filters.map(f => f.query).join(' + ') : null));
              return { nombre: nombreDescarga([SLUG_CONSULTA.documentos, 'resultados'], ahora, 'xml'), blob: await blobConsulta(archivos, 'xml', ahora) };
            }}
          />
        )}
        <div className="tabla-desplazable">
          <table className="sortable">
            <caption className="visually-hidden">Documentos</caption>
            <thead>
              <tr>
                <SortableTh label="Doc ID" sortKey="Doc" sortConfig={sortConfig} onSort={requestSort} style={{ width: '80px', textAlign: 'center' }} />
                <th scope="col">Documento</th>
                {canLoad && <th scope="col">Admin</th>}
              </tr>
            </thead>
            <tbody>
              {sortedData.map(row => (
                <tr key={row.id}>
                  <td style={{ textAlign: 'center' }}>{row["Doc"]}<MarcaPendiente revision={revision} id={row.id} /></td>
                  <td style={{ maxWidth: '600px' }}>{row["Documento"]}</td>
                  {canLoad && <CeldaAdmin onEditar={() => setRecordToEdit(row)} onBorrar={() => attemptDelete(row)} />}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}

      {isCreateOpen && (
        <GenericCreateModal 
          collectionName="documentos"
          onClose={() => setIsCreateOpen(false)}
          onProposed={id => revision.anunciar('alta', id)}
          onCreated={(newRecord) => {
            setData(prev => [...prev, newRecord].sort(
              (a, b) => Number(a["Doc"] || 0) - Number(b["Doc"] || 0)
            ));
          }}
        />
      )}

      {recordToEdit && (
        <GenericEditModal
          collectionName="documentos"
          record={recordToEdit}
          onClose={() => setRecordToEdit(null)}
          onSave={handleSave}
        />
      )}

      {isAnalyzing && <BusyModal />}

      {recordToDelete && (
        <ConfirmModal 
          title="Confirmar borrado"
          message={`¿Está seguro de que desea eliminar el documento ${recordToDelete["Doc"]}?`}
          onConfirm={handleDelete}
          onCancel={() => setRecordToDelete(null)}
          confirmText="Borrar"
        />
      )}

      {deleteErrorAlert && (
        <ConfirmModal 
          title="Error de integridad"
          message={deleteErrorAlert}
          onCancel={() => setDeleteErrorAlert(null)}
          isAlertOnly={true}
        />
      )}
      {errorOperacion && (
        <ConfirmModal
          title="No se pudo completar la operación"
          message={errorOperacion}
          onCancel={() => setErrorOperacion(null)}
          isAlertOnly
        />
      )}
    </div>
  );
}
