import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { auth } from '../firebase';
import { generateDatabaseXml, downloadXml, generateZipBlob, uploadToGoogleDrive } from '../utils/backup';
import { generateDatabaseXlsx, downloadXlsx } from '../utils/xlsxExport';
import { leerDatosDataset } from '../utils/dataset/leerDatos';
import { generarDatasetZip } from '../utils/dataset/generarDataset';
import { GOOGLE_CLIENT_ID_STORAGE_KEY, resolveGoogleClientId } from '../utils/googleClientId';
import Modal from '../components/Modal';
import { TEXTO_CODIGO } from '../utils/correctorOrtografico';
import { codigoError } from '../utils/codigoError';

export default function Administracion() {
  const [configuringClientId, setConfiguringClientId] = useState(false);
  const [clientId, setClientId] = useState(() => resolveGoogleClientId(localStorage.getItem(GOOGLE_CLIENT_ID_STORAGE_KEY)));
  const [backupStatus, setBackupStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [statusMessage, setStatusMessage] = useState('');
  const clientIdTitleId = useId();
  const clientIdDescId = useId();
  const clientIdInputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const enCurso = useRef(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Evita que un aviso de éxito anterior rehabilite los botones durante una nueva exportación.
  useEffect(() => () => clearTimeout(idleTimer.current), []);
  const programarReposo = () => {
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => setBackupStatus('idle'), 3000);
  };

  const handleDownloadXml = async () => {
    if (backupStatus === 'loading') return;
    clearTimeout(idleTimer.current);
    try {
      setBackupStatus('loading');
      setStatusMessage('Generando volcado de base de datos XML...');
      const xml = await generateDatabaseXml();
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const formattedDate = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      downloadXml(xml, `pretso_database_${formattedDate}.xml`);
      setBackupStatus('success');
      setStatusMessage('¡Volcado XML descargado exitosamente!');
      programarReposo();
    } catch (err: unknown) {
      console.error('No se pudo descargar el volcado XML:', codigoError(err));
      setBackupStatus('error');
      setStatusMessage('No se pudo generar el volcado XML. Vuelva a intentarlo; si el error persiste, avise al equipo técnico.');
    }
  };

  const handleDownloadXlsx = async () => {
    if (backupStatus === 'loading') return;
    clearTimeout(idleTimer.current);
    try {
      setBackupStatus('loading');
      setStatusMessage('Generando volcado de base de datos XLSX...');
      const blob = await generateDatabaseXlsx();
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const formattedDate = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      downloadXlsx(blob, `pretso_database_${formattedDate}.xlsx`);
      setBackupStatus('success');
      setStatusMessage('¡Volcado XLSX descargado exitosamente!');
      programarReposo();
    } catch (err: unknown) {
      console.error('No se pudo descargar el volcado XLSX:', codigoError(err));
      setBackupStatus('error');
      setStatusMessage('No se pudo generar el volcado XLSX. Vuelva a intentarlo; si el error persiste, avise al equipo técnico.');
    }
  };

  const handleDownloadDataset = async () => {
    if (backupStatus === 'loading' || enCurso.current) return;
    enCurso.current = true;
    clearTimeout(idleTimer.current);
    try {
      setBackupStatus('loading');
      setStatusMessage('Generando el dataset; puede tardar unos minutos...');
      const ahora = new Date();
      const datos = await leerDatosDataset();
      const { nombre, blob } = await generarDatasetZip(datos, ahora);
      downloadXlsx(blob, nombre);
      setBackupStatus('success');
      setStatusMessage('¡Dataset descargado exitosamente!');
      programarReposo();
    } catch (err) {
      console.error('No se pudo generar el dataset:', codigoError(err));
      setBackupStatus('error');
      setStatusMessage('No se pudo generar el dataset. Vuelva a intentarlo; si el error persiste, avise al equipo técnico.');
    } finally {
      enCurso.current = false;
    }
  };

  const handleGoogleDriveBackup = async () => {
    if (backupStatus === 'loading') return;
    if (!clientId) {
      setConfiguringClientId(true);
      return;
    }

    try {
      setBackupStatus('loading');
      setStatusMessage('Iniciando autorización con Google...');

      const google = (window as any).google;
      if (!google || !google.accounts || !google.accounts.oauth2) {
        throw new Error('La API de Google no se cargó correctamente. Verifique su conexión.');
      }

      const client = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: 'https://www.googleapis.com/auth/drive.file',
        // Cerrar la ventana de Google o bloquearla no invoca el callback: sin esto los botones quedarían bloqueados.
        error_callback: (e: { type?: string }) => {
          console.error('La ventana de autorización de Google se cerró o falló:', e?.type);
          setBackupStatus('error');
          setStatusMessage('No se completó la autorización de Google Drive. Vuelva a intentarlo.');
        },
        callback: async (tokenResponse: any) => {
          if (tokenResponse.error) {
            setBackupStatus('error');
            console.error('Autorización de Google Drive rechazada:', tokenResponse.error);
            setStatusMessage('No se autorizó el acceso a Google Drive. Vuelva a intentarlo; si el error persiste, avise al equipo técnico.');
            return;
          }

          if (tokenResponse.access_token) {
            try {
              setBackupStatus('loading');
              setStatusMessage('Generando volcado XML y comprimiendo a ZIP...');
              
              const xml = await generateDatabaseXml();
              const now = new Date();
              const pad = (n: number) => String(n).padStart(2, '0');
              const formattedDate = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
              const zipFilename = `backup_${formattedDate}.zip`;
              const xmlFilename = `pretso_database_${formattedDate}.xml`;

              const zipBlob = await generateZipBlob(xml, xmlFilename);

              setStatusMessage('Guardando en Google Drive...');
              const fileId = await uploadToGoogleDrive(zipBlob, zipFilename, tokenResponse.access_token);

              setBackupStatus('success');
              setStatusMessage(`¡Copia de seguridad guardada con éxito en Google Drive! (ID de archivo: ${fileId})`);
            } catch (uploadErr: unknown) {
              console.error('No se pudo guardar la copia de seguridad en Google Drive:', codigoError(uploadErr));
              setBackupStatus('error');
              setStatusMessage('No se pudo guardar la copia en Google Drive. Vuelva a intentarlo; si el error persiste, avise al equipo técnico.');
            }
          }
        }
      });

      const hint = auth.currentUser?.email;
      client.requestAccessToken(hint ? { login_hint: hint } : {});

    } catch (err: unknown) {
      console.error('No se pudo iniciar la copia de seguridad:', codigoError(err));
      setBackupStatus('error');
      setStatusMessage('No se pudo iniciar la copia de seguridad. Verifique su conexión y vuelva a intentarlo.');
    }
  };

  const saveClientId = (id: string) => {
    const trimmed = id.trim();
    if (trimmed) localStorage.setItem(GOOGLE_CLIENT_ID_STORAGE_KEY, trimmed);
    else localStorage.removeItem(GOOGLE_CLIENT_ID_STORAGE_KEY);
    setClientId(resolveGoogleClientId(trimmed));
    setConfiguringClientId(false);
  };

  return (
    <div style={{ padding: '2rem', maxWidth: '800px', margin: '0 auto' }}>
      <h1>Administración del sistema</h1>
      
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', marginTop: '2rem' }}>
        <section style={{ background: 'var(--bg-card)', padding: '1.5rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
          <h2>Gestión</h2>
          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginTop: '1rem' }}>
            <Link 
              to="/auditoria" 
              style={{ padding: '0.8rem 1.5rem', background: 'var(--primary-color)', color: 'var(--on-primary)', textDecoration: 'none', borderRadius: '4px', fontWeight: 'bold' }}
            >
              Auditoría (Logs)
            </Link>
            <Link 
              to="/usuarios" 
              style={{ padding: '0.8rem 1.5rem', background: 'var(--primary-color)', color: 'var(--on-primary)', textDecoration: 'none', borderRadius: '4px', fontWeight: 'bold' }}
            >
              Gestión de usuarios
            </Link>
            <Link 
              to="/transacciones" 
              style={{ padding: '0.8rem 1.5rem', background: 'var(--primary-color)', color: 'var(--on-primary)', textDecoration: 'none', borderRadius: '4px', fontWeight: 'bold' }}
            >
              Transacciones
            </Link>
            <Link 
              to="/documentos" 
              style={{ padding: '0.8rem 1.5rem', background: 'var(--primary-color)', color: 'var(--on-primary)', textDecoration: 'none', borderRadius: '4px', fontWeight: 'bold' }}
            >
              Documentos
            </Link>
            <Link 
              to="/revision" 
              style={{ padding: '0.8rem 1.5rem', background: 'var(--primary-color)', color: 'var(--on-primary)', textDecoration: 'none', borderRadius: '4px', fontWeight: 'bold' }}
            >
              Cambios pendientes de publicación
            </Link>
          </div>
        </section>

        <section style={{ background: 'var(--bg-card)', padding: '1.5rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
          <h2>Exportación y respaldos</h2>
          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginTop: '1rem' }}>
            <button 
              onClick={handleDownloadXml}
              style={{ padding: '0.8rem 1.5rem', background: 'var(--accent-color)', color: 'var(--on-accent)', border: 'none', borderRadius: '4px', cursor: backupStatus === 'loading' ? 'not-allowed' : 'pointer', fontWeight: 'bold' }}
              aria-disabled={backupStatus === 'loading' || undefined}
            >
              Descargar base de datos (XML)
            </button>
            <button 
              onClick={handleDownloadXlsx}
              style={{ padding: '0.8rem 1.5rem', background: '#28a745', color: 'var(--on-success)', border: 'none', borderRadius: '4px', cursor: backupStatus === 'loading' ? 'not-allowed' : 'pointer', fontWeight: 'bold' }}
              aria-disabled={backupStatus === 'loading' || undefined}
            >
              Descargar base de datos (XLSX)
            </button>
            <button 
              onClick={handleDownloadDataset}
              style={{ padding: '0.8rem 1.5rem', background: 'var(--accent-color)', color: 'var(--on-accent)', border: 'none', borderRadius: '4px', cursor: backupStatus === 'loading' ? 'not-allowed' : 'pointer', fontWeight: 'bold' }}
              aria-disabled={backupStatus === 'loading' || undefined}
            >
              Descargar dataset (ZIP)
            </button>
            <button 
              onClick={handleGoogleDriveBackup}
              style={{ padding: '0.8rem 1.5rem', background: '#4285F4', color: 'var(--on-accent)', border: 'none', borderRadius: '4px', cursor: backupStatus === 'loading' ? 'not-allowed' : 'pointer', fontWeight: 'bold' }}
              aria-disabled={backupStatus === 'loading' || undefined}
            >
              Copia a Google Drive
            </button>
          </div>

          {/* Contenedores persistentes: un lector de pantalla solo anuncia cambios en regiones ya montadas. */}
          <output style={{ display: 'block' }}>
            {(backupStatus === 'loading' || backupStatus === 'success') && (
              <div style={{ 
                marginTop: '1rem', 
                padding: '1rem', 
                borderRadius: '4px',
                background: backupStatus === 'success' ? 'rgba(76, 175, 80, 0.1)' : 
                            'rgba(52, 152, 219, 0.1)',
                color: backupStatus === 'success' ? '#4caf50' : 
                       'var(--primary-color)',
                fontWeight: 'bold'
              }}>
                {statusMessage}
              </div>
            )}
          </output>
          <div role="alert">
            {backupStatus === 'error' && (
              <div style={{ 
                marginTop: '1rem', 
                padding: '1rem', 
                borderRadius: '4px',
                background: 'rgba(255, 77, 79, 0.1)',
                color: '#ff4d4f',
                fontWeight: 'bold'
              }}>
                {statusMessage}
              </div>
            )}
          </div>

          <div style={{ marginTop: '2rem' }}>
            <button 
              onClick={() => setConfiguringClientId(true)}
              style={{ padding: '0.5rem 1rem', background: 'transparent', border: '1px solid var(--border-color)', color: 'var(--text-primary)', borderRadius: '4px', cursor: 'pointer' }}
            >
              ⚙ Configurar Client ID de Google
            </button>
          </div>
        </section>
      </div>

      {configuringClientId && (
        <Modal
          labelledBy={clientIdTitleId}
          describedBy={clientIdDescId}
          onEscape={() => setConfiguringClientId(false)}
          initialFocus={inputRef}
          overlayStyle={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000
          }}
          panelStyle={{ background: 'var(--bg-card)', padding: '2rem', borderRadius: '8px', maxWidth: '500px', width: '90%' }}
        >
            <h2 id={clientIdTitleId}>Configurar el Client ID de Google</h2>
            <p id={clientIdDescId} style={{ color: 'var(--text-secondary, #aaa)', marginBottom: '1.5rem' }}>
              Para hacer copias en Google Drive, necesita proporcionar un Client ID de Google Cloud Console
              configurado para aplicaciones web con acceso a Google Drive API.
            </p>
            <label htmlFor={clientIdInputId} style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 'bold' }}>Client ID de Google</label>
            <input 
              ref={inputRef}
              id={clientIdInputId}
              type="text" 
              {...TEXTO_CODIGO}
              placeholder="Ingrese su Client ID (ej: 123...apps.googleusercontent.com)"
              defaultValue={clientId}
              style={{ width: '100%', padding: '0.8rem', marginBottom: '1.5rem', background: 'var(--bg-body, #222)', border: '1px solid var(--input-border)', color: 'var(--text-primary)', borderRadius: '4px' }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  // Sin preventDefault, al cerrarse el diálogo el foco vuelve al botón de origen durante este
                  // mismo keydown y el navegador activa ese botón con el Enter, reabriendo el diálogo.
                  e.preventDefault();
                  saveClientId(e.currentTarget.value);
                }
              }}
            />
            <div style={{ display: 'flex', gap: '1rem', justifyContent: 'flex-end' }}>
              <button onClick={() => setConfiguringClientId(false)} style={{ padding: '0.5rem 1rem', background: 'transparent', border: '1px solid var(--border-color)', color: 'var(--text-primary)', borderRadius: '4px', cursor: 'pointer' }}>Cancelar</button>
              <button 
                onClick={() => saveClientId(inputRef.current?.value ?? '')}
                style={{ padding: '0.5rem 1rem', background: 'var(--primary-color)', color: 'var(--on-primary)', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
              >
                Guardar
              </button>
            </div>
        </Modal>
      )}
    </div>
  );
}
