# Acta de pase a producción — PRETSO — v0.1.0 — 2026-12-15

Commit: `5427bee` (origin/main) | Run CI: [49441734617](https://github.com/AndresAlberdi/PRETSO/actions/runs/49441734617) | Artefacto: build `construir (production)` del run anterior | Modo: **A** (repositorio público)
Preparado por: Claude Code (skill pase-a-produccion) | Aprueba: Andres Alberdi (pendiente) | Contenido validado por: Dra. Laura Paz Rescala (OK a los textos legales, 15/12/2026, informado por Andres)

## Versión propuesta

`v0.1.0`. Es la primera etiqueta del repositorio (`git describe` no encuentra ninguna). `release.yml` con `tipo=auto` parte de `v0.0.0`; hay commits `feat` (72) y ninguno con `!` ni `BREAKING CHANGE`, así que calcula un incremento menor: `v0.1.0`.

## Destino

| Elemento | Valor |
|---|---|
| Proyecto GCP | `pretso-prod` |
| Firestore | `(default)`, región eur3 (Unión Europea), protección contra borrado, PITR, respaldo diario con 30 días de retención |
| Hosting | https://pretso-prod.web.app (hoy responde 404: no hay versión publicada) |
| Función | `listAccounts` en europe-west1, cuenta `fn-usuarios@pretso-prod` (rol `firebaseauth.viewer`) |
| Qué despliega | `FIREBASE_DEPLOY_ONLY=hosting,firestore:rules,functions:listAccounts` (variable del Environment `production`) |
| Datos | Copia de staging con corte 2026-12-14 22:07 UTC, verificada documento por documento: 682 documentos, «LA COPIA COINCIDE» |

## Cambios incluidos

Todo el historial de `main` hasta `5427bee` (207 commits: 72 `feat`, 42 `fix`). Es el primer despliegue a producción. Lo último incorporado:

- docs(legal): la cita y el README del dataset apuntan al sitio de producción (#211)
- docs(legal): textos legales completos en el pie de página (#210)
- security(deps): unzipper 0.12.5, cierra GHSA-2756-j7rr-9464 (#209)
- feat: dataset XML, publicación con revisión previa y búsqueda guiada (#133–#197)

## Checklist

| # | Control | Estado | Evidencia |
|---|---|---|---|
| 1 | `main` limpia y sincronizada | cumple | `git status`: `## main...origin/main`, HEAD = origin/main = `5427bee` |
| 2 | CI de `main` en verde | cumple | Run 49441734617 (15/12, 01:50 UTC): preparar, calidad, construir (staging y production), seguridad-estatica (Trivy, Checkov, Semgrep, Gitleaks), compuerta-pr, desplegar-staging, humo HTTP y OWASP ZAP en success; CodeQL 49441734608 en success |
| 3 | Staging responde | cumple | `https://pretso-database.web.app` → HTTP 200 |
| 4 | Revisión funcional en staging | cumple (con alcance) | Laura revisó los textos legales en staging y dio su OK el 15/12/2026. La prueba de humo y ZAP del CI pasaron. No hay registro de una prueba manual completa de todos los flujos: se hace en producción después del despliegue (ver pendientes) |
| 5 | Sin PR bloqueantes ni incidentes | cumple | Abiertos solo los PR #201–#208 de Dependabot, ninguno bloqueante; sin issues abiertos |
| 6 | `./security-local.sh` ≤ 24 h sin CRITICAL/HIGH | cumple | Ejecutado el 15/12/2026 05:41 (La Paz): CRITICAL 0, HIGH 0, MEDIUM 4, LOW 1; sin herramientas faltantes; resultado APROBADO. Informe: `.security-reports/20261215-054147/resumen.md` |
| 7 | Excepciones vigentes | cumple | 6 excepciones; ninguna vencida. `CKV_GHA_7` vence el **2026-12-29** (≤ 30 días): renovarla o cerrarla antes de esa fecha. Las otras 5 vencen el 2027-02-21 |
| 8 | Alertas de Dependabot altas o críticas | cumple | 0 altas y 0 críticas; abiertas 2 medias y 1 baja (protobufjs en functions, glob), con PR de Dependabot abiertos |
| 9 | Code Scanning alto | cumple (aclarado) | Las 2 «altas» son de Scorecard (`VulnerabilitiesID` y `BranchProtectionID`): miden la postura del repositorio, no son defectos del código. CodeQL sin alertas altas |
| 10 | Reglas de Firestore | cumple | Último cambio: #193 y #197 (03/12, compuerta de publicación con revisión previa), revisados en su PR y probados en el emulador en cada CI (`npm run test:rules`) |
| 11 | IAM de producción | cumple | `deploy-production@` con roles acotados (cloudfunctions.developer, firebasehosting.admin, firebaserules.admin, run.admin, secretmanager.secretAccessor, serviceusage.apiKeysViewer, serviceusage.serviceUsageViewer) y `serviceAccountUser` solo sobre 3 cuentas; sin `serviceAccountUser` a nivel de proyecto |
| 12 | Imagen de contenedor | no aplica | Firebase Hosting + Cloud Functions; sin imagen propia |
| 13 | Modo A: repositorio público | cumple | `gh repo view`: `PUBLIC` |
| 14 | Modo A: CodeQL y secret scanning | cumple | Workflow CodeQL en verde en el commit candidato |
| 15 | Modo A: Environment `production` con revisor | cumple | `required_reviewers`: AndresAlberdi; política de despliegue: solo tags `v*` |
| 16 | Modo A: ruleset de `main` con compuerta | cumple | Rulesets `proteccion-main` y `proteccion-tags` |
| 17 | Secretos y variables de producción | cumple | Environment `production`: `GCP_SA_DEPLOY_PROD`, `GCP_WIF_PROVIDER`; repositorio: `GCP_WIF_PROVIDER_PROD`, `GCP_PROJECT_ID_PROD=pretso-prod`, `PROD_URL=https://pretso-prod.web.app`, `APROBADORES_PROD=AndresAlberdi` |
| 18 | App Check en producción (NUB-G06) | cumple (aplicado después del despliegue) | El 15/12/2026, con el OK de Andres en el chat, Firestore e Identity Toolkit de `pretso-prod` pasaron a `ENFORCED`. Andres confirmó el ingreso y el acceso a los datos tras el cambio. Las métricas de tokens no devolvieron datos, por lo que la verificación fue funcional (ingreso y lectura con sesión) |
| 19 | Prueba de identidad en producción (PIP-10) | no verificado | `probar-identidad` con `ambiente=production` sigue sin ejecutarse (requiere la aprobación del Environment). El ingreso real con Google lo confirmó Andres el 15/12/2026 |
| 20 | Administradores en producción | cumple | El registro de Auth está cerrado (`disabledUserSignup`), así que las cuentas se crearon antes del primer ingreso (Andres, Laura y la cuenta institucional del proyecto, con correo verificado) y se asignó el claim `admin` con `scripts/asignar_claim_admin.py --proyecto pretso-prod --aplicar`. Andres ingresó con éxito el 15/12/2026 |
| 21 | Lectura anónima bloqueada en producción | cumple | Lectura sin sesión sobre la base de prod → HTTP 403 |

## Riesgos aceptados (excepciones vigentes)

| id | herramienta | vence | justificación resumida |
|---|---|---|---|
| `afb0c3d…:Pretso_Dependabot_28062026.md:gcp-api-key:55` y `:66` | gitleaks | 2027-02-21 | Clave del proyecto retirado `pretso-platform`, solo en el historial; proyecto borrado |
| `61d4121…:src/firebase.ts:generic-api-key:9`, `…firebase-config.json…:5`, `b36587d…:UserManagement.tsx…:9` | gitleaks | 2027-02-21 | apiKey web de Firebase, pública por diseño y restringida por referente y API |
| `CKV_GHA_7` | Checkov | **2027-03-22** | `workflow_dispatch` con inputs que no se interpolan en scripts. Renovada 90 días el 22/12/2026 (PR 215); vencía el 2026-12-29 |

Riesgo aceptado en este pase: App Check en monitoreo durante las primeras horas; se aplicó `ENFORCED` el mismo día (fila 18).

## Plan de rollback

- **Hosting:** producción no tiene ninguna versión publicada, así que este primer despliegue no deja copia en el canal `previa`. Vuelta atrás: `firebase hosting:disable --project pretso-prod --site pretso-prod`, que devuelve el sitio a «Site Not Found». Desde el segundo despliegue: `firebase hosting:clone pretso-prod:previa pretso-prod:live`.
- **Reglas de Firestore:** volver a publicar el conjunto anterior desde la consola de Firebase (historial de reglas) o con `firebase deploy --only firestore:rules` desde el commit anterior.
- **Función `listAccounts`:** `firebase functions:delete listAccounts --project pretso-prod --region europe-west1`. Solo la usa la pantalla de gestión de usuarios.
- **Datos:** el despliegue no toca datos. Ante cualquier daño: PITR (7 días) o el respaldo diario (30 días). Procedimiento en `docs/produccion/runbook-rollback.md`.

## Ejecución real (registro del 15/12/2026)

1. Andres autorizó v0.1.0 en el chat. `release.yml` falló en el paso del CHANGELOG (la función `seccion()` devolvía 1 con una sección vacía y `set -e` abortaba). Claude creó el tag anotado y firmado `v0.1.0` a mano sobre `5427bee` y lo subió; el arreglo del workflow está en el PR 218.
2. El job `desplegar-produccion` quedó en cola unas 4 horas sin ejecutor; se canceló y se relanzó. Andres aprobó el Environment `production`.
3. El despliegue falló en Functions: «could not set up cleanup policy in location europe-west1». Con el OK de Andres se creó en `pretso-prod` una política de limpieza de Artifact Registry (`gcf-artifacts`, europe-west1: borra imágenes de más de 30 días y conserva las 2 más recientes). Se relanzó, Andres aprobó de nuevo y terminó en éxito (hosting, reglas y `listAccounts`).
4. Verificado en producción: sitio en HTTP 200, `security.txt`, pie de página con los textos aprobados, lectura anónima de Firestore bloqueada (403), función `listAccounts` activa.
5. El ingreso con Google falló al principio porque no existían cuentas (registro cerrado); se crearon y se asignó el claim `admin`. Después se aplicó App Check en `ENFORCED`.
6. `v0.1.1` (botón de descarga más pequeño junto al conteo; etiqueta PRUEBAS solo en staging) se publicó el mismo día con el mismo procedimiento, sobre `a4b62d9`.

**Prerrequisitos que faltaban en la preparación del primer pase** (aprendidos en este despliegue): política de limpieza de Artifact Registry en la región de las Functions; creación previa de las cuentas de acceso con el registro cerrado; y el arreglo de `release.yml`.

## Pendientes

1. `probar-identidad` con `ambiente=production` (PIP-10).
2. Revisar los 6 PR de Dependabot abiertos (uno por OK de Andres).
3. Contrato con la Università Ca' Foscari terminado el 30/11/2026: decisión de Andres después de cobrar.
