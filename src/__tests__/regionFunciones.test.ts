import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import firebaseJson from '../../firebase.json';
import { firebaseConfig as staging } from '../environments/staging/firebase';
import { firebaseConfig as production } from '../environments/production/firebase';
import { functionsRegionFor, FUNCTIONS_REGION_BY_PROJECT } from '../utils/functionsRegion';

const server = readFileSync(resolve(process.cwd(), 'functions/src/index.ts'), 'utf8');
const client = readFileSync(resolve(process.cwd(), 'src/firebase.ts'), 'utf8');

const REGION_RE =
  /region:\s*projectID\.equals\("([a-z0-9-]+)"\)\.thenElse\("([a-z0-9-]+)",\s*"([a-z0-9-]+)"\)/g;
const matches = [...server.matchAll(REGION_RE)];
const [, g1, g2, g3] = matches[0] ?? [];
const serverRegion = (project: string) => (project === g1 ? g2 : g3);

const block = firebaseJson.hosting.headers.find((entry) => entry.source === '**');
const csp = (block?.headers ?? []).find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
const connect = csp.split(';').find((d) => d.trim().startsWith('connect-src')) ?? '';

describe('coherencia de región de Cloud Functions entre servidor, cliente y CSP', () => {
  it('el servidor declara la región con una única expresión projectID.equals(...).thenElse(...)', () => {
    expect(matches).toHaveLength(1);
    expect(g1).toBe(production.projectId);
  });

  it('el servidor no usa process.env ni una región literal', () => {
    expect(server).not.toContain('process.env');
    expect(server).not.toMatch(/region:\s*["'[]/);
  });

  it('fija la región de cada proyecto según la decisión', () => {
    expect(serverRegion('pretso-prod')).toBe('europe-west1');
    expect(serverRegion('pretso-database')).toBe('us-central1');
  });

  it.each([
    ['staging', staging],
    ['production', production],
  ])('el cliente coincide con el servidor en %s', (_nombre, cfg) => {
    expect(functionsRegionFor(cfg.projectId)).toBe(serverRegion(cfg.projectId));
  });

  it('la tabla del cliente tiene exactamente los dos proyectos', () => {
    expect(Object.keys(FUNCTIONS_REGION_BY_PROJECT).sort()).toEqual(['pretso-database', 'pretso-prod']);
  });

  it('la CSP permite exactamente el host de función de cada proyecto', () => {
    const hosts = connect
      .trim()
      .split(/\s+/)
      .filter((t) => t.endsWith('.cloudfunctions.net'))
      .sort();
    const esperados = ['pretso-database', 'pretso-prod'].map(
      (p) => `https://${functionsRegionFor(p)}-${p}.cloudfunctions.net`,
    );
    expect(hosts).toEqual(esperados.sort());
  });

  it('src/firebase.ts toma la región de la tabla y no la escribe literal', () => {
    expect(client).toContain('getFunctions(app, functionsRegionFor(firebaseConfig.projectId))');
    expect(client).not.toContain('"us-central1"');
    expect(client).not.toContain('"europe-west1"');
  });

  it('un proyecto desconocido lanza un error con su nombre', () => {
    expect(() => functionsRegionFor('otro-proyecto')).toThrow('otro-proyecto');
  });
});
