/** Descargas en XML de lo que muestran las pantallas de consulta, con el formato del dataset. Sin Firebase. */
import type { IndiceBusqueda } from '../busquedaGuia/indiceBusqueda';
import { construirEnlaces } from './enlaces';
import { generarCarpetaIndicadores, SECCION_INDICADORES } from './indicadores';
import {
  generarBibliografia,
  generarIndiceCompanias,
  generarListaDocumentos,
  generarListaTransacciones,
  SECCION_DOCUMENTOS,
} from './listas';
import { sanearNombreArchivo } from './nombres';
import { generarCarpetaCompania, generarCarpetaCorpus } from './porUnidad';
import { CARPETAS, type DatosDataset, type Registro } from './tipos';
import { armarZip } from './zip';

export type ColeccionConsulta =
  | 'manejo_de_caja'
  | 'salarios'
  | 'corpus_christi'
  | 'indicadores'
  | 'companias'
  | 'bibliografia'
  | 'transacciones'
  | 'documentos';

export interface DatosConsulta extends DatosDataset {
  indicadores: Registro[];
}

export interface ArchivoConsulta {
  ruta: string;
  contenido: string;
  registros: number;
}

export const CARPETA_CONSULTA: Record<ColeccionConsulta, string> = {
  manejo_de_caja: CARPETAS.caja,
  salarios: CARPETAS.remuneraciones,
  corpus_christi: CARPETAS.corpus,
  indicadores: SECCION_INDICADORES,
  companias: CARPETAS.companias,
  bibliografia: CARPETAS.bibliografia,
  transacciones: CARPETAS.transacciones,
  documentos: SECCION_DOCUMENTOS,
};

export const SLUG_CONSULTA: Record<ColeccionConsulta, string> = {
  manejo_de_caja: 'manejo-de-caja',
  salarios: 'remuneraciones',
  corpus_christi: 'corpus-christi',
  indicadores: 'indicadores',
  companias: 'companias',
  bibliografia: 'bibliografia',
  transacciones: 'transacciones',
  documentos: 'documentos',
};

export function datosVacios(): DatosConsulta {
  return {
    companias: [],
    manejo_de_caja: [],
    salarios: [],
    corpus_christi: [],
    indicadores: [],
    transacciones: [],
    documentos: [],
    bibliografia: [],
  };
}

export function datosDesdeIndice(indice: IndiceBusqueda): DatosConsulta {
  const datos = datosVacios();
  for (const clave of Object.keys(datos) as ColeccionConsulta[]) {
    datos[clave] = (indice.porColeccion.get(clave) ?? []).map((e) => e.registro);
  }
  return datos;
}

export function unidadConsulta(consulta: string | null): string {
  return consulta ? `Resultados de la consulta «${consulta}»` : 'Resultados de la consulta';
}

/** XML de los registros dados; `datos` aporta compañías, transacciones y documentos de apoyo. */
export function archivosDeColeccion(
  coleccion: ColeccionConsulta,
  registros: Registro[],
  datos: DatosConsulta,
  generadoEn: Date,
  unidad: string,
): ArchivoConsulta[] {
  // En la lista de transacciones se enlaza con las filtradas: un «Num» repetido no debe traer otro registro.
  const enlaces = construirEnlaces(coleccion === 'transacciones' ? { ...datos, transacciones: registros } : datos);
  const archivo = (nombre: string, contenido: string, cantidad: number): ArchivoConsulta => ({
    ruta: `${CARPETA_CONSULTA[coleccion]}/${nombre}.xml`,
    contenido,
    registros: cantidad,
  });
  const convertir = (lista: Array<{ nombre: string; contenido: string; registros: number }>) =>
    lista.map((a) => archivo(a.nombre, a.contenido, a.registros));

  switch (coleccion) {
    case 'manejo_de_caja':
      return convertir(generarCarpetaCompania('caja', { ...datos, manejo_de_caja: registros }, enlaces, generadoEn).archivos);
    case 'salarios':
      return convertir(generarCarpetaCompania('remuneraciones', { ...datos, salarios: registros }, enlaces, generadoEn).archivos);
    case 'corpus_christi':
      return convertir(generarCarpetaCorpus({ ...datos, corpus_christi: registros }, enlaces, generadoEn).archivos);
    case 'indicadores':
      return convertir(generarCarpetaIndicadores(registros, datos.companias, enlaces, generadoEn));
    case 'companias':
      return convertir(generarIndiceCompanias({ ...datos, companias: registros }, generadoEn, unidad).archivos);
    case 'bibliografia':
      return convertir(generarBibliografia({ ...datos, bibliografia: registros }, generadoEn, unidad).archivos);
    case 'transacciones':
      return convertir(generarListaTransacciones({ ...datos, transacciones: registros }, enlaces, generadoEn, unidad).archivos);
    case 'documentos': {
      const lista = generarListaDocumentos(registros, generadoEn, unidad);
      return [archivo(CARPETA_CONSULTA.documentos, lista.contenido, lista.registros)];
    }
  }
}

export function nombreDescarga(partes: string[], generadoEn: Date, extension: 'xml' | 'zip'): string {
  return `PRETSO_${partes.map(sanearNombreArchivo).join('_')}_${generadoEn.toISOString().slice(0, 10)}.${extension}`;
}

export async function blobConsulta(archivos: ArchivoConsulta[], formato: 'xml' | 'zip', generadoEn: Date): Promise<Blob> {
  if (formato === 'xml') {
    if (archivos.length !== 1) throw new Error('La descarga XML esperaba un solo archivo');
    return new Blob([archivos[0].contenido], { type: 'application/xml;charset=utf-8' });
  }
  return armarZip(archivos.map((a) => ({ ruta: a.ruta, contenido: a.contenido })), generadoEn);
}
