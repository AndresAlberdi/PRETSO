"""Consulta, activa o desactiva la revisión previa de publicación (config/publicacion).

Las reglas de Firestore y la aplicación leen el booleano `revisionPrevia`; ningún cliente
puede escribirlo. Sin --activar ni --desactivar solo muestra el estado. Sin --aplicar no
escribe nada. Nunca imprime credenciales, valores de otros campos ni datos personales.
--activar --aplicar aborta si ninguna cuenta habilitada tiene los claims `admin` y `reviewer`
en true, salvo que se pase --sin-revisor.
Siga docs/produccion/runbook-revision-previa.md.

Uso:
  python3 scripts/configurar_revision.py --proyecto pretso-database
  python3 scripts/configurar_revision.py --proyecto pretso-database --activar
  python3 scripts/configurar_revision.py --proyecto pretso-database --activar --aplicar
  python3 scripts/configurar_revision.py --proyecto pretso-database --desactivar --aplicar
"""
import argparse
import os
import sys

import firebase_admin
from firebase_admin import auth, credentials, firestore
from firebase_admin.exceptions import FirebaseError


COLECCION = "config"
DOCUMENTO = "publicacion"
CAMPO = "revisionPrevia"


def describir_estado(existe, datos):
    """Describe el estado sin imprimir valores. Solo el booleano True activa la revisión."""
    if not existe:
        return "sin documento (apagada)"
    if CAMPO not in (datos or {}):
        return "sin el campo (apagada)"
    valor = datos[CAMPO]
    if valor is True:
        return "true (activada)"
    if valor is False:
        return "false (apagada)"
    return "valor no booleano (apagada)"


def hay_que_escribir(existe, datos, deseado):
    """Indica si hace falta escribir. Sin documento la revisión ya está apagada."""
    if not existe:
        return deseado
    return (datos or {}).get(CAMPO) is not deseado


def contar_revisores():
    """Devuelve (cuentas revisoras, cuentas revisadas).

    Es revisora una cuenta no deshabilitada con los claims `admin` y `reviewer` booleanos
    true. El total incluye todas las cuentas, también las deshabilitadas.
    """
    revisores = total = 0
    for usuario in auth.list_users().iterate_all():
        claims = usuario.custom_claims or {}
        total += 1
        if (usuario.disabled is not True
                and claims.get("admin") is True and claims.get("reviewer") is True):
            revisores += 1
    return revisores, total


def _crear_parser():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--proyecto", required=True,
                        choices=["pretso-database", "pretso-prod"])
    accion = parser.add_mutually_exclusive_group()
    accion.add_argument("--activar", action="store_true",
                        help="Activa la revisión previa.")
    accion.add_argument("--desactivar", action="store_true",
                        help="Desactiva la revisión previa.")
    parser.add_argument("--aplicar", action="store_true",
                        help="Escribe el cambio; sin esta opción solo lee.")
    parser.add_argument("--sin-revisor", action="store_true",
                        help="Permite activar aunque ninguna cuenta pueda revisar.")
    return parser


def _describir_error(e):
    """Describe un error sin exponer su texto (puede traer datos sensibles)."""
    descripcion = type(e).__name__
    if isinstance(e, FirebaseError):
        descripcion += f" (código {e.code})"
    return descripcion


def main(argv=None):
    """Devuelve 0 si todo va bien y 1 ante un error o una verificación distinta de lo esperado."""
    parser = _crear_parser()
    args = parser.parse_args(argv)
    if args.aplicar and not (args.activar or args.desactivar):
        parser.error("--aplicar exige --activar o --desactivar")

    if os.environ.get("GOOGLE_APPLICATION_CREDENTIALS"):
        print("Aviso: GOOGLE_APPLICATION_CREDENTIALS está definida y se usaría "
              "esa clave. Use las credenciales de usuario: "
              "`gcloud auth application-default login`.")

    try:
        firebase_admin.initialize_app(
            credentials.ApplicationDefault(), {"projectId": args.proyecto})
        ref = firestore.client().collection(COLECCION).document(DOCUMENTO)
        foto = ref.get()
        datos = foto.to_dict()
        print(f"{args.proyecto}: {COLECCION}/{DOCUMENTO} estado actual: "
              f"{describir_estado(foto.exists, datos)}")
        if not (args.activar or args.desactivar):
            print("(solo lectura, no se escribe)")
            return 0
        deseado = args.activar
        cambia = hay_que_escribir(foto.exists, datos, deseado)
        if cambia:
            print(f"cambio previsto: {CAMPO}={'true' if deseado else 'false'}")
        if not args.aplicar:
            print("(solo lectura, no se escribe)")
            return 0
        if args.activar and not args.sin_revisor:
            revisores, total = contar_revisores()
            print(f"cuentas con admin y reviewer: {revisores} de {total}")
            if revisores == 0:
                print("No se activa: ninguna cuenta puede revisar. Asigne el rol "
                      "revisor o use --sin-revisor.")
                return 1
        if not cambia:
            print("sin cambios; no se escribe")
            return 0
        ref.set({CAMPO: deseado}, merge=True)
        releido = ref.get().to_dict() or {}
    except Exception as e:
        print(f"Error: {_describir_error(e)}. Consulte el estado antes de reintentar.")
        return 1

    if releido.get(CAMPO) is not deseado:
        print("La verificación no coincide con lo esperado.")
        return 1
    print("Revisión previa activada." if deseado else "Revisión previa desactivada.")
    print("verificado")
    return 0


if __name__ == "__main__":
    sys.exit(main())
