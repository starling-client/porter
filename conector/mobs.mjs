// Mods com bichos: leva os modelos do GeckoLib para onde a biblioteca le, liga a biblioteca e escreve os guias.
import * as fs from 'node:fs';
import * as path from 'node:path';

const GUIAS = path.join(import.meta.dirname, 'gecko');
const anda = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((x) => x.isFile()).map((x) => path.join(x.parentPath, x.name)) : []);
const barra = (de, x) => path.relative(de, x).replaceAll('\\', '/');
const MODELO = /\.geo\.json$/, ANIMA = /\.animations?\.json$/;

/** Onde a biblioteca procura: assets/<mod>/geckolib/{models,animations}/. */
function destino(n) {
  const m = n.match(/^assets\/([^/]+)\/(.+)$/);
  if (!m || m[2].startsWith('geckolib/')) return null;
  const tipo = MODELO.test(n) ? ['models', '.geo.json', /^(?:geo|geckolib|models)\//] : ANIMA.test(n) ? ['animations', '.animation.json', /^animations?\//] : null;
  return tipo && `assets/${m[1]}/geckolib/${tipo[0]}/${m[2].replace(tipo[2], '').replace(/\.(?:geo|animations?)\.json$/, '')}${tipo[1]}`;
}
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const troca = (f, de, para) => { const t = fs.readFileSync(f, 'utf8'), n = t.replace(de, para); if (n !== t) fs.writeFileSync(f, n); return n !== t; };

/** Prepara o projeto. Devolve o que dizer no PORTING.md, ou ''. */
export function bichos(proj) {
  const java = anda(path.join(proj, 'original')).filter((f) => /\.(?:java|kt)$/.test(f)).map((f) => fs.readFileSync(f, 'utf8'));
  const gecko = java.some((t) => /\b(?:software\.bernie|com)\.geckolib\b/.test(t));
  const mobs = java.some((t) => /\bEntityType\.Builder\b|\bextends (?:Monster|PathfinderMob|Animal|TamableAnimal|Mob|FlyingMob|WaterAnimal|AbstractGolem|AgeableMob|LivingEntity)\b/.test(t));
  if (!gecko && !mobs) return '';
  fs.mkdirSync(path.join(proj, 'docs'), { recursive: true });
  let diz = '';
  if (mobs) { fs.copyFileSync(path.join(GUIAS, 'MOBS.md'), path.join(proj, 'docs/MOBS.md')); diz += '\nThis mod has its own mobs: read docs/MOBS.md before planning them.\n'; }
  if (!gecko) return diz;
  const achados = [];
  for (const f of anda(path.join(proj, 'assets'))) {
    const n = barra(proj, f), novo = destino(n), aqui = novo ? path.join(proj, novo) : f;
    if (novo && !fs.existsSync(aqui)) { fs.mkdirSync(path.dirname(aqui), { recursive: true }); fs.renameSync(f, aqui); }
    const fim = novo ?? n, m = fim.match(/^assets\/([^/]+)\/geckolib\/(models|animations)\/(.+?)\.(?:geo|animation)\.json$/);
    if (!m) continue;
    const j = json(aqui), ossos = j?.['minecraft:geometry']?.[0]?.bones?.map((b) => b.name) ?? [];
    achados.push(m[2] === 'models' ? `model \`${m[1]}:${m[3]}\`, bones: ${ossos.slice(0, 40).join(', ') || 'none read'}${ossos.length > 40 ? ', ...' : ''}` : `animations \`${m[1]}:${m[3]}\`: ${Object.entries(j?.animations ?? {}).map(([k, v]) => `${k}${v.loop === true ? ' (loops)' : v.loop ? ` (${v.loop})` : ''}`).slice(0, 40).join(', ') || 'none read'}`);
  }
  fs.copyFileSync(path.join(GUIAS, 'gecko.rs'), path.join(proj, 'src/gecko.rs'));
  troca(path.join(proj, 'Cargo.toml'), /^\[dependencies\]\r?\n/m, '[dependencies]\ngeckolib = { path = ".sunrise/sdk/api/builtin/geckolib" }\n');
  const toml = path.join(proj, 'sunrise-mod.toml');
  if (!troca(toml, /^\[dependencies\]\r?\n(?:geckolib = .*\r?\n)?/m, '[dependencies]\ngeckolib = "^5"\n')) troca(toml, /^\[native\]/m, '[dependencies]\ngeckolib = "^5"\n\n[native]');
  fs.writeFileSync(path.join(proj, 'docs/GECKOLIB.md'), `${fs.readFileSync(path.join(GUIAS, 'GECKOLIB.md'), 'utf8').trimEnd()}\n\n## Files of this mod\n\n${achados.sort().reverse().map((x) => `- ${x}`).join('\n') || 'No model file was found: the original may build the names in code.'}\n`);
  return `${diz}\nThis mod uses GeckoLib and the library is already connected: the model and animation files are in place and src/gecko.rs draws them. Read docs/GECKOLIB.md before the client part. The bones and animation names of each file are listed there.\n`;
}
