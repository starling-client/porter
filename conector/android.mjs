// Manda o .smod para a loja do Starling compilar para Android antes de a pessoa abrir o jogo. A loja acha um mod pelo
// SHA-256 do arquivo: o mesmo .smod do link de teste, importado no celular, ja esta pronto la.
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { DEMOROU, emTempo } from './projeto.mjs';

const ABI = 'arm64-v8a', MIN = 60_000;
// Lidos na hora: os testes trocam. PORTER_ANDROID vazio desliga.
const loja = () => process.env.PORTER_ANDROID ?? 'https://starling-compile.starling-client.workers.dev';
const arquivos = () => process.env.PORTER_ANDROID_ARQUIVOS ?? 'https://github.com/starling-client/mod-builds/releases/download';
const parada = () => Number(process.env.PORTER_ANDROID_PARADA ?? MIN), olha = () => Number(process.env.PORTER_ANDROID_OLHA ?? 8000);
const PRAZO = 12 * MIN, MAIOR = 32 << 20;
let folga = 0; // A loja disse que ja foi o limite do dia: nada mais vai ate esta hora.

const dorme = (ms) => new Promise((ok) => setTimeout(ok, ms).unref());
async function pede(url, o = {}) {
  const r = await fetch(url, { ...o, signal: AbortSignal.timeout(30_000) });
  if (r.status === 429) { folga = Date.now() + 60 * MIN; throw new Error('limite da loja'); }
  if (!r.ok) throw new Error(`a loja respondeu ${r.status}`);
  return r.json();
}
const le = (url) => fetch(url, { signal: AbortSignal.timeout(20_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
// A versao estavel e a primeira da lista (a mais nova vem antes).
let sabe = { ate: 0 };
async function versao() {
  if (Date.now() < sabe.ate) return sabe.build;
  const b = (await pede(`${arquivos()}/store/builds.json`)).builds?.find((x) => x.abis?.[ABI] && !x.nightly)?.build;
  if (!/^[0-9a-f]{40}$/.test(b ?? '')) throw new Error('lista de versoes estranha');
  sabe = { build: b, ate: Date.now() + 10 * MIN };
  return b;
}
async function manda(b, sha) {
  const build = await versao(), job = `${sha.slice(0, 32)}.${ABI}`;
  const r = await pede(`${loja()}/v2/mod?build=${build}&abi=${ABI}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: b });
  if (r.job !== job) throw new Error('a loja deu outro trabalho');
  // Como o jogo: a resposta aparece como um arquivo na loja. Perguntar ao servico logo depois de pedir da "nao terminou".
  const la = `${arquivos()}/mods-${build}/${job}`, antes = Date.now() / 1000 - 30;
  for (const fim = Date.now() + PRAZO; Date.now() < fim; await dorme(olha())) {
    const [ok, ruim] = await Promise.all([le(`${la}.json`), le(`${la}.failed.json`)]);
    if (ok) return { pronto: true };
    // Uma falha passageira de antes deste pedido nao conta: a loja esta tentando de novo.
    if (ruim && (ruim.settled || ruim.at >= antes)) return { erro: String(ruim.error ?? '') };
  }
  throw new Error('demorou demais');
}

const feitos = new Map(), agora = new Map(); // sha -> trabalho; projeto -> o que ele tem de mais novo
function comeca(p) {
  clearTimeout(p.relogio);
  if (feitos.has(p.sha)) return feitos.get(p.sha);
  if (Date.now() < folga) return null;
  const inicio = Date.now(), t = manda(p.b, p.sha).catch((e) => ({ falhou: e.message })).then((r) => {
    p.b = null;
    console.log(`${new Date().toISOString()} loja ${p.nome} ${r.pronto ? 'pronto' : r.falhou ?? `erro: ${r.erro.slice(0, 160).replaceAll('\n', ' ')}`} ${Math.round((Date.now() - inicio) / 1000)} s`);
    if (r.falhou) feitos.delete(p.sha); // Nao foi o codigo: da para tentar outra vez.
    return r;
  });
  feitos.set(p.sha, t);
  if (feitos.size > 500) feitos.delete(feitos.keys().next().value);
  return t;
}
/** Guarda o .smod novo de um projeto. So vai para a loja se ninguem compilar de novo em um minuto. */
export function prepara(raiz, arq) {
  if (!loja() || fs.existsSync(path.join(raiz, '.prova'))) return;
  const b = fs.readFileSync(arq), sha = createHash('sha256').update(b).digest('hex');
  if (b.length > MAIOR) return;
  const velho = agora.get(raiz);
  if (velho?.sha === sha) return;
  clearTimeout(velho?.relogio);
  const p = { sha, b, nome: path.basename(raiz).slice(0, -11) };
  p.relogio = setTimeout(() => comeca(p), parada()).unref();
  agora.set(raiz, p);
  if (agora.size > 500) { const [k, v] = agora.entries().next().value; clearTimeout(v.relogio); agora.delete(k); }
}

// Erro do codigo do port, e nao da loja: so esse volta para a IA.
const DO_CODIGO = /^(?:error(?:\[E\d+\])?:|E_[A-Z_]+:)/m;
/** O que a IA precisa saber da versao de Android do que acabou de ser enviado. */
export async function espera(raiz) {
  const p = agora.get(raiz), t = p && comeca(p);
  if (!t) return '';
  const r = await emTempo(t);
  if (r === DEMOROU) return '\nANDROID BUILD STILL RUNNING. The port is already submitted. Call submit_port again now to keep waiting (about 2 minutes in all), before you answer the user. Do not change the files.';
  if (r.pronto) return '\nThe Android version is ready: Starling will only download it when the user presses Compile.';
  if (r.erro && DO_CODIGO.test(r.erro)) return `\nDOES NOT COMPILE FOR ANDROID. The code compiles here, but not for the version of Starling people have on their phones. Usually it uses something that version does not have yet. Fix it, compile and submit again before you answer the user. If it cannot be done without that, tell the user the port will not work until a Starling update, and write it in PROGRESS.md.\n${r.erro.slice(0, 3000)}`;
  return '';
}
