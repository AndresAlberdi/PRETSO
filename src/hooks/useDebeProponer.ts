import { useAdmin } from '../context/AdminContext';

// Con la revisión previa activa, quien no revisa no publica: propone. La protección real son las reglas.
export function useDebeProponer(): boolean {
  const { revisionPrevia, isReviewer } = useAdmin();
  return revisionPrevia === true && isReviewer !== true;
}
