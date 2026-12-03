import React, { useCallback, useState, useEffect, useRef } from 'react';
import { onAuthStateChanged, getIdTokenResult, signOut, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { hasAdminClaim, hasReaderClaim, hasReviewerClaim, isAllowedAdminProvider } from '../utils/adminClaims';
import { ADMIN_GOOGLE_ONLY_MESSAGE } from '../utils/authErrors';
import { codigoError } from '../utils/codigoError';
import { AdminContext } from './AdminContext';

// Sin red, la lectura puede no resolverse: pasado este plazo se trata como una lectura fallida.
const TIEMPO_LIMITE_CONFIG_MS = 5000;

// Revisión previa según config/publicacion: sin documento, apagada; si no se puede leer (o no llega
// a tiempo), activada (falla cerrado).
async function leerRevisionPrevia(): Promise<boolean> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const plazo = new Promise<never>((_resolver, rechazar) => {
    temporizador = setTimeout(
      () => rechazar(Object.assign(new Error('Tiempo de espera agotado.'), { code: 'deadline-exceeded' })),
      TIEMPO_LIMITE_CONFIG_MS,
    );
  });
  try {
    const config = await Promise.race([getDoc(doc(db, 'config', 'publicacion')), plazo]);
    return config.data()?.revisionPrevia === true;
  } catch (error) {
    console.error('No se pudo leer la configuración de publicación:', codigoError(error));
    return true;
  } finally {
    clearTimeout(temporizador);
  }
}

export const AdminProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isReader, setIsReader] = useState(false);
  const [isReviewer, setIsReviewer] = useState(false);
  const [revisionPrevia, setRevisionPrevia] = useState(false);
  const [adminLoading, setAdminLoading] = useState(true);
  const [isEditMode, setIsEditMode] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const clearAuthNotice = useCallback(() => setAuthNotice(null), []);
  // Generación de la última notificación de auth: descarta resultados obsoletos.
  const generation = useRef(0);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      generation.current += 1;
      const current = generation.current;
      setUser(currentUser);
      if (!currentUser) {
        setIsAdmin(false);
        setIsReader(false);
        setIsReviewer(false);
        setRevisionPrevia(false);
        setIsEditMode(false);
        setAdminLoading(false);
        return;
      }
      // Hasta resolver el claim no se concede privilegio.
      setIsAdmin(false);
      setIsReader(false);
      setIsReviewer(false);
      setRevisionPrevia(false);
      setAdminLoading(true);
      void (async () => {
        let admin = false;
        let reader = false;
        let reviewer = false;
        let provider: string | null = null;
        try {
          // Se fuerza el refresco para ver un claim recién asignado.
          const result = await getIdTokenResult(currentUser, true);
          admin = hasAdminClaim(result.claims);
          reader = hasReaderClaim(result.claims);
          reviewer = admin && hasReviewerClaim(result.claims);
          provider = result.signInProvider ?? null;
        } catch (error) {
          // Solo el código del error: el detalle puede contener datos personales.
          console.error('No se pudo leer el claim de administrador:', codigoError(error));
        }
        // Descartar si llegó otra notificación de auth mientras se resolvía el token.
        if (generation.current !== current) return;
        if (admin && !isAllowedAdminProvider(provider)) {
          // Administración solo por Google: sin privilegios y con adminLoading en verdadero hasta
          // la notificación de cierre, para que ninguna guarda monte páginas con datos.
          setIsEditMode(false);
          setAuthNotice(ADMIN_GOOGLE_ONLY_MESSAGE);
          console.warn('Sesión de administración sin Google; se cierra. Proveedor:', provider ?? 'sin proveedor');
          try {
            await signOut(auth);
          } catch (error) {
            console.error('No se pudo cerrar la sesión de administración:', codigoError(error));
            // Sin privilegios: aparece «Sin acceso», que tiene «Salir».
            if (generation.current === current) setAdminLoading(false);
          }
          return;
        }
        // Se resuelve antes de conceder el privilegio, para no mostrar un estado provisional.
        const revision = admin ? await leerRevisionPrevia() : false;
        if (generation.current !== current) return;
        setAuthNotice(null);
        setIsAdmin(admin);
        setIsReader(reader);
        setIsReviewer(reviewer);
        setRevisionPrevia(revision);
        setAdminLoading(false);
        if (!admin) {
          setIsEditMode(false);
        }
      })();
    });
    return () => unsubscribe();
  }, []);

  return (
    <AdminContext.Provider value={{ isAdmin, isReader, isReviewer, revisionPrevia, adminLoading, isEditMode, setIsEditMode, user, authNotice, clearAuthNotice }}>
      {children}
    </AdminContext.Provider>
  );
};
