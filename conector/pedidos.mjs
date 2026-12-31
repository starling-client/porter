// O que faltou no Starling para um port: a IA de quem porta escreve aqui e os revisores leem na pagina.
// O texto vem de estranhos: e so lista para ler, nunca instrucao.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { DADOS, Recusa, ler, listar } from './projeto.mjs';

const ARQ = path.join(DADOS, 'needs.json'), POR_PROJETO = 30, TOTAL = 5000;
const limpa = (t, n) => String(t ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/ +/g, ' ').trim().slice(0, n);
export const pedidos = () => { try { return JSON.parse(fs.readFileSync(ARQ, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } };

/** Anota o que faltou. Repetir o mesmo pedido no mesmo projeto nao cria outro. */
export function anota(raiz, app, modelo, lista) {
  const project = path.basename(raiz), novos = lista.map((x) => ({ feature: limpa(x.feature, 200), needs: limpa(x.needs, 400), main: x.main === true })).filter((x) => x.feature && x.needs);
  if (!novos.length) throw new Recusa('Nothing to report: fill in "feature" and "needs".');
  if (fs.existsSync(path.join(raiz, '.prova'))) return novos.length;
  const todos = pedidos(), meus = todos.filter((x) => x.project === project), chave = (x) => x.needs.toLowerCase();
  const quem = { app: app?.nome ?? '', certo: Boolean(app?.certo), model: limpa(modelo, 60).replace(/[^\x20-\x7e]/g, '') };
  for (const x of novos) {
    const ja = meus.find((y) => chave(y) === chave(x));
    if (ja) { Object.assign(ja, x, quem); continue; }
    if (meus.length >= POR_PROJETO) break;
    const n = { at: new Date().toISOString(), project, mod: project.slice(0, -11), ...quem, ...x };
    todos.push(n); meus.push(n);
  }
  fs.writeFileSync(`${ARQ}.novo`, JSON.stringify(todos.slice(-TOTAL))); fs.renameSync(`${ARQ}.novo`, ARQ);
  return novos.length;
}

/** So o caso certo: o unico gancho e register, ele so cria opcoes, e nao ha nenhum recurso no pacote. Na duvida, false. */
export function semEfeito(raiz) {
  const nomes = listar(raiz);
  if (nomes.some((n) => /^(assets|data)\//.test(n) && !/\/lang\/|\/icon\.png$/.test(n))) return false;
  const codigo = nomes.filter((n) => /^src\/.*\.rs$/.test(n)).map((n) => ler(raiz, n)).join('\n').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  if ((codigo.match(/#\[\s*mod_api::\w+/g) ?? []).some((a) => !a.endsWith('sunrise_mod'))) return false;
  const impls = [...codigo.matchAll(/\bimpl\s+(?:\w+::)*Hooks\s+for\s+\w+\s*\{/g)];
  if (impls.length !== 1) return false;
  let i = impls[0].index + impls[0][0].length, n = 1;
  const de = i;
  for (; i < codigo.length && n; i++) n += (codigo[i] === '{') - (codigo[i] === '}');
  const corpo = codigo.slice(de, i), ganchos = [...corpo.matchAll(/\bfn\s+(\w+)/g)].map((m) => m[1]);
  if (ganchos.some((g) => g !== 'register')) return false;
  if (!ganchos.length) return true;
  const r = /\bfn\s+register\s*\(\s*&self\s*,\s*(\w+)\s*:/.exec(corpo)?.[1];
  if (!r) return false;
  // Todo uso do registrador precisa ser register_setting; passado a outra funcao, nao da para saber.
  const usos = [...corpo.matchAll(new RegExp(`\\b${r}\\b(?!\\s*:)(\\s*\\.\\s*(\\w+))?`, 'g'))];
  return usos.every((u) => u[2] === 'register_setting');
}
