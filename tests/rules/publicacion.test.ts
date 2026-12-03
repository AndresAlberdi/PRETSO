import { describe, expect, it } from 'vitest'
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing'
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore'
import { crearEntorno } from './helpers.ts'

const entorno = crearEntorno('demo-pruebas-publicacion', 'firestore.rules')

const COLECCIONES_CORPUS = [
  'companias',
  'manejo_de_caja',
  'salarios',
  'corpus_christi',
  'indicadores',
  'transacciones',
  'documentos',
  'bibliografia',
]

const ADMIN = { admin: true, email: 'admin@example.com' }
const OTRO_ADMIN = { admin: true, email: 'otro@example.com' }
const REVISOR = { admin: true, reviewer: true, email: 'revisor@example.com' }
const LECTOR = { reader: true, email: 'lector@example.com' }
const SOLO_REVISOR = { reviewer: true, email: 'revisor@example.com' }
const LECTOR_REVISOR = { reader: true, reviewer: true, email: 'revisor@example.com' }

type Claims = Record<string, unknown>

const contexto = (claims?: Claims): Firestore =>
  (claims === undefined
    ? entorno.env().unauthenticatedContext().firestore()
    : entorno
        .env()
        .authenticatedContext(String(claims.email ?? 'usuario'), claims)
        .firestore()) as unknown as Firestore

/** Estado de config/publicacion; `undefined` significa que el documento no existe. */
type Configuracion = Record<string, unknown> | undefined

const ACTIVA: Configuracion = { revisionPrevia: true }

const APAGADAS: Array<[string, Configuracion]> = [
  ['sin documento de configuración', undefined],
  ['con revisionPrevia false', { revisionPrevia: false }],
  ["con revisionPrevia 'true' como texto", { revisionPrevia: 'true' }],
  ['con revisionPrevia 1', { revisionPrevia: 1 }],
  ['con un documento sin el campo', { otro: true }],
]

const propuestaSembrada = (extra: Claims = {}) => ({
  tipo: 'edicion',
  coleccion: 'companias',
  registroId: 'r1',
  datos: { valor: 2 },
  antes: { valor: 1 },
  estado: 'pendiente',
  autor: ADMIN.email,
  creadaEn: Timestamp.now(),
  ...extra,
})

const sembrar = (config: Configuracion, extra: Claims = {}) =>
  entorno.sembrar(async (db) => {
    if (config !== undefined) await setDoc(doc(db, 'config/publicacion'), config)
    for (const nombre of COLECCIONES_CORPUS) await setDoc(doc(db, `${nombre}/r1`), { valor: 1 })
    await setDoc(doc(db, 'propuestas/p1'), propuestaSembrada(extra))
  })

async function escribeEnCorpus(db: Firestore, nombre: string) {
  await assertSucceeds(setDoc(doc(db, `${nombre}/nuevo`), { valor: 2 }))
  await assertSucceeds(updateDoc(doc(db, `${nombre}/r1`), { valor: 3 }))
  await assertSucceeds(deleteDoc(doc(db, `${nombre}/r1`)))
}

async function noEscribeEnCorpus(db: Firestore, nombre: string) {
  await assertFails(setDoc(doc(db, `${nombre}/nuevo`), { valor: 2 }))
  await assertFails(updateDoc(doc(db, `${nombre}/r1`), { valor: 3 }))
  await assertFails(deleteDoc(doc(db, `${nombre}/r1`)))
}

describe('publicación: revisión apagada (sin regresión)', () => {
  for (const [nombreConfig, config] of APAGADAS) {
    for (const nombre of COLECCIONES_CORPUS) {
      it(`${nombreConfig}, el administrador crea, actualiza y borra en ${nombre}`, async () => {
        await sembrar(config)
        await escribeEnCorpus(contexto(ADMIN), nombre)
      })
    }
    it(`${nombreConfig}, el lector no escribe en el corpus`, async () => {
      await sembrar(config)
      await noEscribeEnCorpus(contexto(LECTOR), 'companias')
    })
  }
})

describe('publicación: revisión activa', () => {
  for (const nombre of COLECCIONES_CORPUS) {
    it(`el administrador sin reviewer no escribe en ${nombre}`, async () => {
      await sembrar(ACTIVA)
      await noEscribeEnCorpus(contexto(ADMIN), nombre)
    })
    it(`el revisor administrador crea, actualiza y borra en ${nombre}`, async () => {
      await sembrar(ACTIVA)
      await escribeEnCorpus(contexto(REVISOR), nombre)
    })
  }

  it('el administrador sin reviewer no escribe en subcolecciones ni en colecciones fuera de la lista', async () => {
    await sembrar(ACTIVA)
    const db = contexto(ADMIN)
    await assertFails(setDoc(doc(db, 'companias/r1/sub/s1'), { valor: 1 }))
    await assertFails(setDoc(doc(db, 'otra_coleccion/x1'), { valor: 1 }))
  })

  const reviewerNoBooleano: Array<[string, unknown]> = [
    ["'true'", 'true'],
    ['1', 1],
    ['false', false],
  ]
  for (const [etiqueta, valor] of reviewerNoBooleano) {
    it(`el administrador con reviewer ${etiqueta} no escribe en el corpus`, async () => {
      await sembrar(ACTIVA)
      await noEscribeEnCorpus(contexto({ ...ADMIN, reviewer: valor }), 'companias')
    })
  }

  it('el administrador sin reviewer conserva la lectura del corpus, la bitácora y users', async () => {
    await sembrar(ACTIVA)
    const db = contexto(ADMIN)
    await assertSucceeds(getDocs(collection(db, 'companias')))
    await assertSucceeds(
      setDoc(doc(db, 'logs/l1'), {
        action: 'CREATE',
        collection: 'companias',
        recordId: 'r1',
        user: ADMIN.email,
        timestamp: serverTimestamp(),
        details: null,
      }),
    )
    await assertSucceeds(setDoc(doc(db, 'users/u1'), { valor: 1 }))
  })

  it('el lector sigue leyendo el corpus', async () => {
    await sembrar(ACTIVA)
    await assertSucceeds(getDocs(collection(contexto(LECTOR), 'companias')))
  })
})

describe('publicación: reviewer sin admin no concede nada', () => {
  const casos: Array<[string, Claims]> = [
    ['solo reviewer', SOLO_REVISOR],
    ['reader y reviewer', LECTOR_REVISOR],
  ]
  for (const [nombre, claims] of casos) {
    for (const [nombreConfig, config] of [['activa', ACTIVA], ['apagada', undefined]] as const) {
      it(`${nombre}, revisión ${nombreConfig}: no escribe ni accede a propuestas o config`, async () => {
        await sembrar(config)
        const db = contexto(claims)
        await noEscribeEnCorpus(db, 'companias')
        await assertFails(getDoc(doc(db, 'config/publicacion')))
        await assertFails(getDoc(doc(db, 'propuestas/p1')))
        await assertFails(setDoc(doc(db, 'propuestas/p2'), alta(String(claims.email))))
        await assertFails(updateDoc(doc(db, 'propuestas/p1'), revision('publicada', String(claims.email))))
        await assertFails(updateDoc(doc(db, 'propuestas/p1'), revision('descartada', String(claims.email))))
      })
    }
  }
})

describe('publicación: config y propuestas reservadas', () => {
  const escritores: Array<[string, Claims | undefined]> = [
    ['el lector', LECTOR],
    ['el anónimo', undefined],
    ['el administrador', ADMIN],
    ['el revisor', REVISOR],
  ]
  for (const [nombre, claims] of escritores) {
    for (const [nombreConfig, config] of [['activa', ACTIVA], ['inexistente', undefined]] as const) {
      it(`${nombre} no escribe config (configuración ${nombreConfig})`, async () => {
        await sembrar(config)
        const db = contexto(claims)
        await assertFails(setDoc(doc(db, 'config/publicacion'), { revisionPrevia: false }))
        await assertFails(setDoc(doc(db, 'config/otro'), { valor: 1 }))
        await assertFails(setDoc(doc(db, 'config/publicacion/sub/s1'), { valor: 1 }))
        await assertFails(deleteDoc(doc(db, 'config/publicacion')))
      })
    }
    it(`${nombre} no escribe en subcolecciones de propuestas`, async () => {
      await sembrar(undefined)
      await assertFails(setDoc(doc(contexto(claims), 'propuestas/p1/sub/s1'), { valor: 1 }))
    })
  }

  const sinLectura: Array<[string, Claims | undefined]> = [
    ['el lector', LECTOR],
    ['el anónimo', undefined],
  ]
  for (const [nombre, claims] of sinLectura) {
    it(`${nombre} no lee config ni propuestas`, async () => {
      await sembrar(ACTIVA)
      const db = contexto(claims)
      await assertFails(getDoc(doc(db, 'config/publicacion')))
      await assertFails(getDocs(collection(db, 'config')))
      await assertFails(getDoc(doc(db, 'propuestas/p1')))
      await assertFails(getDocs(collection(db, 'propuestas')))
      await assertFails(getDocs(query(collection(db, 'propuestas'), where('estado', '==', 'pendiente'))))
    })
  }

  for (const [nombre, claims] of [['el administrador', ADMIN], ['el revisor', REVISOR]] as const) {
    it(`${nombre} lee config y propuestas`, async () => {
      await sembrar(ACTIVA)
      const db = contexto(claims)
      await assertSucceeds(getDoc(doc(db, 'config/publicacion')))
      await assertSucceeds(getDoc(doc(db, 'propuestas/p1')))
      await assertSucceeds(
        getDocs(
          query(
            collection(db, 'propuestas'),
            where('registroId', '==', 'r1'),
            where('estado', '==', 'pendiente'),
          ),
        ),
      )
    })
  }
})

function alta(autor: string, extra: Claims = {}) {
  return {
    tipo: 'alta',
    coleccion: 'companias',
    registroId: 'nuevo',
    datos: { valor: 1 },
    antes: null,
    estado: 'pendiente',
    autor,
    creadaEn: serverTimestamp(),
    ...extra,
  }
}

function revision(estado: string, revisadaPor: string, extra: Claims = {}) {
  return { estado, revisadaPor, revisadaEn: serverTimestamp(), ...extra }
}

describe('publicación: alta de propuestas', () => {
  const crear = (datos: Claims, claims: Claims | undefined = ADMIN) =>
    setDoc(doc(contexto(claims), 'propuestas/nueva'), datos)

  for (const [nombreConfig, config] of [['activa', ACTIVA], ['apagada', undefined]] as const) {
    it(`el administrador propone un alta, una edición y un borrado (revisión ${nombreConfig})`, async () => {
      await sembrar(config)
      const db = contexto(ADMIN)
      await assertSucceeds(setDoc(doc(db, 'propuestas/a'), alta(ADMIN.email)))
      await assertSucceeds(
        setDoc(doc(db, 'propuestas/e'), alta(ADMIN.email, { tipo: 'edicion', antes: { valor: 0 } })),
      )
      await assertSucceeds(
        setDoc(
          doc(db, 'propuestas/b'),
          alta(ADMIN.email, { tipo: 'borrado', datos: null, antes: { valor: 0 } }),
        ),
      )
    })
  }

  for (const coleccion of COLECCIONES_CORPUS) {
    it(`admite la colección ${coleccion}`, async () => {
      await assertSucceeds(crear(alta(ADMIN.email, { coleccion })))
    })
  }

  it('admite un registroId de 1500 caracteres', async () => {
    await assertSucceeds(crear(alta(ADMIN.email, { registroId: 'a'.repeat(1500) })))
  })

  const invalidas: Array<[string, Claims]> = [
    ['autor ajeno', { autor: OTRO_ADMIN.email }],
    ['hora del cliente', { creadaEn: Timestamp.fromMillis(0) }],
    ['estado publicada', { estado: 'publicada' }],
    ['estado descartada', { estado: 'descartada' }],
    ['tipo desconocido', { tipo: 'purga' }],
    ['colección logs', { coleccion: 'logs' }],
    ['colección users', { coleccion: 'users' }],
    ['colección config', { coleccion: 'config' }],
    ['colección propuestas', { coleccion: 'propuestas' }],
    ['colección fuera de la lista', { coleccion: 'otra' }],
    ['clave extra', { extra: 1 }],
    ['campos de revisión en el alta', { revisadaPor: ADMIN.email }],
    ['registroId vacío', { registroId: '' }],
    ['registroId que no es cadena', { registroId: 5 }],
    ['registroId de 1501 caracteres', { registroId: 'a'.repeat(1501) }],
    ['registroId con «/»', { registroId: 'a/b' }],
    ['registroId «.»', { registroId: '.' }],
    ['registroId «..»', { registroId: '..' }],
    ['registroId reservado __.*__', { registroId: '__reservado__' }],
    ['alta sin datos', { datos: null }],
    ['alta con antes', { antes: { valor: 0 } }],
    ['edición sin datos', { tipo: 'edicion', datos: null, antes: { valor: 0 } }],
    ['edición sin antes', { tipo: 'edicion' }],
    ['borrado con datos', { tipo: 'borrado', antes: { valor: 0 } }],
    ['borrado sin antes', { tipo: 'borrado', datos: null }],
    ['datos que no es un mapa', { datos: 'x' }],
    ['antes que no es un mapa', { tipo: 'edicion', antes: 'x' }],
  ]
  for (const [nombre, extra] of invalidas) {
    it(`rechaza: ${nombre}`, async () => {
      await assertFails(crear(alta(ADMIN.email, extra)))
    })
  }

  for (const campo of Object.keys(alta(ADMIN.email))) {
    it(`rechaza una propuesta sin el campo ${campo}`, async () => {
      const incompleta: Claims = alta(ADMIN.email)
      delete incompleta[campo]
      await assertFails(crear(incompleta))
    })
  }

  it('rechaza al administrador sin correo en el token', async () => {
    await assertFails(crear(alta('desconocido'), { admin: true }))
  })

  for (const [nombre, claims] of [['el lector', LECTOR], ['el anónimo', null]] as const) {
    it(`${nombre} no propone`, async () => {
      const db = contexto(claims ?? undefined)
      await assertFails(setDoc(doc(db, 'propuestas/nueva'), alta(LECTOR.email)))
    })
  }
})

describe('publicación: cambio de estado de propuestas', () => {
  const actualizar = (claims: Claims | undefined, cambios: Claims) =>
    updateDoc(doc(contexto(claims), 'propuestas/p1'), cambios)

  it('revisión activa: el revisor publica', async () => {
    await sembrar(ACTIVA)
    await assertSucceeds(actualizar(REVISOR, revision('publicada', REVISOR.email)))
  })

  it('revisión activa: el revisor publica su propia propuesta', async () => {
    await sembrar(ACTIVA, { autor: REVISOR.email })
    await assertSucceeds(actualizar(REVISOR, revision('publicada', REVISOR.email)))
  })

  it('revisión activa: el revisor descarta con motivo de 500 caracteres', async () => {
    await sembrar(ACTIVA)
    await assertSucceeds(
      actualizar(REVISOR, revision('descartada', REVISOR.email, { motivo: 'a'.repeat(500) })),
    )
  })

  it('revisión activa: el autor no publica la suya, pero sí la descarta', async () => {
    await sembrar(ACTIVA)
    await assertFails(actualizar(ADMIN, revision('publicada', ADMIN.email)))
    await assertSucceeds(actualizar(ADMIN, revision('descartada', ADMIN.email)))
  })

  it('revisión activa: otro administrador no publica ni descarta una ajena', async () => {
    await sembrar(ACTIVA)
    await assertFails(actualizar(OTRO_ADMIN, revision('publicada', OTRO_ADMIN.email)))
    await assertFails(actualizar(OTRO_ADMIN, revision('descartada', OTRO_ADMIN.email)))
  })

  for (const [nombreConfig, config] of [
    ['inexistente', undefined],
    ['false', { revisionPrevia: false }],
  ] as const) {
    for (const estado of ['publicada', 'descartada']) {
      it(`configuración ${nombreConfig}: cualquier administrador marca como ${estado} una pendiente ajena`, async () => {
        await sembrar(config)
        await assertSucceeds(actualizar(OTRO_ADMIN, revision(estado, OTRO_ADMIN.email)))
      })
    }
  }

  it('revisión activa: sin correo en el token no se cambia el estado', async () => {
    await sembrar(ACTIVA)
    const sinCorreo = { admin: true, reviewer: true }
    await assertFails(actualizar(sinCorreo, revision('publicada', 'desconocido')))
    await assertFails(actualizar(sinCorreo, revision('descartada', 'desconocido')))
  })

  it('el lector que figura como autor no descarta', async () => {
    await sembrar(ACTIVA, { autor: LECTOR.email })
    await assertFails(actualizar(LECTOR, revision('descartada', LECTOR.email)))
  })

  it('el anónimo no cambia el estado', async () => {
    await sembrar(undefined)
    await assertFails(actualizar(undefined, revision('descartada', ADMIN.email)))
  })

  const invalidas: Array<[string, Claims]> = [
    ['cambiar datos', revision('publicada', REVISOR.email, { datos: { valor: 9 } })],
    ['cambiar antes', revision('publicada', REVISOR.email, { antes: { valor: 9 } })],
    ['cambiar autor', revision('publicada', REVISOR.email, { autor: REVISOR.email })],
    ['cambiar registroId', revision('publicada', REVISOR.email, { registroId: 'r2' })],
    ['clave extra', revision('publicada', REVISOR.email, { extra: 1 })],
    ['solo cambiar datos', { datos: { valor: 9 } }],
    ['borrar datos con deleteField', revision('publicada', REVISOR.email, { datos: deleteField() })],
    ['revisadaPor ajeno', revision('publicada', ADMIN.email)],
    ['hora del cliente', { estado: 'publicada', revisadaPor: REVISOR.email, revisadaEn: Timestamp.fromMillis(0) }],
    ['sin revisadaPor', { estado: 'publicada', revisadaEn: serverTimestamp() }],
    ['sin revisadaEn', { estado: 'publicada', revisadaPor: REVISOR.email }],
    ['seguir pendiente', revision('pendiente', REVISOR.email)],
    ['estado desconocido', revision('aprobada', REVISOR.email)],
    ['motivo de 501 caracteres', revision('descartada', REVISOR.email, { motivo: 'a'.repeat(501) })],
    ['motivo que no es cadena', revision('descartada', REVISOR.email, { motivo: 5 })],
  ]
  for (const [nombre, cambios] of invalidas) {
    it(`rechaza: ${nombre}`, async () => {
      await sembrar(ACTIVA)
      await assertFails(actualizar(REVISOR, cambios))
    })
  }

  for (const estado of ['publicada', 'descartada']) {
    for (const [nombreConfig, config] of [['activa', ACTIVA], ['apagada', undefined]] as const) {
      it(`una propuesta ${estado} no vuelve a pendiente ni cambia de estado (revisión ${nombreConfig})`, async () => {
        await sembrar(config, { estado })
        for (const destino of ['pendiente', 'publicada', 'descartada']) {
          await assertFails(actualizar(REVISOR, revision(destino, REVISOR.email)))
        }
      })
    }
  }

  for (const [nombre, claims] of [['el administrador', ADMIN], ['el revisor', REVISOR]] as const) {
    it(`${nombre} no borra una propuesta`, async () => {
      await sembrar(ACTIVA)
      await assertFails(deleteDoc(doc(contexto(claims), 'propuestas/p1')))
      await sembrar(undefined)
      await assertFails(deleteDoc(doc(contexto(claims), 'propuestas/p1')))
    })
  }
})

// Mismo lote que escribe renombrarCategoria: TAMANO_LOTE (9) indicadores más 9 entradas de bitácora.
describe('publicación: lote de 9 indicadores', () => {
  const TOTAL = 9
  const sembrarLote = (config: Configuracion) =>
    entorno.sembrar(async (db) => {
      if (config !== undefined) await setDoc(doc(db, 'config/publicacion'), config)
      const lote = writeBatch(db)
      for (let i = 0; i < TOTAL; i++) lote.set(doc(db, `indicadores/i${i}`), { 'Categorías': 'Pan' })
      await lote.commit()
    })

  const renombrar = (claims: Claims & { email: string }) => {
    const db = contexto(claims)
    const lote = writeBatch(db)
    for (let i = 0; i < TOTAL; i++) {
      lote.update(doc(db, 'indicadores', `i${i}`), { 'Categorías': 'Panes' })
      lote.set(doc(collection(db, 'logs')), {
        action: 'EDIT',
        collection: 'indicadores',
        recordId: `i${i}`,
        user: claims.email,
        timestamp: serverTimestamp(),
        details: { 'Categorías': 'Panes', categoriaAnterior: 'Pan' },
      })
    }
    return lote.commit()
  }

  const casos: Array<[string, Configuracion, Claims & { email: string }]> = [
    ['revisión activa, revisor', ACTIVA, REVISOR],
    ['sin documento de configuración, administrador', undefined, ADMIN],
    ['revisionPrevia false, administrador', { revisionPrevia: false }, ADMIN],
  ]
  for (const [nombre, config, claims] of casos) {
    it(`${nombre}: confirma el lote`, async () => {
      await sembrarLote(config)
      await assertSucceeds(renombrar(claims))
    })
  }

  it('revisión activa, administrador sin reviewer: rechaza el lote', async () => {
    await sembrarLote(ACTIVA)
    await assertFails(renombrar(ADMIN))
  })
})

describe('publicación: lote de entradas de bitácora', () => {
  const casos: Array<[string, Configuracion, Claims & { email: string }]> = [
    ['sin documento de configuración, administrador', undefined, ADMIN],
    ['revisionPrevia false, administrador', { revisionPrevia: false }, ADMIN],
    ['revisión activa, revisor', ACTIVA, REVISOR],
  ]
  for (const [nombre, config, claims] of casos) {
    for (const total of [21, 200]) {
      it(`${nombre}: confirma ${total} altas en logs`, async () => {
        await sembrar(config)
        const db = contexto(claims)
        const lote = writeBatch(db)
        for (let i = 0; i < total; i++) {
          lote.set(doc(collection(db, 'logs')), {
            action: 'EDIT',
            collection: 'indicadores',
            recordId: `i${i}`,
            user: claims.email,
            timestamp: serverTimestamp(),
            details: null,
          })
        }
        await assertSucceeds(lote.commit())
      })
    }
  }
})

describe('publicación: transacción de publicación', () => {
  const publicar = (claims: Claims & { email: string }, tipo: 'alta' | 'edicion' | 'borrado') => {
    const db = contexto(claims)
    return runTransaction(db, async (tx) => {
      const refPropuesta = doc(db, 'propuestas/p1')
      const propuesta = (await tx.get(refPropuesta)).data()!
      const destino = doc(db, String(propuesta.coleccion), String(propuesta.registroId))
      await tx.get(destino)
      if (tipo === 'borrado') tx.delete(destino)
      else if (tipo === 'alta') tx.set(destino, propuesta.datos)
      else tx.update(destino, propuesta.datos)
      tx.update(refPropuesta, revision('publicada', claims.email))
      tx.set(doc(collection(db, 'logs')), {
        action: { alta: 'CREATE', edicion: 'EDIT', borrado: 'DELETE' }[tipo],
        collection: propuesta.coleccion,
        recordId: propuesta.registroId,
        user: claims.email,
        timestamp: serverTimestamp(),
        details: { propuestaId: 'p1', propuestoPor: propuesta.autor, registro: propuesta.datos },
      })
    })
  }

  const variantes = {
    alta: { tipo: 'alta', registroId: 'nuevo', antes: null },
    edicion: {},
    borrado: { tipo: 'borrado', datos: null },
  } as const

  const permitidos: Array<[string, Configuracion, Claims & { email: string }]> = [
    ['revisión activa, revisor', ACTIVA, REVISOR],
    ['revisión apagada, administrador', undefined, OTRO_ADMIN],
  ]
  for (const [nombre, config, claims] of permitidos) {
    for (const tipo of ['alta', 'edicion', 'borrado'] as const) {
      it(`${nombre}: publica una propuesta de ${tipo}`, async () => {
        await sembrar(config, variantes[tipo])
        await assertSucceeds(publicar(claims, tipo))
        const db = contexto(claims)
        expect((await getDoc(doc(db, 'propuestas/p1'))).data()?.estado).toBe('publicada')
        const registro = await getDoc(doc(db, 'companias', tipo === 'alta' ? 'nuevo' : 'r1'))
        expect(registro.exists()).toBe(tipo !== 'borrado')
        expect((await getDocs(collection(db, 'logs'))).size).toBe(1)
      })
    }
  }

  it('revisión activa, administrador sin reviewer: rechaza la transacción completa', async () => {
    await sembrar(ACTIVA)
    await assertFails(publicar(ADMIN, 'edicion'))
    const db = contexto(ADMIN)
    expect((await getDoc(doc(db, 'propuestas/p1'))).data()?.estado).toBe('pendiente')
    expect((await getDoc(doc(db, 'companias/r1'))).data()).toEqual({ valor: 1 })
    expect((await getDocs(collection(db, 'logs'))).size).toBe(0)
  })
})
