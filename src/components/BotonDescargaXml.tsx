import { useEffect, useRef, useState } from 'react';
import { codigoError } from '../utils/codigoError';
import { descargarBlob } from '../utils/dataset/descarga';

interface Props {
  texto: string;
  generar: () => Promise<{ nombre: string; blob: Blob }>;
}

type Estado = 'reposo' | 'preparando' | 'listo' | 'error';

const DURACION_LISTO_MS = 5000;

export default function BotonDescargaXml({ texto, generar }: Props) {
  const [estado, setEstado] = useState<Estado>('reposo');
  const [nombreListo, setNombreListo] = useState('');
  const enCurso = useRef(false);

  useEffect(() => {
    if (estado !== 'listo') return;
    const temporizador = setTimeout(() => setEstado('reposo'), DURACION_LISTO_MS);
    return () => clearTimeout(temporizador);
  }, [estado]);

  const descargar = async () => {
    if (enCurso.current) return;
    enCurso.current = true;
    setEstado('preparando');
    try {
      const { nombre, blob } = await generar();
      descargarBlob(blob, nombre);
      setNombreListo(nombre);
      setEstado('listo');
    } catch (err) {
      console.error('No se pudo preparar la descarga XML:', codigoError(err));
      setEstado('error');
    } finally {
      enCurso.current = false;
    }
  };

  const mensaje = estado === 'preparando'
    ? 'Preparando la descarga…'
    : estado === 'listo'
      ? `Descarga lista: ${nombreListo}.`
      : estado === 'error'
        ? 'No se pudo preparar la descarga. Vuelva a intentarlo; si el error persiste, avise al equipo técnico.'
        : '';

  return (
    <div className="descarga-xml">
      <button type="button" className="boton" aria-disabled={estado === 'preparando' || undefined} onClick={descargar}>{texto}</button>
      {/* No es un <output>: los modales exigen un único elemento con rol «status». */}
      <p aria-live="polite" className="estado-descarga">{mensaje}</p>
    </div>
  );
}
