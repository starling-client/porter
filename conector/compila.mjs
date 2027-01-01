// Compila um projeto e roda os testes das contas.
import { prepara } from './android.mjs';
import { tiraDoJogo } from './cerca.mjs';
import { acerta, paraEstavel } from './smod.mjs';
import { embute } from './gecko_dentro.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { LINUX, OPT, caixa } from './caixa.mjs';
import { DADOS, Recusa, ler, listar } from './projeto.mjs';

const DL = path.join(import.meta.dirname, '..', 'dl');
const RUST = LINUX ? '1.99.1' : '1.99.1-x86_64-pc-windows-msvc';
const PATH = ['tool', 'bin', 'game/sunrise-windows-x64'].map((p) => path.join(DL, p)).concat(process.env.PATH).join(path.delimiter);
// So o que o compilador precisa: nada de chave ou token do servidor chega ao codigo de fora.
const AMBIENTE = Object.fromEntries(['SystemRoot', 'SystemDrive', 'windir', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'LOCALAPPDATA', 'APPDATA', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramData', 'CARGO_HOME', 'RUSTUP_HOME', 'PATHEXT', 'ComSpec', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE'].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));

// So `node semeia.mjs` liga isto, com o nosso proprio modelo: e a unica compilacao com rede.
const SDK = process.env.PORTER_SDK ?? DADOS;
const SEMEIA = process.env.PORTER_SEMEIA === '1';
// No Linux o projeto aparece na caixa como /obra, e o que o compilador guarda entre uma vez e outra fica em .casa.
function entra(cmd, args, { cwd, raiz, so = false }) {
  if (!LINUX) return [cmd, args, { cwd, env: { ...AMBIENTE, PATH } }];
  const casa = path.join(raiz, '.casa'), dentro = (x) => x.replaceAll(raiz, '/obra');
  const base = path.join(SDK, '.casa-sdk/.cache/sunrise-mod/sdk'), cima = path.join(raiz, '.camada/cima'), obra = path.join(raiz, '.camada/obra');
  const camada = cmd === 'cargo' && !SEMEIA && fs.existsSync(base) ? { base, cima, obra, destino: '/casa/.cache/sunrise-mod/sdk' } : undefined;
  if (!so) for (const d of [casa, cima, obra]) fs.mkdirSync(d, { recursive: true });
  const env = { PATH: `${OPT}/cargo/bin:${OPT}/tool:${OPT}/game/sunrise-linux-x86_64:${OPT}/node/bin:/usr/bin:/bin`, RUSTUP_HOME: `${OPT}/rustup`, CARGO_HOME: so ? '/tmp' : '/casa/cargo', HOME: so ? '/tmp' : '/casa', CARGO_NET_OFFLINE: String(!SEMEIA), RUSTUP_AUTO_INSTALL: '0' };
  return [...caixa(cmd, args.map(dentro), { cwd: dentro(cwd), env, rede: SEMEIA, camada, [so ? 'le' : 'escreve']: { [raiz]: '/obra', ...(!so && { [casa]: '/casa' }) } }), { env: { PATH: '/usr/bin:/bin' } }];
}

function roda(cmd, args, { cwd, prazo, raiz = cwd, so }) {
  return new Promise((ok) => {
    let saida = '', estourou = false;
    const [c, a, o] = entra(cmd, args, { cwd, raiz, so }), p = spawn(c, a, { ...o, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const soma = (d) => { if (saida.length < 400_000) saida += d; };
    p.stdout.on('data', soma); p.stderr.on('data', soma);
    const relogio = setTimeout(() => { estourou = true; if (LINUX) p.kill('SIGKILL'); else spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }); }, prazo);
    p.on('error', (e) => { clearTimeout(relogio); ok({ codigo: -1, saida: String(e), estourou }); });
    // O Linux deixa uma pasta interna da camada sem permissao nenhuma, e ai o projeto nao poderia ser apagado.
    p.on('close', (codigo) => { clearTimeout(relogio); try { if (LINUX) fs.chmodSync(path.join(raiz, '.camada/obra/work'), 0o700); } catch { /* nao usou a camada */ } ok({ codigo, saida, estourou }); });
  });
}

/** Tira do texto as pastas deste servidor e o que nao ajuda a corrigir. */
function limpa(texto, raiz) {
  if (/signal: 9\b|SIGKILL/.test(texto)) return 'The compiler used too much memory and was stopped. If the code builds a huge constant or array, make it smaller or fill it at run time. If nothing in it is that big, change nothing and compile again.';
  const util = texto.replaceAll('\r', '').replaceAll(raiz + path.sep, '').replaceAll(raiz, '.').replaceAll('/obra/', '').replace(/\/(?:casa|tmp|opt|usr|var|home)\/(?:[^\s:"'`<>|]*\/)?/g, '')
    .replace(/[A-Za-z]:[\\/][^\s:"'`<>|]*[\\/]/g, '').split('\n')
    .filter((l) => !/^(needed before release|Build log:|error: Compiling \S+ failed|error: aborting|For more information about)/.test(l)).join('\n')
    .replace(/\n*Change notes that explain it:[\s\S]*$/, '').replace(/\n{3,}/g, '\n\n').trim();
  return util.length > 8000 ? `${util.slice(0, 8000)}\n[... cut: fix these first]` : util;
}

async function testes(raiz) {
  // Um teste preso custa 10 s; muitos deles segurariam a vaga dos outros por horas.
  const saida = [], ate = Date.now() + 45_000;
  const tmp = fs.mkdtempSync(path.join(LINUX ? raiz : os.tmpdir(), '.testes-'));
  try {
    for (const nome of listar(raiz).filter((n) => n.endsWith('.rs'))) {
      const fonte = ler(raiz, nome);
      if (!fonte.includes('#[test]')) continue;
      // So conta no codigo: falar da API num comentario nao faz pular os testes.
      if (/\b(mod_api|crate)\b/.test(fonte.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ''))) { saida.push({ nome, pulado: true }); continue; }
      const wasm = path.join(tmp, 't.wasm');
      const c = await roda('rustc', [`+${RUST}`, '--edition', '2024', '--test', '--target', 'wasm32-wasip1', '-A', 'dead_code', nome, '-o', wasm], { cwd: raiz, prazo: 60_000 });
      if (c.codigo) { saida.push({ nome, erro: c.estourou ? 'took too long to compile' : limpa(c.saida, raiz) }); continue; }
      const corre = (...a) => roda(process.execPath, ['--no-warnings', '--max-old-space-size=256', path.join(import.meta.dirname, 'wasi.mjs'), wasm, ...a], { cwd: tmp, prazo: 10_000, so: true });
      const nomes = [...(await corre('--list')).saida.matchAll(/^(\S+): test$/gm)].map((m) => m[1]);
      // Em wasm um teste que falha derruba o programa, entao cada um roda sozinho.
      for (const t of nomes) {
        if (Date.now() > ate) { saida.push({ nome: `${nome} ${t}`, passou: false, erro: 'not run: the tests together took more than 45 s. Make them faster.' }); break; }
        const r = await corre('--exact', t, '--nocapture');
        const passou = r.codigo === 0 && /1 passed/.test(r.saida);
        saida.push({ nome: `${nome} ${t}`, passou, erro: passou ? '' : r.estourou ? 'did not finish in 10 s' : (r.saida.match(/panicked at[\s\S]*?\n([\s\S]*?)\n(?:note|$)/)?.[1] ?? limpa(r.saida, tmp)).slice(0, 600) });
      }
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return saida;
}

// O Windows (antivirus, indexador) as vezes segura um arquivo por um instante e derruba o compilador:
// "Acesso negado (os error 5)" ou "em uso por outro processo (os error 32)". Nao e erro do codigo.
// O SDK (10 MB) vem da rede uma vez so por versao e depois e copiado: baixar a cada compilacao
// custava uns 8 s, e uma queda de rede deixava a pessoa sem o arquivo de teste.
const cofre = (raiz) => { const v = ler(raiz, 'sunrise-mod.toml').match(/^sunrise = "([0-9a-f]{40})"/m)?.[1]; return v ? path.join(SDK, '.sdk', v) : null; };
function copiaInteira(de, para) {
  const novo = `${para}.${randomBytes(4).toString('hex')}.tmp`;
  try { fs.cpSync(de, novo, { recursive: true }); fs.renameSync(novo, para); } catch (e) { fs.rmSync(novo, { recursive: true, force: true, maxRetries: 5 }); if (!fs.existsSync(para)) console.log('copia do SDK falhou:', e.message); }
}
function trazSdk(raiz, pasta) {
  const c = cofre(raiz), alvo = path.join(pasta, '.sunrise');
  if (c && fs.existsSync(c) && !fs.existsSync(alvo)) copiaInteira(c, alvo);
}
function guardaSdk(raiz) {
  const c = cofre(raiz), de = path.join(raiz, '.sunrise');
  if (c && !fs.existsSync(c) && fs.existsSync(path.join(de, 'sdk', 'surface.json'))) { fs.mkdirSync(path.dirname(c), { recursive: true }); copiaInteira(de, c); }
}

// Nomes que o jogo guarda para si (VANILLA_BIND_GROUP_LAYOUT_NAMES do Sunrise). O compilador aceita, mas o jogo nem abre.
const RESERVADO = /\.(?:sampler|uniform_buffer|storage_buffer|texel_buffer)\(\s*"(DynamicTransforms|Projection|ChunkSection|TerrainUniform|Fog|Globals|Lighting|Sampler[012]|CloudInfo|CloudFaces|DissolveMaskSampler|InSampler|LightmapInfo|SpriteAnimationInfo|Sprite|CurrentSprite|NextSprite|GlintSampler|DepthBoundsSampler|Coeff[01])"/g;
// Uma opcao errada some do menu sem aviso nenhum (SettingSpec::check do Sunrise). So olha o que esta escrito por extenso.
const TXT = '"(?:[^"\\\\]|\\\\.)*"', NUM = '(-?[0-9][0-9_]*(?:\\.[0-9_]*)?)', E = '\\s*,\\s*';
const CHAVE = /SettingSpec::(?:toggle|choice|range|color)\(\s*"([^"]*)"/g, COR = new RegExp(`SettingSpec::color\\(\\s*${TXT}${E}${TXT}${E}0x([0-9a-fA-F_]+)`, 'g');
const FAIXA = new RegExp(`SettingSpec::range\\(\\s*${TXT}${E}${TXT}${E}${NUM}${E}${NUM}${E}${NUM}${E}${NUM}\\s*,?\\s*\\)`, 'g'), SOME = 'the game refuses it and the option never shows in the menu';
function opcoes(t) {
  const r = [];
  for (const m of t.matchAll(CHAVE)) if (!/^(?!\.)[a-z0-9_.-]+$/.test(m[1])) r.push([m.index, `the setting key "${m[1]}" can only have lowercase letters, digits, _ - and . (${SOME}). Change it here and wherever it is read.`]);
  for (const m of t.matchAll(COR)) if (parseInt(m[1].replaceAll('_', ''), 16) > 0xffffff) r.push([m.index, `a color setting is 0xRRGGBB, without alpha (${SOME}).`]);
  for (const m of t.matchAll(FAIXA)) { const [min, max, passo, padrao] = m.slice(1).map((x) => Number(x.replaceAll('_', ''))); if (!(min < max && passo > 0 && passo <= max - min && padrao >= min && padrao <= max)) r.push([m.index, `SettingSpec::range takes min, max, step, default, in this order (${SOME}).`]); }
  return r;
}
// O jogo recusa estes registros num mod que nao e "both", e fecha ao abrir. A compilacao passa do mesmo jeito.
const SO_BOTH = /\.\s*(register_particle_type|add_particle_type|declare_attribute|widen_attribute_bounds|declare_general_entity|register_consume_effect_type|register_holder_set_type|declare_datapack_registry)\s*(?:::\s*<[^;{]*?>\s*)?\(/g;
export function reservados(raiz) {
  const r = [], toml = listar(raiz).includes('sunrise-mod.toml') ? ler(raiz, 'sunrise-mod.toml') : null, lado = toml === null ? 'both' : toml.match(/^side = "(\w+)"/m)?.[1] ?? 'client';
  for (const n of listar(raiz).filter((x) => /^src\/.*\.rs$/.test(x))) {
    const t = ler(raiz, n).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (x) => x.replace(/[^\n]/g, ' '));
    for (const [i, x] of opcoes(t)) r.push(`${n}:${t.slice(0, i).split('\n').length}: ${x}`);
    if (lado !== 'both') for (const m of t.matchAll(SO_BOTH)) if (m[1] !== 'declare_datapack_registry' || lado === 'client') r.push(`${n}:${t.slice(0, m.index).split('\n').length}: ${m[1]} only works with side = "both" in sunrise-mod.toml. This mod has side = "${lado}", and with it the game closes at startup. If the mod only changes what the player sees, keep the side and do without this registration (for particles: use ones the game already has, or draw them yourself). Otherwise set side = "both": then the server and every player need the mod.`);
    for (const m of t.matchAll(RESERVADO)) r.push(`${n}:${t.slice(0, m.index).split('\n').length}: "${m[1]}" is a name the game keeps for itself, and with it the game closes at startup. Use another name (for example "My${m[1]}") here, wherever the texture or buffer is given to the pass, and in the shaders in assets/.`);
  }
  return r.join('\n');
}

const PRESO = /^error: .*\(os error (?:5|32)\)/m;
async function confere(raiz) {
  let r;
  trazSdk(raiz, raiz);
  for (const espera of [0, 300, 900, 2000]) {
    if (espera) { console.log(`arquivo preso, nova tentativa em ${espera} ms: ${r.saida.match(PRESO)[0]}`); await new Promise((ok) => setTimeout(ok, espera)); }
    r = await roda('cargo', ['sunrise-mod', 'check'], { cwd: raiz, prazo: 180_000 });
    if (!r.codigo) guardaSdk(raiz);
    if (!r.codigo || r.estourou || !PRESO.test(r.saida)) return r;
  }
  return { ...r, saida: 'The server could not write a file. This is not an error in the code: change nothing and compile again.' };
}

const PACOTE = '.pacote', TESTES = path.join(DADOS, 'testes');
/** Empacota o .smod para a pessoa testar, sem o Java original nem as anotacoes. null se nao deu. */
async function empacota(raiz) {
  const obra = path.join(raiz, PACOTE);
  // target/ e o SDK ficam: e o que deixa a proxima vez rapida.
  if (fs.existsSync(obra)) for (const n of fs.readdirSync(obra)) if (!['target', '.sunrise'].includes(n)) fs.rmSync(path.join(obra, n), { recursive: true, force: true, maxRetries: 5 });
  for (const n of listar(raiz)) {
    if (/^(?:original|docs)\//.test(n) || ['PORTING.md', 'PROGRESS.md'].includes(n)) continue;
    fs.mkdirSync(path.dirname(path.join(obra, n)), { recursive: true }); fs.copyFileSync(path.join(raiz, n), path.join(obra, n));
  }
  trazSdk(raiz, obra);
  embute(obra);
  const saida = path.join(obra, 'target/sunrise-mod');
  for (const n of fs.existsSync(saida) ? fs.readdirSync(saida) : []) if (n.endsWith('.smod')) fs.rmSync(path.join(saida, n));
  const r = await roda('cargo', ['sunrise-mod', 'build'], { cwd: obra, raiz, prazo: 120_000 });
  const feito = fs.existsSync(saida) ? fs.readdirSync(saida).find((n) => n.endsWith('.smod')) : null;
  if (r.codigo || !feito) { console.log(`empacotar falhou em ${path.basename(raiz)}: ${r.saida.slice(-800)}`); return null; }
  const arq = path.join(raiz, '.baixa');
  if (!fs.existsSync(arq)) fs.writeFileSync(arq, randomBytes(16).toString('hex'));
  const chave = fs.readFileSync(arq, 'utf8'), alvo = path.join(TESTES, `${chave}.smod`);
  fs.mkdirSync(TESTES, { recursive: true });
  // Troca de uma vez: quem estiver baixando nunca pega um arquivo pela metade.
  fs.writeFileSync(`${alvo}.novo`, paraEstavel(fs.readFileSync(path.join(saida, feito)))); fs.renameSync(`${alvo}.novo`, alvo);
  prepara(raiz, alvo);
  return `${chave}/${feito}`;
}
// Empacotar baixa uma parte do SDK, e a rede as vezes cai no meio.
async function tentaEmpacotar(raiz) {
  for (let i = 0; i < 2; i++) { const r = await empacota(raiz).catch((e) => { console.error(e); return null; }); if (r) return r; }
  return null;
}
/** Uma copia do .smod com link proprio, que nao muda quando a pessoa compilar de novo: e o que quem revisa testa. */
export function separa(smod) {
  const [chave, nome] = smod.split('/'), nova = randomBytes(16).toString('hex');
  fs.copyFileSync(path.join(TESTES, `${chave}.smod`), path.join(TESTES, `${nova}.smod`));
  return `${nova}/${nome}`;
}
/** O .smod de um link, ou null. A chave so serve para baixar: nao diz qual e o projeto nem o abre. */
export function pacote(chave) {
  const f = path.join(TESTES, `${chave}.smod`);
  if (!/^[0-9a-f]{32}$/.test(chave) || !fs.existsSync(f)) return null;
  // Pacotes feitos antes desta regra: o mesmo link passa a servir.
  try { acerta(f); } catch (e) { console.error(`acertar ${chave.slice(0, 6)}:`, e.message); }
  return f;
}

// Um projeto nunca compila duas vezes ao mesmo tempo; projetos diferentes, ate AO_MESMO_TEMPO.
const AO_MESMO_TEMPO = Number(process.env.PORTER_COMPILA ?? 3), filas = new Map(), espera = [];
let livres = AO_MESMO_TEMPO;
const MAX_ESPERA = 12;
export const compilando = (raiz) => filas.has(raiz);
export const cheio = () => espera.length >= MAX_ESPERA;
const vaga = () => (livres > 0 ? (livres--, Promise.resolve()) : new Promise((ok) => espera.push(ok)));
const solta = () => { const outro = espera.shift(); if (outro) outro(); else livres++; };
export function compilar(raiz, comTestes = true, comPacote = false) {
  if (cheio()) return Promise.reject(new Recusa('The server is busy right now. Everything is saved: wait a minute and compile again.'));
  const vez = (filas.get(raiz) ?? Promise.resolve()).then(async () => {
    await vaga();
    try {
      const inicio = Date.now(), movidos = tiraDoJogo(raiz);
      const [c, t] = await Promise.all([confere(raiz), comTestes ? testes(raiz) : []]);
      const nomes = reservados(raiz), passou = c.codigo === 0 && !nomes;
      const smod = comPacote && passou ? await tentaEmpacotar(raiz) : null;
      return { smod, movidos, passou, estourou: c.estourou, texto: [nomes, c.codigo ? limpa(c.saida, raiz) : ''].filter(Boolean).join('\n'), testes: t, segundos: (Date.now() - inicio) / 1000 };
    } finally { solta(); }
  });
  const fim = vez.catch(() => {}).then(() => { if (filas.get(raiz) === fim) filas.delete(raiz); });
  filas.set(raiz, fim);
  return vez;
}
