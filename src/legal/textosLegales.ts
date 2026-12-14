// Textos legales de PRETSO. Los fragmentos `[[PENDIENTE: …]]` son datos que debe aportar la Universidad:
// se dejan tal cual y la puerta de publicación (publicable.ts) impide publicar a producción mientras existan.

// Detecta cualquier apertura de marcador (con o sin «:» y sin depender del cierre), para que la puerta falle cerrada.
export const MARCADOR = /\[\[\s*PENDIENTE\b/i;

export type RutaLegal = '/aviso-legal' | '/privacidad' | '/cookies' | '/accesibilidad' | '/creditos';

export interface PaginaLegalTexto {
  titulo: string;
  secciones: { encabezado: string; parrafos: string[] }[];
}

export const PIE: { titularidad: string; financiacion: string; explicacion: string; urlDeclaracionAgid?: string } = {
  titularidad:
    'Copy Right: CC BY-NC-ND 4.0. PRETSO es un resultado del proyecto THIS (Theater in Imperial Spain), financiado por la Unión Europea (MSCA, acuerdo n.º 101150056, HORIZON-MSCA-2023-PF-01).',
  financiacion:
    'Financiado por la Unión Europea. Las opiniones y puntos de vista expresados solo comprometen a su(s) autor(es) y no reflejan necesariamente los de la Unión Europea ni los de la Agencia Ejecutiva de Investigación (REA). Ni la Unión Europea ni la autoridad que concede la subvención pueden ser consideradas responsables de ellos.',
  // Recuadro de la portada (redactado por Laura). Los párrafos se separan con una línea en blanco.
  explicacion:
    'PRETSO es una base de datos dedicada al estudio de la actividad económica y las relaciones laborales del teatro profesional hispánico durante la temprana Edad Moderna, principalmente entre la segunda mitad del siglo XVI y las primeras décadas del siglo XVII.\n\nPRETSO tiene como objetivo reunir, organizar y facilitar la consulta de información histórica. Entre otros aspectos, permite estudiar los ingresos y egresos de las compañías, las remuneraciones de los trabajadores teatrales, los encargos de representaciones para las fiestas del Corpus Christi y otros indicadores económicos del mercado teatral.',
};

export const PAGINAS_LEGALES: Record<RutaLegal, PaginaLegalTexto> = {
  '/aviso-legal': {
    titulo: 'Aviso legal',
    secciones: [
      {
        encabezado: 'Titular',
        parrafos: ["Universidad Ca' Foscari de Venecia (Università Ca' Foscari Venezia), Dorsoduro 3246, 30123 Venecia (Italia)."],
      },
      {
        encabezado: 'Finalidad',
        parrafos: ['PRETSO es una base de datos académica de consulta.'],
      },
      {
        encabezado: 'Responsable',
        parrafos: ['Laura Paz Rescala, investigadora principal del proyecto: laurapazrescala@gmail.com.'],
      },
      {
        encabezado: 'Licencia',
        parrafos: ['Copy Right: CC BY-NC-ND 4.0'],
      },
      {
        encabezado: 'Cómo citar',
        parrafos: ['Paz Rescala, Laura, PRETSO: https://pretso-database.web.app/'],
      },
    ],
  },
  '/privacidad': {
    titulo: 'Privacidad',
    secciones: [
      {
        encabezado: 'Titular del tratamiento',
        parrafos: [
          "Universidad Ca' Foscari de Venecia (Università Ca' Foscari Venezia), Dorsoduro 3246, 30123 Venecia (Italia). Delegado de protección de datos (DPO): dpo@unive.it.",
        ],
      },
      {
        encabezado: 'Datos que se tratan',
        parrafos: [
          'Visitantes: datos técnicos (dirección IP, señales del dispositivo) que tratan Google Firebase Hosting y reCAPTCHA Enterprise/App Check.',
          'Cuentas de administración: correo electrónico.',
          'Bitácora de cambios: correo de quien edita.',
          'Los datos históricos del corpus (siglos XVI y XVII) no son datos personales en el sentido del Reglamento (UE) 2016/679 (RGPD).',
        ],
      },
      {
        encabezado: 'Finalidades',
        parrafos: ['Servir el sitio, protegerlo del abuso y administrar los datos.'],
      },
      {
        encabezado: 'Base jurídica',
        parrafos: [
          'El cumplimiento de una misión realizada en interés público, la investigación científica que la Universidad desarrolla por ley (art. 6.1.e del RGPD y art. 2-ter del Código italiano de protección de datos, D. Lgs. 196/2003).',
        ],
      },
      {
        encabezado: 'Encargado del tratamiento y transferencias',
        parrafos: [
          'Encargado: Google (Firebase), en virtud de su acuerdo de tratamiento de datos. La base de datos se aloja en la Unión Europea (eur3).',
          'Si algún servicio implica un acceso desde fuera del Espacio Económico Europeo, la transferencia se ampara en el Marco de Privacidad de Datos UE-EE. UU., al que Google LLC está adherida, y en las cláusulas contractuales tipo de la Comisión Europea (arts. 45 y 46 del RGPD).',
        ],
      },
      {
        encabezado: 'Conservación',
        parrafos: [
          'Cuentas de administración: mientras la persona ejerza esa función; se suprimen cuando cesa.',
          'Bitácora de cambios: mientras se mantenga la base de datos, como registro de la autoría y la trazabilidad del corpus.',
          'Datos técnicos de los visitantes: solo durante los plazos técnicos de los servicios de Google indicados.',
        ],
      },
      {
        encabezado: 'Derechos y reclamación',
        parrafos: [
          'Puede ejercer sus derechos de acceso, rectificación, supresión, limitación y oposición (arts. 15 a 21 del RGPD) escribiendo a la responsable del proyecto, Laura Paz Rescala (laurapazrescala@gmail.com), o al DPO de la Universidad (dpo@unive.it).',
          'También puede presentar una reclamación ante la autoridad italiana de protección de datos (Garante per la protezione dei dati personali, www.garanteprivacy.it).',
        ],
      },
    ],
  },
  '/cookies': {
    titulo: 'Cookies',
    secciones: [
      {
        encabezado: 'Uso de cookies',
        parrafos: [
          'El sitio no usa cookies de analítica ni de publicidad.',
          'Se almacenan únicamente los datos técnicos siguientes, todos necesarios para el funcionamiento del sitio (medición del 16/10):',
          'IndexedDB de Firebase: autenticación, App Check y latidos.',
          'localStorage «_grecaptcha»: reCAPTCHA.',
          'Estos elementos son estrictamente necesarios para prestar el servicio y protegerlo del uso automatizado; por eso no requieren consentimiento (art. 122 del D. Lgs. 196/2003 y directrices del Garante sobre cookies del 10/06/2021).',
        ],
      },
    ],
  },
  '/accesibilidad': {
    titulo: 'Accesibilidad',
    secciones: [
      {
        encabezado: 'Norma de referencia',
        parrafos: ['WCAG 2.1 AA / EN 301 549.'],
      },
      {
        encabezado: 'Estado de conformidad',
        parrafos: [
          'El sitio es parcialmente conforme con la norma de referencia, según la autoevaluación realizada durante el desarrollo. Las incidencias que se detecten se corrigen de forma progresiva.',
        ],
      },
      {
        encabezado: 'Declaración oficial',
        parrafos: [
          'La declaración de accesibilidad se publica en la plataforma de la Agencia para la Italia Digital (AgID), conforme a la Ley italiana 4/2004, a cargo del Responsable para la Transición Digital de la Universidad.',
        ],
      },
      {
        encabezado: 'Comentarios',
        parrafos: [
          'Puede enviar sus comentarios a Laura Paz Rescala (laurapazrescala@gmail.com); se responde en 30 días. Si la respuesta no es satisfactoria, puede dirigirse al Defensor Cívico Digital de AgID.',
        ],
      },
    ],
  },
  '/creditos': {
    titulo: 'Créditos',
    secciones: [
      {
        encabezado: 'Proyecto',
        parrafos: [
          "Proyecto THIS (MSCA 101150056). Investigadora principal: Laura Paz Rescala. Universidad Ca' Foscari de Venecia, Departamento de Estudios Lingüísticos y Culturales Comparados (Dipartimento di Studi Linguistici e Culturali Comparati).",
        ],
      },
      {
        encabezado: 'Desarrollo',
        parrafos: ['Diseño y desarrollo de la plataforma: Andres Alberdi.'],
      },
      {
        encabezado: 'Software de terceros',
        parrafos: ['React, Firebase JS SDK, ExcelJS, JSZip y React Router, cada uno con su licencia.'],
      },
      {
        encabezado: 'Emblema de la Unión Europea',
        parrafos: ['El emblema de la Unión Europea acompaña a la financiación del proyecto.'],
      },
      {
        encabezado: 'Herramientas de inteligencia artificial',
        parrafos: [
          'En el desarrollo del software se usaron herramientas de asistencia basadas en inteligencia artificial, con supervisión y revisión humanas. Los datos del corpus proceden de la investigación del proyecto y no se generaron con estas herramientas.',
        ],
      },
    ],
  },
};

/** Todos los textos legales en una lista plana, para la puerta de publicación. */
export function textosLegalesPlanos(): string[] {
  const textos: string[] = [PIE.titularidad, PIE.financiacion, PIE.explicacion.trim() || '[[PENDIENTE: explicación de la portada, la redacta Laura]]'];
  if (PIE.urlDeclaracionAgid) textos.push(PIE.urlDeclaracionAgid);
  for (const pagina of Object.values(PAGINAS_LEGALES)) {
    textos.push(pagina.titulo);
    for (const s of pagina.secciones) textos.push(s.encabezado, ...s.parrafos);
  }
  return textos;
}
