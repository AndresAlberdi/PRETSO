import contextlib
import io
import os
import sys
import unittest
from unittest import mock

from firebase_admin.exceptions import FirebaseError

sys.path.insert(0, os.path.dirname(__file__))
import configurar_revision as modulo


class _Foto:
    def __init__(self, datos):
        self.exists = datos is not None
        self._datos = datos

    def to_dict(self):
        return None if self._datos is None else dict(self._datos)


class _Documento:
    """Doble de config/publicacion: guarda el contenido y registra las escrituras."""

    def __init__(self, datos=None, ignora_escrituras=False):
        self.datos = datos
        self.ignora_escrituras = ignora_escrituras
        self.escrituras = []

    def get(self):
        return _Foto(self.datos)

    def set(self, datos, merge=False):
        self.escrituras.append((datos, merge))
        if not self.ignora_escrituras:
            self.datos = {**((self.datos or {}) if merge else {}), **datos}


class MainTest(unittest.TestCase):
    def setUp(self):
        self.env = mock.patch.dict(os.environ, {}, clear=False)
        self.env.start()
        os.environ.pop("GOOGLE_APPLICATION_CREDENTIALS", None)
        patches = {
            "init": mock.patch.object(modulo.firebase_admin, "initialize_app"),
            "cred": mock.patch.object(modulo.credentials, "ApplicationDefault"),
            "client": mock.patch.object(modulo.firestore, "client"),
            "list_users": mock.patch.object(modulo.auth, "list_users"),
        }
        self.m = {k: p.start() for k, p in patches.items()}
        self.addCleanup(mock.patch.stopall)
        self.cuentas({"admin": True, "reviewer": True})

    def cuentas(self, *claims, deshabilitadas=()):
        def cuenta(c, disabled=False):
            # `disabled` se fija siempre: en un mock.Mock, un atributo sin definir no es False.
            return mock.Mock(custom_claims=c, disabled=disabled,
                             email="PRIVADO@x.com", uid="UID-SECRETO")
        usuarios = ([cuenta(c) for c in claims]
                    + [cuenta(c, disabled=True) for c in deshabilitadas])
        self.m["list_users"].return_value.iterate_all.return_value = usuarios

    def preparar(self, datos=None, **kw):
        documento = _Documento(datos, **kw)
        db = mock.Mock()
        db.collection.return_value.document.return_value = documento
        self.m["client"].return_value = db
        self.db = db
        return documento

    def correr(self, *extra):
        salida = io.StringIO()
        with contextlib.redirect_stdout(salida):
            codigo = modulo.main(["--proyecto", "pretso-database", *extra])
        return codigo, salida.getvalue()

    def test_proyecto_es_obligatorio(self):
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            modulo.main(["--activar"])
        self.m["init"].assert_not_called()

    def test_proyecto_desconocido_se_rechaza(self):
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            modulo.main(["--proyecto", "otro", "--activar"])
        self.m["init"].assert_not_called()

    def test_activar_y_desactivar_son_excluyentes(self):
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            self.correr("--activar", "--desactivar")
        self.m["init"].assert_not_called()

    def test_aplicar_sin_accion_se_rechaza(self):
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            self.correr("--aplicar")
        self.m["init"].assert_not_called()

    def test_usa_el_proyecto_pedido_y_el_documento_config_publicacion(self):
        self.preparar()
        self.correr()
        self.assertEqual(self.m["init"].call_args.args[1], {"projectId": "pretso-database"})
        self.db.collection.assert_called_once_with("config")
        self.db.collection.return_value.document.assert_called_once_with("publicacion")

    def test_sin_accion_solo_informa_el_estado(self):
        casos = (
            (None, "sin documento (apagada)"),
            ({}, "sin el campo (apagada)"),
            ({"revisionPrevia": False}, "false (apagada)"),
            ({"revisionPrevia": True}, "true (activada)"),
            ({"revisionPrevia": "true"}, "valor no booleano (apagada)"),
            ({"revisionPrevia": 1}, "valor no booleano (apagada)"),
        )
        for datos, esperado in casos:
            with self.subTest(datos=datos):
                documento = self.preparar(datos)
                codigo, out = self.correr()
                self.assertEqual(codigo, 0)
                self.assertIn(f"estado actual: {esperado}", out)
                self.assertIn("(solo lectura, no se escribe)", out)
                self.assertEqual(documento.escrituras, [])

    def test_en_seco_por_defecto_no_escribe(self):
        for accion, previsto in (("--activar", "true"), ("--desactivar", "false")):
            with self.subTest(accion=accion):
                documento = self.preparar({"revisionPrevia": accion == "--desactivar"})
                codigo, out = self.correr(accion)
                self.assertEqual(codigo, 0)
                self.assertIn(f"cambio previsto: revisionPrevia={previsto}", out)
                self.assertIn("(solo lectura, no se escribe)", out)
                self.assertEqual(documento.escrituras, [])

    def test_activar_aplicar_escribe_el_booleano_y_verifica(self):
        documento = self.preparar()
        codigo, out = self.correr("--activar", "--aplicar")
        self.assertEqual(codigo, 0)
        self.assertEqual(documento.escrituras, [({"revisionPrevia": True}, True)])
        self.assertIs(documento.datos["revisionPrevia"], True)
        self.assertIn("Revisión previa activada.", out)
        self.assertIn("verificado", out)

    def test_activar_aplicar_sin_revisor_posible_aborta_sin_datos_personales(self):
        sin_revisor = (
            (),
            (None, {}),
            ({"admin": True}, {"reviewer": True}),
            ({"admin": True, "reviewer": "true"}, {"admin": 1, "reviewer": True}),
        )
        for claims in sin_revisor:
            for datos in (None, {"revisionPrevia": True}):
                with self.subTest(claims=claims, datos=datos):
                    self.cuentas(*claims)
                    documento = self.preparar(datos)
                    codigo, out = self.correr("--activar", "--aplicar")
                    self.assertEqual(codigo, 1)
                    self.assertIn(f"cuentas con admin y reviewer: 0 de {len(claims)}", out)
                    self.assertIn("No se activa", out)
                    self.assertEqual(documento.escrituras, [])
                    self.assertNotIn("PRIVADO", out)
                    self.assertNotIn("UID-SECRETO", out)

    def test_activar_aplicar_informa_solo_cantidades(self):
        self.cuentas({"admin": True, "reviewer": True}, {"admin": True}, None)
        documento = self.preparar()
        codigo, out = self.correr("--activar", "--aplicar")
        self.assertEqual(codigo, 0)
        self.assertIn("cuentas con admin y reviewer: 1 de 3", out)
        self.assertEqual(documento.escrituras, [({"revisionPrevia": True}, True)])
        self.assertNotIn("PRIVADO", out)
        self.assertNotIn("UID-SECRETO", out)

    def test_la_unica_revisora_deshabilitada_no_permite_activar(self):
        self.cuentas(deshabilitadas=({"admin": True, "reviewer": True},))
        documento = self.preparar()
        codigo, out = self.correr("--activar", "--aplicar")
        self.assertEqual(codigo, 1)
        self.assertIn("cuentas con admin y reviewer: 0 de 1", out)
        self.assertIn("No se activa", out)
        self.assertEqual(documento.escrituras, [])

    def test_la_deshabilitada_cuenta_en_el_total_pero_no_como_revisora(self):
        revisora = {"admin": True, "reviewer": True}
        self.cuentas(revisora, deshabilitadas=(revisora,))
        documento = self.preparar()
        codigo, out = self.correr("--activar", "--aplicar")
        self.assertEqual(codigo, 0)
        self.assertIn("cuentas con admin y reviewer: 1 de 2", out)
        self.assertEqual(documento.escrituras, [({"revisionPrevia": True}, True)])

    def test_sin_revisor_permite_activar(self):
        self.cuentas()
        documento = self.preparar()
        codigo, _ = self.correr("--activar", "--aplicar", "--sin-revisor")
        self.assertEqual(codigo, 0)
        self.assertEqual(documento.escrituras, [({"revisionPrevia": True}, True)])

    def test_desactivar_y_lectura_no_consultan_cuentas(self):
        self.cuentas()
        for extra in ((), ("--activar",), ("--desactivar", "--aplicar")):
            with self.subTest(extra=extra):
                self.preparar({"revisionPrevia": True})
                codigo, _ = self.correr(*extra)
                self.assertEqual(codigo, 0)
        self.m["list_users"].assert_not_called()

    def test_error_al_listar_cuentas_no_activa(self):
        self.m["list_users"].side_effect = FirebaseError("PERMISSION_DENIED", "DETALLE-SECRETO")
        documento = self.preparar()
        codigo, out = self.correr("--activar", "--aplicar")
        self.assertEqual(codigo, 1)
        self.assertEqual(documento.escrituras, [])
        self.assertNotIn("DETALLE-SECRETO", out)

    def test_desactivar_aplicar_conserva_otros_campos(self):
        documento = self.preparar({"revisionPrevia": True, "nota": "DATO-PRIVADO"})
        codigo, out = self.correr("--desactivar", "--aplicar")
        self.assertEqual(codigo, 0)
        self.assertEqual(documento.datos, {"revisionPrevia": False, "nota": "DATO-PRIVADO"})
        self.assertIn("Revisión previa desactivada.", out)
        self.assertNotIn("DATO-PRIVADO", out)

    def test_valor_no_booleano_se_reescribe_sin_imprimirlo(self):
        documento = self.preparar({"revisionPrevia": "VALOR-PRIVADO"})
        codigo, out = self.correr("--activar", "--aplicar")
        self.assertEqual(codigo, 0)
        self.assertIs(documento.datos["revisionPrevia"], True)
        self.assertNotIn("VALOR-PRIVADO", out)

    def test_sin_cambio_no_escribe(self):
        casos = (
            ({"revisionPrevia": True}, "--activar"),
            ({"revisionPrevia": False}, "--desactivar"),
            (None, "--desactivar"),
        )
        for datos, accion in casos:
            with self.subTest(datos=datos, accion=accion):
                documento = self.preparar(datos)
                codigo, out = self.correr(accion, "--aplicar")
                self.assertEqual(codigo, 0)
                self.assertIn("sin cambios; no se escribe", out)
                self.assertEqual(documento.escrituras, [])

    def test_relectura_distinta_devuelve_1(self):
        self.preparar({"revisionPrevia": False}, ignora_escrituras=True)
        codigo, out = self.correr("--activar", "--aplicar")
        self.assertEqual(codigo, 1)
        self.assertIn("no coincide", out)
        self.assertNotIn("Revisión previa activada.", out)

    def test_error_de_lectura_devuelve_1_sin_texto(self):
        self.preparar()
        self.db.collection.side_effect = FirebaseError("PERMISSION_DENIED", "DETALLE-SECRETO")
        codigo, out = self.correr("--activar", "--aplicar")
        self.assertEqual(codigo, 1)
        self.assertIn("FirebaseError", out)
        self.assertIn("PERMISSION_DENIED", out)
        self.assertNotIn("DETALLE-SECRETO", out)

    def test_error_al_iniciar_devuelve_1_sin_texto(self):
        self.m["init"].side_effect = ValueError("CLAVE-SECRETA")
        codigo, out = self.correr()
        self.assertEqual(codigo, 1)
        self.assertIn("ValueError", out)
        self.assertNotIn("CLAVE-SECRETA", out)

    def test_aviso_si_hay_clave_de_servicio_sin_mostrar_la_ruta(self):
        self.preparar()
        with mock.patch.dict(os.environ, {"GOOGLE_APPLICATION_CREDENTIALS": "/ruta/secreta.json"}):
            _, out = self.correr()
        self.assertIn("gcloud auth application-default login", out)
        self.assertNotIn("/ruta/secreta.json", out)


if __name__ == "__main__":
    unittest.main()
