# Runbook: activación y desactivación de la revisión previa — PRETSO

Con la revisión previa activada, un administrador propone altas, ediciones y borrados, y quien revisa los publica. El interruptor es el documento `config/publicacion {revisionPrevia: bool}`, uno por proyecto. Si no existe o no es el booleano `true`, la revisión está apagada, que es el estado por defecto. Las reglas de Firestore lo hacen cumplir; ningún cliente puede escribirlo.

**Quién ejecuta:** Claude, con el «sí» de Andres en el chat antes de cada escritura (claim o interruptor), primero en `pretso-database` (staging). En `pretso-prod` no se hace nada antes de que el pase a producción esté cumplido y sin una autorización propia.

## 1. Decisiones vigentes (Andres, 2026-12-03)

- **D1.** El rol «revisor» es nuevo y no se asigna hasta que la Dra. Paz Rescala indique la cuenta. Sin esa cuenta, la revisión no se activa.
- **D2.** Quien revisa publica directo.
- **D3.** Las referencias solo apuntan a lo publicado; lo nuevo se publica en orden.
- **D4.** Al apagar la revisión, lo pendiente queda pendiente: nada se publica ni se descarta solo.

| Cuenta | Revisión apagada | Revisión activada |
|---|---|---|
| Administrador (`admin`) | Publica directo | Solo propone; puede descartar sus propuestas |
| Administrador y revisor (`admin` + `reviewer`) | Publica directo | Publica directo, publica y descarta propuestas, y es quien puede renombrar categorías |
| Lector (`reader`) | Solo lee lo publicado | Solo lee lo publicado |

El claim `reviewer` sin `admin` no concede nada.

## 2. Cuándo surte efecto un cambio

La aplicación lee `config/publicacion` y los claims **al iniciar sesión** (también al recargar la página), no mientras la sesión está abierta. Las reglas, en cambio, aplican el interruptor de inmediato. Por eso, tras activar, desactivar o cambiar un claim, cada persona con la aplicación abierta debe **recargar la página** (o salir y volver a entrar).

- Tras activar, una sesión sin recargar de un administrador que no revisa intenta publicar directo y las reglas la rechazan.
- Tras desactivar, una sesión sin recargar sigue proponiendo; esas propuestas quedan pendientes.
- Si la aplicación no logra leer la configuración (o tarda más de 5 segundos), la trata como activada: quien no revisa propone aunque esté apagada. Recargar la página reintenta la lectura.
- Un claim recién quitado puede seguir valiendo en el token ya emitido hasta 1 hora.

## 3. Preparación de la terminal

Desde la raíz del repositorio:

- Entorno Python con `requirements.txt` (`venv/`).
- Credenciales de usuario: `gcloud auth application-default login`, sin `GOOGLE_APPLICATION_CREDENTIALS`. Comprobar que el ADC no tenga un proyecto de cuota ajeno (`quota_project_id`).
- Pasar siempre `--proyecto` de forma explícita. Los dos scripts están en seco por defecto: solo `--aplicar` escribe.

Lectura del estado, sin escribir:

```bash
venv/bin/python scripts/configurar_revision.py --proyecto pretso-database
```

## 4. Comprobación en staging: renombrar una categoría con más de 20 indicadores

Es obligatoria antes de la primera activación. El renombrado escribe lotes de hasta 9 indicadores más sus 9 entradas de bitácora (`TAMANO_LOTE` en `src/utils/renombrarCategoria.ts`), porque las reglas admiten solo 20 accesos con `get`/`exists` por lote. Aun contando cada lectura repetida de `config/publicacion` por separado, el peor caso (administrador con la revisión apagada y el documento presente) consume 18: dos por indicador y ninguno por la bitácora. Quien revisa no consume ninguno. El emulador no sustituye la comprobación en el servicio real, que se hace en los dos estados.

`pretso-database` contiene datos reales: la prueba deja entradas en la bitácora y requiere el «sí» de Andres.

1. En `https://pretso-database.web.app`, abrir «Identificación de indicadores» en modo edición y elegir una categoría con **más de 20 indicadores**, sin espacios al principio ni al final del nombre (el renombrado los recorta y no se recuperarían al revertir). Anotar el nombre exacto y la cantidad. Si ninguna llega a 20, crear indicadores de prueba en una categoría de prueba y borrarlos al terminar.
2. Con la revisión **apagada**, renombrarla a un nombre temporal. Resultado esperado: sin error, todos los indicadores con el nombre nuevo (misma cantidad) y una entrada de bitácora por indicador.
3. Devolverle el nombre original y verificar la cantidad.
4. Repetir los pasos 2 y 3 con la revisión **activada** y una cuenta revisora (secciones 5 y 6). Con un administrador que no revisa, el botón «Renombrar» no aparece y se lee «Con la revisión previa activada, solo quien revisa puede renombrar categorías.»

**Si falla** (permiso denegado o renombrado parcial): desactivar la revisión si estaba activada, completar o revertir el renombrado, anotar la cantidad y el error, y no activar en ningún proyecto. Corregirlo mediante un PR y repetir esta comprobación completa. Si falla con la revisión apagada, afecta al uso actual: tratarlo como incidente.

## 5. Activación

Requisitos: reglas y aplicación con la publicación con revisión desplegadas en el proyecto; cuenta revisora indicada (D1), que ya tenga `admin` y entre con Google; comprobación de la sección 4 con la revisión apagada, superada.

1. Asignar el rol revisor, primero en seco y, con el «sí», con `--aplicar`:

   ```bash
   venv/bin/python scripts/asignar_claim_admin.py --proyecto pretso-database --correo <correo> --rol revisor
   venv/bin/python scripts/asignar_claim_admin.py --proyecto pretso-database --correo <correo> --rol revisor --aplicar
   ```

   El script rechaza una cuenta sin `admin`. Debe terminar en «verificado».
2. Avisar a quienes editan el corpus.
3. Activar, primero en seco y, con el «sí», con `--aplicar`:

   ```bash
   venv/bin/python scripts/configurar_revision.py --proyecto pretso-database --activar
   venv/bin/python scripts/configurar_revision.py --proyecto pretso-database --activar --aplicar
   ```

   Resultado esperado: «cuentas con admin y reviewer: N de M» (con N igual a 1 o más), «Revisión previa activada.» y «verificado». Con `--aplicar`, si ninguna cuenta tiene `admin` y `reviewer`, el script termina con código 1 sin escribir (las cuentas deshabilitadas no cuentan en N, aunque sí en M); el ensayo en seco no hace esa comprobación. La opción `--sin-revisor` la omite: dejaría la revisión activa sin nadie que publique, contra D1, y solo se usa con una autorización expresa de Andres.
4. Cada persona recarga la página.

## 6. Verificación tras activar

- Con un administrador que no revisa: los formularios muestran «Enviar a revisión»; al enviar se lee «El cambio quedó pendiente de revisión; se verá en el corpus cuando se publique.» y el corpus no cambia.
- Con la cuenta revisora: en «Cambios pendientes de publicación» se lee «Revisión previa activada.»; publicar una propuesta cambia el corpus y descartar otra no lo cambia.
- Un lector no puede leer `propuestas` ni `config` (permiso denegado).
- Completar el paso 4 de la sección 4.

En «Cuentas registradas», la cuenta revisora figura como «Revisor» solo cuando la función `listAccounts` de ese proyecto esté actualizada; una pestaña abierta con una versión anterior de la aplicación no puede mostrar la lista hasta recargarla.

## 7. Desactivación

Es también la primera medida de reversión y la salida si quien revisa no está disponible.

1. En seco y, con el «sí», con `--aplicar`:

   ```bash
   venv/bin/python scripts/configurar_revision.py --proyecto pretso-database --desactivar
   venv/bin/python scripts/configurar_revision.py --proyecto pretso-database --desactivar --aplicar
   ```

   Resultado esperado: «Revisión previa desactivada.» y «verificado».
2. Cada persona recarga la página.
3. Las propuestas pendientes **siguen pendientes** (D4). Cualquier administrador las publica o las descarta a mano en «Cambios pendientes de publicación».
4. Solo si la cuenta deja de revisar, quitar el rol (revoca sus tokens de renovación):

   ```bash
   venv/bin/python scripts/asignar_claim_admin.py --proyecto pretso-database --correo <correo> --rol revisor --quitar --aplicar
   ```

   Si se retira a un revisor como administrador, basta quitar `admin` (`--quitar`, sin `--rol`): el script quita también `reviewer` en la misma escritura y lo informa, de modo que no vuelve a ser revisor al recuperar `admin`.

## 8. Reversión del código y datos

- Primero se desactiva el interruptor.
- **Nunca** revertir las reglas dejando `propuestas` o `config` fuera de `coleccionReservada()` en `firestore.rules`: el bloque genérico las haría legibles para los lectores. Revertir solo `escribeCorpus()`, o exportar y borrar antes esas colecciones, con autorización de Andres.
- Las propuestas no se borran desde la aplicación; contienen correos (autor y revisor) y copias de registros, y se tratan como datos personales.
