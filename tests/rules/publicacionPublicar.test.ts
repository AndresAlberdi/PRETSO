// Ejecuta el publicador real del cliente contra las reglas del emulador.
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, Timestamp, updateDoc, type Firestore } from 'firebase/firestore'
import { crearEntorno } from './helpers.ts'

const sesion = vi.hoisted(() => ({ db: undefined as unknown, email: '' }))

vi.mock('../../src/firebase', () => ({
  get db() {
    return sesion.db
  },
  auth: { currentUser: { get email() { return sesion.email } } },
}))

const entorno = crearEntorno('demo-pruebas-publicacion-publicar', 'firestore.rules')

type Datos = Record<string, unknown>
interface Publicador {
  publicarPropuesta: (id: string) => Promise<void>
  descartarPropuesta: (id: string, motivo?: string) => Promise<void>
}

// Ruta en variable: el código de la interfaz se verifica con tsconfig.app, no con el de estas pruebas.
const RUTA_PUBLICAR = '../../src/utils/publicacion/publicar.ts'
let publicador: Publicador

beforeAll(async () => {
  publicador = (await import(/* @vite-ignore */ RUTA_PUBLICAR)) as Publicador
})

const guardado = { Autores: 'Ana', Nulo: null, Fecha: Timestamp.fromMillis(0), Lista: [1], Mapa: { a: true } }

const propuesta = (extra: Datos) => ({
  tipo: 'edicion', coleccion: 'bibliografia', registroId: 'r1', datos: { Autores: 'Eva' }, antes: guardado,
  estado: 'pendiente', autor: 'autor@example.com', creadaEn: Timestamp.now(), ...extra,
})

async function preparar(activa: boolean, claims: Datos, extra: Datos = {}) {
  await entorno.sembrar(async (db) => {
    await setDoc(doc(db, 'config/publicacion'), { revisionPrevia: activa })
    await setDoc(doc(db, 'bibliografia/r1'), guardado)
    await setDoc(doc(db, 'propuestas/p1'), propuesta(extra))
  })
  sesion.email = String(claims.email)
  sesion.db = entorno.env().authenticatedContext(sesion.email, claims).firestore()
  return sesion.db as Firestore
}

const REVISOR = { admin: true, reviewer: true, email: 'revisor@example.com' }
const ADMIN = { admin: true, email: 'admin@example.com' }

const leer = async (db: Firestore, ruta: string) => (await getDoc(doc(db, ruta))).data()
const bitacora = async (db: Firestore) => (await getDocs(collection(db, 'logs'))).docs.map((d) => d.data())

const CASOS = [
  { nombre: 'alta', accion: 'CREATE', extra: { tipo: 'alta', registroId: 'r2', datos: { Autores: 'Eva', Nulo: null }, antes: null }, ruta: 'bibliografia/r2', final: { Autores: 'Eva', Nulo: null } },
  { nombre: 'edición', accion: 'EDIT', extra: {}, ruta: 'bibliografia/r1', final: { ...guardado, Autores: 'Eva' } },
  { nombre: 'borrado', accion: 'DELETE', extra: { tipo: 'borrado', datos: null }, ruta: 'bibliografia/r1', final: undefined },
]

describe('publicador real contra las reglas', () => {
  for (const [modo, activa, claims] of [['revisor con la revisión activa', true, REVISOR], ['administrador con la revisión apagada', false, ADMIN]] as const) {
    for (const caso of CASOS) {
      it(`${modo} publica: ${caso.nombre}`, async () => {
        const db = await preparar(activa, claims, caso.extra)
        await publicador.publicarPropuesta('p1')
        expect(await leer(db, caso.ruta)).toEqual(caso.final)
        expect(await leer(db, 'propuestas/p1')).toMatchObject({ estado: 'publicada', revisadaPor: claims.email })
        const logs = await bitacora(db)
        expect(logs).toHaveLength(1)
        expect(logs[0]).toMatchObject({ action: caso.accion, user: claims.email, details: { propuestaId: 'p1', propuestoPor: 'autor@example.com' } })
        await expect(publicador.publicarPropuesta('p1')).rejects.toThrow('ya no está pendiente')
      })
    }
  }

  it('con conflicto no escribe nada', async () => {
    const db = await preparar(true, REVISOR)
    await updateDoc(doc(db, 'bibliografia/r1'), { Autores: 'Cambiada' })
    await expect(publicador.publicarPropuesta('p1')).rejects.toThrow('El registro cambió')
    expect(await leer(db, 'propuestas/p1')).toMatchObject({ estado: 'pendiente' })
    expect(await bitacora(db)).toHaveLength(0)
    await deleteDoc(doc(db, 'bibliografia/r1'))
    await expect(publicador.publicarPropuesta('p1')).rejects.toThrow('El registro cambió')
  })

  it('un administrador sin revisor no publica con la revisión activa: las reglas lo impiden', async () => {
    const db = await preparar(true, ADMIN)
    await expect(publicador.publicarPropuesta('p1')).rejects.toMatchObject({ code: 'permission-denied' })
    expect(await leer(db, 'bibliografia/r1')).toEqual(guardado)
    expect(await leer(db, 'propuestas/p1')).toMatchObject({ estado: 'pendiente' })
    expect(await bitacora(db)).toHaveLength(0)
  })

  for (const motivo of ['', '   ', 'Repetida', 'ñ'.repeat(500)]) {
    it(`descarta con motivo de ${motivo.length} caracteres`, async () => {
      const db = await preparar(true, REVISOR)
      await publicador.descartarPropuesta('p1', motivo)
      const p = (await leer(db, 'propuestas/p1')) as Datos
      expect(p.estado).toBe('descartada')
      expect(p.motivo).toBe(motivo.trim() || undefined)
      expect(await leer(db, 'bibliografia/r1')).toEqual(guardado)
    })
  }

  it('el autor descarta la suya; otro administrador no, salvo con la revisión apagada', async () => {
    await preparar(true, ADMIN, { autor: ADMIN.email })
    await publicador.descartarPropuesta('p1')
    await preparar(true, ADMIN)
    await expect(publicador.descartarPropuesta('p1')).rejects.toMatchObject({ code: 'permission-denied' })
    const db = await preparar(false, ADMIN)
    await publicador.descartarPropuesta('p1')
    expect(await leer(db, 'propuestas/p1')).toMatchObject({ estado: 'descartada' })
  })
})
