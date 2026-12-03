// Ejecuta el código real del cliente (escritor y propuestas) contra las reglas del emulador:
// confirma que lo que escribe la interfaz con la revisión activa es aceptado.
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { collection, doc, getDoc, getDocs, setDoc, Timestamp, writeBatch, type DocumentReference, type Firestore } from 'firebase/firestore'
import { crearEntorno } from './helpers.ts'

const sesion = vi.hoisted(() => ({ db: undefined as unknown, email: 'admin@example.com' }))

vi.mock('../../src/firebase', () => ({
  get db() {
    return sesion.db
  },
  auth: { currentUser: { get email() { return sesion.email } } },
}))

const entorno = crearEntorno('demo-pruebas-publicacion-cliente', 'firestore.rules')

type Datos = Record<string, unknown>
interface Escritor {
  escribirAlta: (col: string, ref: DocumentReference, datos: Datos, rev: boolean) => Promise<{ modo: string; propuestaId?: string }>
  escribirEdicion: (col: string, id: string, datos: Datos, antes: Datos, rev: boolean) => Promise<{ modo: string; propuestaId?: string }>
  escribirBorrado: (col: string, id: string, antes: Datos, rev: boolean) => Promise<{ modo: string; propuestaId?: string }>
}
interface Propuestas {
  leerRegistrosPendientes: (col: string) => Promise<string[]>
  leerAltasPendientes: (col: string) => Promise<{ registroId: string; datos: Datos }[]>
}

// Rutas en variables: el código de la interfaz se verifica con tsconfig.app, no con el de estas pruebas.
const RUTA_ESCRITOR = '../../src/utils/publicacion/escritor.ts'
const RUTA_PROPUESTAS = '../../src/utils/publicacion/propuestas.ts'
const RUTA_RENOMBRAR = '../../src/utils/renombrarCategoria.ts'
let escritor: Escritor
let propuestas: Propuestas

beforeAll(async () => {
  escritor = (await import(/* @vite-ignore */ RUTA_ESCRITOR)) as Escritor
  propuestas = (await import(/* @vite-ignore */ RUTA_PROPUESTAS)) as Propuestas
})

const COLECCIONES = [
  'companias', 'manejo_de_caja', 'salarios', 'corpus_christi',
  'indicadores', 'transacciones', 'documentos', 'bibliografia',
]

const guardado = { Texto: 'x', Num: 3, Nulo: null, Fecha: Timestamp.fromMillis(0), Lista: [1], Mapa: { a: true } }

async function preparar() {
  await entorno.sembrar(async (db) => {
    await setDoc(doc(db, 'config/publicacion'), { revisionPrevia: true })
    for (const nombre of COLECCIONES) {
      await setDoc(doc(db, `${nombre}/r1`), guardado)
      await setDoc(doc(db, `${nombre}/r2`), guardado)
    }
  })
  sesion.db = entorno.env().authenticatedContext('admin', { admin: true, email: sesion.email }).firestore()
  return sesion.db as Firestore
}

describe('cliente: proponer con la revisión activa', () => {
  for (const nombre of COLECCIONES) {
    it(`alta, edición y borrado en ${nombre} son aceptados y no tocan el corpus`, async () => {
      const db = await preparar()
      const ref = doc(collection(db, nombre))
      const alta = await escritor.escribirAlta(nombre, ref, { Num: 4, Nulo: null }, true)
      // La fila de la interfaz llega con id y con los valores «x» ya limpiados.
      const edicion = await escritor.escribirEdicion(nombre, 'r1', { Texto: 'nuevo' }, { id: 'r1', ...guardado, Texto: '' }, true)
      const borrado = await escritor.escribirBorrado(nombre, 'r2', { id: 'r2', ...guardado }, true)
      for (const r of [alta, edicion, borrado]) expect(r.modo).toBe('propuesto')

      const leer = async (id: string | undefined) => (await getDoc(doc(db, `propuestas/${id}`))).data() as Datos
      const [pAlta, pEdicion, pBorrado] = await Promise.all([alta, edicion, borrado].map((r) => leer(r.propuestaId)))
      expect(pAlta).toMatchObject({ tipo: 'alta', registroId: ref.id, datos: { Num: 4, Nulo: null }, antes: null })
      expect(pEdicion).toMatchObject({ tipo: 'edicion', registroId: 'r1', datos: { Texto: 'nuevo' } })
      expect(pEdicion.antes).toEqual(guardado)
      expect(pBorrado).toMatchObject({ tipo: 'borrado', registroId: 'r2', datos: null })
      expect(pBorrado.antes).toEqual(guardado)

      expect((await getDoc(ref)).exists()).toBe(false)
      expect((await getDoc(doc(db, `${nombre}/r1`))).data()).toEqual(guardado)
      expect((await getDoc(doc(db, `${nombre}/r2`))).exists()).toBe(true)
      expect((await getDocs(collection(db, 'logs'))).size).toBe(0)

      expect((await propuestas.leerRegistrosPendientes(nombre)).sort()).toEqual([ref.id, 'r1', 'r2'].sort())
      expect(await propuestas.leerAltasPendientes(nombre)).toEqual([{ registroId: ref.id, datos: { Num: 4, Nulo: null } }])
      await expect(escritor.escribirBorrado(nombre, 'r1', { id: 'r1' }, true)).rejects.toMatchObject({ code: 'CAMBIO_PENDIENTE' })
    })
  }
})

describe('cliente: renombrado completo de una categoría', () => {
  const TOTAL = 200
  const casos: Array<[string, { revisionPrevia: boolean } | undefined, Datos]> = [
    ['sin documento de configuración, administrador', undefined, { admin: true }],
    ['revisionPrevia false, administrador', { revisionPrevia: false }, { admin: true }],
    ['revisión activa, revisor', { revisionPrevia: true }, { admin: true, reviewer: true }],
  ]
  for (const [nombre, config, claims] of casos) {
    it(`${nombre}: renombra ${TOTAL} indicadores en varios lotes, con su bitácora`, async () => {
      await entorno.sembrar(async (db) => {
        if (config !== undefined) await setDoc(doc(db, 'config/publicacion'), config)
        const lote = writeBatch(db)
        for (let i = 0; i < TOTAL; i++) lote.set(doc(db, `indicadores/i${i}`), { 'Categorías': 'Pan' })
        await lote.commit()
      })
      const db = entorno.env()
        .authenticatedContext('admin', { ...claims, email: sesion.email })
        .firestore() as unknown as Firestore
      sesion.db = db
      const { renombrarCategoria } = (await import(/* @vite-ignore */ RUTA_RENOMBRAR)) as {
        renombrarCategoria: (anterior: string, nuevo: string) => Promise<number>
      }
      expect(await renombrarCategoria('Pan', 'Panes')).toBe(TOTAL)
      const indicadores = await getDocs(collection(db, 'indicadores'))
      expect(indicadores.docs.filter((d) => d.data()['Categorías'] === 'Panes')).toHaveLength(TOTAL)
      expect((await getDocs(collection(db, 'logs'))).size).toBe(TOTAL)
    })
  }
})
