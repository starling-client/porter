// Os projetos guardados em disco: abrir, salvar e o que um arquivo pode conter.
import { randomInt } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { crc32, inflateSync } from 'node:zlib';

const AQUI = import.meta.dirname;
export const DADOS = process.env.PORTER_DADOS ?? path.join(AQUI, 'dados');
export const MODELOS = path.join(AQUI, 'modelos');
const LETRAS = 'abcdefghjkmnpqrstuvwxyz23456789';
const PODE_ESCREVER = /^(PROGRESS\.md|sunrise-mod\.toml|src\/(?:[a-z0-9_]+\/)*[a-z0-9_]+\.rs|(?:assets|data)(?:\/[a-z0-9_-][a-z0-9_.-]*){2,})$/;
const PODE_APAGAR = /^(?:assets|data)\/(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9_.\/ -]+$/;
// Do sunrise-mod.toml so estas linhas mudam: licenca, autor e versao do jogo sao fixos.
const LIVRE = /^(?:(capabilities|description) = [^\n]*|(side) = "(?:client|server|both)")$/;
// A linha repetida nao conta como livre: o arquivo nao abriria.
const semLivres = (t) => { const ja = new Set(); return t.replaceAll('\r', '').split('\n').filter((l) => { const m = LIVRE.exec(l), nome = m?.[1] ?? m?.[2]; if (nome && !ja.has(nome)) { ja.add(nome); return false; } return l.trim(); }).join('\n'); };
const MAX_ARQUIVO = 200_000, MAX_RECURSO = 1_000_000, MAX_ARQUIVOS = 80;

export class Recusa extends Error {}

// Aplicativos desistem de uma chamada longa; antes disso a gente responde "continue esperando" e o trabalho segue.
export const DEMOROU = Symbol('demorou');
export function emTempo(p, ms = Number(process.env.PORTER_PACIENCIA ?? 40_000)) {
  let relogio;
  return Promise.race([p, new Promise((ok) => { relogio = setTimeout(ok, ms, DEMOROU); })]).finally(() => clearTimeout(relogio));
}

export const mods = () => fs.readdirSync(MODELOS);

export function pasta(codigo) {
  if (!/^[a-z0-9-]+-[a-z0-9]{10}$/.test(codigo)) throw new Recusa('Invalid project code. Check that it was copied whole.');
  const p = path.join(DADOS, codigo);
  if (!fs.existsSync(p)) throw new Recusa('Project not found. Check the code.');
  fs.writeFileSync(path.join(p, '.uso'), '');
  return p;
}

// O que da para refazer: so isto sai de um projeto parado. O codigo da pessoa nunca e apagado.
const CACHES = ['.casa', '.camada', '.pacote', '.sunrise', 'target'], PARADO = 2 * 86_400_000;
export function arruma(ocupado = () => false) {
  let n = 0;
  for (const d of fs.readdirSync(DADOS, { withFileTypes: true })) {
    if (!d.isDirectory() || !/^[a-z0-9-]+-[a-z0-9]{10}$/.test(d.name)) continue;
    const p = path.join(DADOS, d.name), uso = path.join(p, '.uso');
    if (ocupado(p) || Date.now() - fs.statSync(fs.existsSync(uso) ? uso : p).mtimeMs < PARADO) continue;
    for (const c of CACHES) if (fs.existsSync(path.join(p, c))) { fs.rmSync(path.join(p, c), { recursive: true, force: true, maxRetries: 3 }); n++; }
  }
  if (n) console.log(`arrumou ${n} pastas de projetos parados`);
}

function temEspaco() {
  const disco = fs.statfsSync(DADOS);
  // No WSL o disco e virtual e diz ter 1 TB; la conta o que ja foi usado, que e o que ocupa o PC.
  const usado = (disco.blocks - disco.bfree) * disco.bsize, teto = Number(process.env.PORTER_DISCO_MAX ?? Infinity), folga = Number(process.env.PORTER_DISCO_LIVRE ?? 3e9);
  if (disco.bavail * disco.bsize < folga || usado > teto) { console.log('DISCO CHEIO'); throw new Recusa('The server has no room for new projects right now. Projects already started still work. Try again later.'); }
}
// O codigo e a unica chave do projeto, por isso nao pode ser facil de adivinhar.
const codigoNovo = (mod) => `${mod}-${Array.from({ length: 10 }, () => LETRAS[randomInt(LETRAS.length)]).join('')}`;

/** Comeca do projeto feito a mao, se houver, ou do que o gerador monta a partir do link ou nome. */
export async function criar(pedido) {
  temEspaco();
  const feito = mods().find((m) => m === pedido.trim().replace(/^.*modrinth\.com\/(?:mod|project)\//i, '').replace(/[/?#].*$/, '').toLowerCase().replace(/\s+/g, '-'));
  const { slug: mod, alvo } = feito ? { slug: feito, alvo: path.join(MODELOS, feito) } : await (await import('./gerador.mjs')).gera(pedido);
  const codigo = codigoNovo(mod);
  fs.cpSync(alvo, path.join(DADOS, codigo), { recursive: true });
  fs.writeFileSync(path.join(DADOS, codigo, '.modelo'), path.relative(feito ? MODELOS : DADOS, alvo));
  return codigo;
}

const IAS = '.ias.json';
/** Quais IAs escreveram neste projeto: [{ app, certo, model, files }]. O modelo e o que a propria IA diz. */
export const ias = (raiz) => { try { return JSON.parse(fs.readFileSync(path.join(raiz, IAS), 'utf8')); } catch { return []; } };
export function anotaIa(raiz, app, modelo, files) {
  const model = String(modelo ?? '').replace(/[^\x20-\x7e]/g, '').replace(/ +/g, ' ').trim().slice(0, 60), nome = app?.nome ?? '', certo = Boolean(app?.certo);
  const lista = ias(raiz), minha = lista.find((x) => x.app === nome && x.certo === certo && x.model === model);
  if (minha) minha.files += files; else if (lista.length < 20) lista.push({ app: nome, certo, model, files });
  fs.writeFileSync(path.join(raiz, IAS), JSON.stringify(lista));
}

/** Uma copia de um port enviado, para outra pessoa continuar. O projeto de quem enviou nao muda. */
export function copiar({ dir, project, mod }) {
  temEspaco();
  const novo = codigoNovo(mod), alvo = path.join(DADOS, novo), velho = path.join(DADOS, project, '.modelo');
  for (const n of listar(dir)) if (n !== 'submission.json') { fs.mkdirSync(path.dirname(path.join(alvo, n)), { recursive: true }); fs.copyFileSync(path.join(dir, n), path.join(alvo, n)); }
  if (fs.existsSync(velho)) fs.copyFileSync(velho, path.join(alvo, '.modelo'));
  fs.writeFileSync(path.join(alvo, '.base'), path.basename(dir));
  return novo;
}
/** O envio que este projeto continua, ou null. */
export const base = (raiz) => { try { return fs.readFileSync(path.join(raiz, '.base'), 'utf8'); } catch { return null; } };

/** O projeto inicial de onde este saiu, ou null se nao existe mais. */
export function modelo(raiz) {
  const p = path.join(raiz, '.modelo'), m = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : path.basename(raiz).slice(0, -11);
  return [path.join(MODELOS, m), path.join(DADOS, m)].find((x) => fs.existsSync(x)) ?? null;
}

// O unico codigo de um port que mexe em arquivos: e nosso, so alcanca a pasta do proprio mod e ninguem pode mudar.
const ARQUIVOS = path.join(import.meta.dirname, 'arquivos');
export const DO_PORTER = 'src/saved_files.rs';
/** Poe (ou atualiza) o salvamento de arquivos no projeto. */
export function poeArquivos(raiz) {
  const id = fs.readFileSync(path.join(raiz, 'sunrise-mod.toml'), 'utf8').match(/^id = "([a-z][a-z0-9_-]*)"/m)?.[1];
  if (!id) return;
  for (const [de, para] of [['saved_files.rs', DO_PORTER], ['FILES.md', 'docs/FILES.md']]) {
    fs.mkdirSync(path.dirname(path.join(raiz, para)), { recursive: true });
    fs.writeFileSync(path.join(raiz, para), fs.readFileSync(path.join(ARQUIVOS, de), 'utf8').replace('@MOD_ID@', id));
  }
}

export function listar(raiz, sub = '') {
  return fs.readdirSync(path.join(raiz, sub), { withFileTypes: true }).flatMap((d) => {
    const nome = sub ? `${sub}/${d.name}` : d.name;
    if (d.name.startsWith('.') || d.name === 'target' || d.name === 'Cargo.lock') return [];
    return d.isDirectory() ? listar(raiz, nome) : [nome];
  });
}

// Pelo conteudo, nao pelo nome: qualquer tipo que for texto a IA pode ler.
const ehTexto = (b) => { if (b.includes(0)) return false; try { new TextDecoder('utf-8', { fatal: true }).decode(b); return true; } catch { return false; } };
/** A imagem para a IA ver, ou null. Muito grande faria o aplicativo recusar a conversa inteira. */
export function imagem(raiz, nome) {
  if (!/\.png$/i.test(nome)) return null;
  const b = fs.readFileSync(path.join(raiz, nome));
  if (b.length < 32 || b.length > 700_000 || b.readUInt32BE(0) !== 0x89504e47) return null;
  return Math.max(b.readUInt32BE(16), b.readUInt32BE(20)) <= 1500 ? b.toString('base64') : null;
}
/** O que mostrar no lugar de um arquivo que nao e texto. */
export function resumo(raiz, nome) {
  if (/\.(?:md|rs|toml|java|json)$/i.test(nome)) return null;
  const b = fs.readFileSync(path.join(raiz, nome));
  if (ehTexto(b)) return null;
  return /\.png$/i.test(nome) && b.length > 24 ? `image, ${b.readUInt32BE(16)}x${b.readUInt32BE(20)}` : `${b.length} bytes`;
}

export const ler = (raiz, nome) => {
  if (!listar(raiz).includes(nome)) throw new Recusa(`There is no file ${nome}.`);
  return fs.readFileSync(path.join(raiz, nome), 'utf8');
};

// Compilar ja pode ler arquivos do servidor (include_str!, env!, #[path]), entao isso nem e salvo.
// A palavra e recusada em qualquer lugar: `use std::include_str as x` ou uma macro escondem a chamada.
const MAX_LADO = 1024;
/** Os bytes de um PNG pequeno escrito em base64, ou o motivo de nao servir. Uma IA erra letras num texto longo: por isso confere tudo. */
export function png(texto) {
  const t = texto.replace(/^data:image\/png;base64,/, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(t)) return 'the content of a .png must be the image in base64';
  const b = Buffer.from(t, 'base64');
  if (b.length < 57 || b.toString('hex', 0, 8) !== '89504e470d0a1a0a') return 'this is not a PNG image';
  const dados = [], cor = b[25], bits = b[24], w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  let i = 8, fim = false;
  for (let n = 0; i + 12 <= b.length && !fim; n++) {
    const tam = b.readUInt32BE(i), tipo = b.toString('latin1', i + 4, i + 8);
    if (i + 12 + tam > b.length || (n === 0) !== (tipo === 'IHDR') || (tipo === 'IHDR' && tam !== 13)) return 'the image is damaged or cut';
    if (crc32(b.subarray(i + 4, i + 8 + tam)) !== b.readUInt32BE(i + 8 + tam)) return 'the image is damaged: some letters of the base64 are wrong';
    if (tipo === 'IDAT') dados.push(b.subarray(i + 8, i + 8 + tam));
    fim = tipo === 'IEND'; i += 12 + tam;
  }
  if (!fim || i !== b.length || !dados.length) return 'the image is damaged or cut';
  if (!w || !h || w > MAX_LADO || h > MAX_LADO) return `the image is ${w}x${h}; the most is ${MAX_LADO}x${MAX_LADO}`;
  const canais = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[cor];
  // Nos outros formatos de PNG a conta do tamanho e diferente; a soma de cada pedaco ja foi conferida.
  if (!canais || bits !== 8 || b[28]) return b;
  try { if (inflateSync(Buffer.concat(dados), { maxOutputLength: 5_000_000 }).length !== h * (1 + w * canais)) return 'the image is damaged'; } catch { return 'the image is damaged'; }
  return b;
}
const PROIBIDO = [
  [/\b(?:include|include_str|include_bytes)\b/, 'include!, include_str! and include_bytes!'],
  [/\b(?:env|option_env)\b/, 'env! and std::env'],
  // Um comentario no meio (path/**/=) tambem conta: sem isso, um erro de compilacao mostrava arquivos do servidor.
  [/\bpath\s*(?:=|\/[*\/])/, '#[path = ...]'],
  [/\bmacro_rules\b/, 'macro_rules!'],
  [/\b(?:unsafe|extern|asm|global_asm|naked_asm)\b/, 'unsafe, extern and asm!'],
  [/\b(?:fs|net|process|os)\s*(?:::|\/[*\/])|\bstd\s*::\s*\{[^;]*\b(?:fs|net|process|os)\b/, 'std::fs, std::net, std::process and std::os'],
];

export function salvar(raiz, arquivos, apagar = []) {
  const ruins = [], ha = listar(raiz), imagens = new Map();
  for (const n of apagar) {
    if (!PODE_APAGAR.test(n)) ruins.push(`${n}: only files in assets/ or data/ can be deleted.`);
    else if (!ha.includes(n)) ruins.push(`${n}: there is no such file.`);
    else if (arquivos.some((a) => a.path === n)) ruins.push(`${n}: is both saved and deleted.`);
  }
  for (const { path: caminho, content: conteudo, base64 } of arquivos) {
    const recurso = /^(?:assets|data)\//.test(caminho), max = recurso ? MAX_RECURSO : MAX_ARQUIVO;
    if (!PODE_ESCREVER.test(caminho)) ruins.push(`${caminho}: files of any type can be saved in assets/<name>/ or data/<name>/ (the game only reads names with small letters, digits, _, - and .), and also PROGRESS.md, .rs files in src/ and the capabilities, description and side lines of sunrise-mod.toml.`);
    else if (caminho.endsWith('.png')) { const b = png(conteudo); if (typeof b === 'string') ruins.push(`${caminho}: ${b}.`); else imagens.set(caminho, b); }
    else if (base64) { const t = conteudo.replace(/\s+/g, ''); if (!recurso) ruins.push(`${caminho}: "base64" is only for files in assets/ or data/.`); else if (!/^[A-Za-z0-9+/]*={0,2}$/.test(t)) ruins.push(`${caminho}: the content is not base64.`); else imagens.set(caminho, Buffer.from(t, 'base64')); }
    if (caminho === 'sunrise-mod.toml' && semLivres(conteudo) !== semLivres(ler(raiz, caminho))) ruins.push('sunrise-mod.toml: only the capabilities, description and side lines can change (side is "client", "server" or "both").');
    if (caminho === DO_PORTER) ruins.push(`${caminho}: this file is part of the porter and cannot change. docs/FILES.md says how to use it.`);
    if (Buffer.byteLength(conteudo) > max) ruins.push(`${caminho}: is over ${max / 1000} KB.`);
    if (caminho.endsWith('.rs')) for (const [regra, nome] of PROIBIDO) if (regra.test(conteudo)) ruins.push(`${caminho}: cannot use ${nome} (not even in a comment). ${nome.startsWith('std::fs') ? 'To save files, use src/saved_files.rs: read docs/FILES.md.' : 'A mod does not need it.'}`);
  }
  if (new Set([...ha, ...arquivos.map((a) => a.path)].filter((n) => n.startsWith('src/'))).size > MAX_ARQUIVOS) ruins.push(`src/ is over ${MAX_ARQUIVOS} files.`);
  if (ruins.length) throw new Recusa(`Nothing was saved.\n${ruins.join('\n')}`);
  const copia = path.join(raiz, '.historico', new Date().toISOString().replace(/[:.]/g, '-'));
  for (const { path: caminho, content: conteudo } of arquivos) {
    const alvo = path.join(raiz, caminho);
    if (fs.existsSync(alvo)) fs.cpSync(alvo, path.join(copia, caminho));
    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    fs.writeFileSync(alvo, imagens.get(caminho) ?? conteudo);
  }
  for (const n of apagar) { const alvo = path.join(raiz, n); fs.cpSync(alvo, path.join(copia, n)); fs.rmSync(alvo); }
}
