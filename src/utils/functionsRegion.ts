// Región de Cloud Functions por proyecto de Firebase. Debe coincidir con la expresión de region en
// functions/src/index.ts y con connect-src de firebase.json (src/__tests__/regionFunciones.test.ts).
export const FUNCTIONS_REGION_BY_PROJECT: Readonly<Record<string, string>> = {
  'pretso-database': 'us-central1',
  'pretso-prod': 'europe-west1',
};

export function functionsRegionFor(projectId: string): string {
  const region = FUNCTIONS_REGION_BY_PROJECT[projectId];
  if (!region) throw new Error(`El proyecto «${projectId}» no tiene región de Cloud Functions declarada.`);
  return region;
}
