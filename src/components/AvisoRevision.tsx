import type { usePropuestasPendientes } from '../hooks/usePropuestasPendientes';

type Revision = ReturnType<typeof usePropuestasPendientes>;

// Región de estado montada mientras la revisión está activa, para que el aviso se anuncie.
export function AvisoRevision({ revision }: { revision: Revision }) {
  if (!revision.activa) return null;
  return (
    <output className="aviso-revision">
      {revision.aviso.texto && <span key={revision.aviso.n}>{revision.aviso.texto}</span>}
    </output>
  );
}

export function MarcaPendiente({ revision, id }: { revision: Revision; id: string }) {
  if (!revision.estaPendiente(id)) return null;
  return <span className="marca-revision">Pendiente de revisión</span>;
}
