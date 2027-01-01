// Faz um projeto a partir de um mod do Modrinth: confere a licenca, usa o Hopper (MIT) para o
// esqueleto e o Vineflower para trazer o codigo original. O que vem do mod e so lido, nunca executado.
import { tiraDoJogo } from './cerca.mjs';
import { bichos } from './mobs.mjs';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { LINUX, OPT, caixa } from './caixa.mjs';
import { LINK, LINK_CF, busca, doCurseforge, escreve, ganchos, lado, repoDe, lerJar, repositorio, versaoCf } from './github.mjs';
import { DADOS, DEMOROU, Recusa, emTempo, poeArquivos } from './projeto.mjs';

const RAIZ = path.join(import.meta.dirname, '..');
export const HOPPER = process.env.PORTER_HOPPER ?? (LINUX ? path.join(OPT, 'hopper/hopper') : path.join(RAIZ, 'hopper/cli/hopper/hopper.exe'));
const VINEFLOWER = process.env.PORTER_VINEFLOWER ?? (LINUX ? path.join(OPT, 'vineflower/vineflower.jar') : path.join(RAIZ, 'dl/vineflower/vineflower.jar'));
// Aumentar quando o projeto inicial mudar: os guardados da versao antiga deixam de ser usados.
const VERSAO = 'g9';
const JOGO = '26.3', MAX_JAR = 20e6, MAX_JAVA = 800_000;
// Bibliotecas que o mod traz copiadas dentro do proprio pacote (no JEI sao 2 de cada 3 classes): nao sao codigo dele.
const EMBUTIDA = '(modshade|shaded|relocated|repackaged)';
const SLUG = /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,63}$/;

function roda(cmd, args, cwd, prazo, { pasta, rede = false } = {}) {
  return new Promise((ok) => {
    let s = '';
    const env = Object.fromEntries(['SystemRoot', 'SystemDrive', 'windir', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'PATH', 'HOME'].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
    // Na caixa so aparece a pasta temporaria deste mod.
    if (LINUX) [cmd, args] = caixa(cmd, args, { cwd, rede, escreve: { [pasta]: pasta } });
    const p = spawn(cmd, args, { cwd: LINUX ? '/' : cwd, env, windowsHide: true, timeout: prazo, killSignal: 'SIGKILL', stdio: ['ignore', 'pipe', 'pipe'] });
    const soma = (d) => { if (s.length < 400_000) s += d; };
    p.stdout.on('data', soma); p.stderr.on('data', soma);
    p.on('error', (e) => ok({ codigo: -1, s: String(e) }));
    p.on('close', (codigo) => ok({ codigo, s }));
  });
}
async function modrinth(caminho) {
  const r = await fetch(`https://api.modrinth.com/v2/${caminho}`, { headers: { 'user-agent': 'starling-porter' }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (r?.status === 404) return null;
  if (!r?.ok) throw new Recusa('Modrinth did not answer. Try again in a minute.');
  return r.json();
}

const slugDe = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'mod';
const deGithub = (g) => ({ slug: slugDe(g.titulo), title: g.titulo, gh: g });
// Quem olha se o mod ja existe e quem monta perguntam o mesmo em seguida, e o GitHub limita as perguntas por hora.
const achados = new Map();
async function achaFora(chave, f) {
  const g = achados.get(chave);
  if (g && Date.now() - g.quando < 3_600_000) return g.p;
  const p = deGithub(await f());
  if (achados.size > 500) achados.clear();
  achados.set(chave, { p, quando: Date.now() });
  return p;
}

/** Acha o mod pelo link, pelo slug ou pelo nome. */
export async function acha(pedido) {
  const cf = pedido.trim().match(LINK_CF)?.[1]?.toLowerCase(), gh = pedido.trim().match(LINK);
  if (cf) return achaFora(`cf ${cf}`, () => doCurseforge(cf));
  if (gh) return achaFora(`gh ${gh[1]}/${gh[2]}`.toLowerCase(), () => repositorio(`${gh[1]}/${gh[2]}`));
  const texto = pedido.trim(), link = texto.match(/modrinth\.com\/(?:mod|project)\/([\w-]+)/i)?.[1];
  if (!link && /^https?:|\.com\b/i.test(texto)) throw new Recusa('Only Modrinth, CurseForge and GitHub links work: the page of the mod itself, or its repository.');
  const slug = link ?? texto.toLowerCase().replace(/['’]/g, '').replace(/[\s_]+/g, '-');
  const p = SLUG.test(slug) ? await modrinth(`project/${slug}`) : null;
  if (p?.project_type === 'mod') return p;
  if (link) throw new Recusa('This link is not a mod on Modrinth.');
  const { hits } = await modrinth(`search?limit=5&query=${encodeURIComponent(texto.slice(0, 80))}&facets=${encodeURIComponent('[["project_type:mod"]]')}`);
  const igual = hits.find((h) => h.title.toLowerCase() === texto.toLowerCase());
  if (igual) return modrinth(`project/${igual.slug}`);
  throw new Recusa(hits.length ? `No mod has exactly this name. Ask the user which one it is, then pass its slug:\n${hits.map((h) => `${h.slug} (${h.title} by ${h.author})`).join('\n')}` : 'No mod with this name was found on Modrinth. If the mod is only on CurseForge, ask the user for its CurseForge link, or for the GitHub link of its code.');
}

async function versao(slug) {
  const todas = (await modrinth(`project/${slug}/version?include_changelog=false`)).filter((v) => v.loaders.some((l) => ['fabric', 'neoforge'].includes(l)));
  const nota = (v) => (v.game_versions.includes(JOGO) ? 4 : v.game_versions.some((g) => g.startsWith('2')) ? 2 : 0) + (v.loaders.includes('fabric') ? 1 : 0);
  // Antes da 26.1 o jogo tinha os nomes embaralhados e o codigo de um mod Fabric sai ilegivel. O NeoForge ja usava os nomes de verdade.
  const serve = (x) => x.game_versions.some((g) => /^(2[6-9]|[3-9]\d)\./.test(g)) || (x.loaders.includes('neoforge') && x.game_versions.some((g) => /^1\.21(\.\d+)?$/.test(g)));
  const v = todas.filter(serve).sort((a, b) => nota(b) - nota(a) || b.date_published.localeCompare(a.date_published))[0];
  if (!v) throw new Recusa('This mod has no Fabric file for Minecraft 26.1 or newer and no NeoForge file for 1.21 or newer, and other ones cannot be read yet.');
  return v;
}

const texto = (raiz, n) => fs.readFileSync(path.join(raiz, n), 'utf8').replaceAll('\r', '');
const fazendo = new Map();
// Ler um mod gasta uns 700 MB: dois por vez, os outros esperam.
const espera = [];
let livres = Number(process.env.PORTER_GERA ?? 2);
async function naVez(f) {
  if (livres > 0) livres--;
  else if (espera.length >= 20) throw new Recusa('The server is busy right now. Try again in a minute.');
  else await new Promise((ok) => espera.push(ok));
  try { return await f(); } finally { const outro = espera.shift(); if (outro) outro(); else livres++; }
}
/** Devolve a pasta do projeto inicial, feita uma vez por versao do mod. */
export async function gera(pedido) {
  const p = await acha(pedido), slug = p.slug.toLowerCase().replaceAll('_', '-');
  // A licenca escrita no Modrinth muitas vezes esta errada ou velha. A que vale e a do repositorio que o autor aponta la.
  const repo = p.gh ? null : repoDe(p.source_url), fechada = /LicenseRef|(?:^|-)N[CD](?:-|$)/i.test(p.license?.id ?? '');
  let v = null, g = p.gh ?? null;
  if (!g && !(fechada && repo)) v = await versao(p.slug).catch((e) => { if (!repo || !(e instanceof Recusa) || fechada) throw e; });
  if (!g && !v) g = { repo, titulo: p.title, descricao: p.description, autor: repo.split('/')[0], fechada, pagina: `https://modrinth.com/mod/${p.slug}` };
  const alvo = path.join(DADOS, 'gerados', `${slug}-${v ? v.id : `gh${new Date().toISOString().slice(0, 10).replaceAll('-', '')}`}-${VERSAO}`);
  if (!fs.existsSync(alvo)) {
    if (!fazendo.has(alvo)) {
      const obra = naVez(() => (v ? monta(p, v, alvo) : g.cf ? montaCurseforge(p, g, alvo) : montaGithub(p, g, alvo)));
      fazendo.set(alvo, obra);
      // Uma falha fica guardada um pouco: quem estava esperando em outra chamada recebe o motivo em vez de recomecar.
      obra.then(() => fazendo.delete(alvo), () => setTimeout(() => fazendo.delete(alvo), 45_000).unref());
    }
    if (await emTempo(fazendo.get(alvo)) === DEMOROU) throw new Recusa('STILL READING the mod. Nothing is wrong: call open_project again now with the same "mod" to keep waiting.');
  }
  return { slug, alvo };
}

// O codigo do autor e melhor que o decompilado, entao ele vem primeiro. Sem ele, o arquivo do CurseForge, como no Modrinth.
async function montaCurseforge(p, g, alvo) {
  if (g.repo) try { return await montaGithub(p, g, alvo); } catch (e) { if (!e.semServir) throw e; }
  const v = await versaoCf(g.cf), f = v.files[0];
  if (f.size > MAX_JAR) throw new Recusa('This mod file is too big to port here.');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'porter-gera-')), proj = path.join(tmp, 'projeto'), de = path.join(tmp, 'java');
  try {
    const r = await fetch(f.url, { signal: AbortSignal.timeout(40_000) }).catch(() => null);
    if (!r?.ok) throw new Recusa('The mod could not be downloaded from CurseForge. Try again in a minute.');
    const b = Buffer.from(await r.arrayBuffer());
    if (f.sha1 && createHash('sha1').update(b).digest('hex') !== f.sha1) throw new Recusa('The downloaded mod does not match CurseForge. Try again.');
    const x = lerJar(b);
    if (!x.licenca.spdx) throw new Recusa(x.licenca.motivo);
    fs.writeFileSync(path.join(tmp, 'mod.jar'), b);
    const fontes = fontesDe(tmp, await decompila(tmp), p.slug), nome = x.nome || p.title;
    escreve(proj, g, { ...x, nome, descricao: x.descricao || g.descricao, java: fontes.map((n) => [n.replaceAll('\\', '/'), fs.readFileSync(path.join(de, n))]) });
    const fora = recursos(de, proj), h = await roda(HOPPER, ['convert', path.join(proj, 'original')], path.dirname(HOPPER), 60_000, { pasta: tmp });
    if (h.codigo) console.log(`hopper convert falhou em ${p.slug}: ${h.s.slice(0, 300)}`);
    fs.writeFileSync(path.join(proj, 'PORTING.md'), `# ${nome}\n\n${ganchos(h.codigo ? '' : h.s)}`);
    fs.writeFileSync(path.join(proj, 'README.md'), '');
    await termina(proj, alvo, { ...p, title: nome }, { ...v, de: `the mod's file on CurseForge (${v.version_number}, decompiled; license ${x.licenca.spdx}, as the author wrote inside the file)` }, '', jaresDentro(tmp), fora);
  } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); }
}
const decompila = (tmp) => roda('java', ['-Xmx512m', '-jar', VINEFLOWER, '--log-level=error', '--thread-count=4', `--excluded-classes=.*/${EMBUTIDA}/.*`, path.join(tmp, 'mod.jar'), path.join(tmp, 'java')], tmp, 60_000, { pasta: tmp });
// Um jar pode trazer outros dentro; o codigo deles nao aparece em original/.
function jaresDentro(tmp) {
  const nomes = fs.readFileSync(path.join(tmp, 'mod.jar')).toString('latin1'), dentro = nomes.match(/META-INF\/(?:jars|jarjar)\/[\w.+-]+\.jar/g) ?? [];
  dentro.push(...(nomes.match(new RegExp(`[\\w/]+/${EMBUTIDA}/(?=[\\w/$-]+\\.class)`, 'g')) ?? []).map((n) => `/${n.slice(0, -1).replaceAll('/', '.')}`));
  return [...new Set(dentro.map((n) => n.split('/').at(-1)))];
}

async function monta(p, v, alvo) {
  const f = v.files.find((x) => x.primary) ?? v.files[0], jogo = v.game_versions.includes(JOGO) ? JOGO : v.game_versions.filter((g) => /^\d+\.\d+(\.\d+)?$/.test(g)).at(-1);
  if (!f || f.size > MAX_JAR) throw new Recusa('This mod file is too big to port here.');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'porter-gera-'));
  try {
    const baixa = async () => {
      const r = await fetch(f.url, { signal: AbortSignal.timeout(40_000) }).catch(() => null);
      if (!r?.ok) throw new Recusa('The mod could not be downloaded from Modrinth. Try again in a minute.');
      const b = Buffer.from(await r.arrayBuffer());
      if (createHash('sha512').update(b).digest('hex') !== f.hashes.sha512) throw new Recusa('The downloaded mod does not match Modrinth. Try again.');
      fs.writeFileSync(path.join(tmp, 'mod.jar'), b);
    };
    // Pelo nome o Hopper escolhe o arquivo Fabric, ilegivel antes da 26.1: num mod mais velho ele recebe o arquivo NeoForge que escolhemos.
    const velho = !v.game_versions.some((g) => g.startsWith('2')), jar = path.join(tmp, 'mod.jar');
    const esqueleto = (alvo) => roda(HOPPER, ['port', alvo, '--target', 'sunrise', ...(velho ? [] : ['--game', jogo]), '--out', path.join(tmp, 'projeto')], path.dirname(HOPPER), 60_000, { pasta: tmp, rede: true });
    const traz = baixa();
    const [d, h] = await Promise.all([traz.then(() => decompila(tmp)), velho ? traz.then(() => esqueleto(jar)) : esqueleto(p.slug)]);
    const proj = path.join(tmp, 'projeto');
    if (h.codigo || !fs.existsSync(path.join(proj, 'sunrise-mod.toml'))) {
      console.log(`hopper recusou ${p.slug}: ${h.s.slice(0, 600)}`);
      if (/429|rate.?limit/i.test(h.s)) throw new Recusa('Modrinth is busy. Try again in a minute.');
      if (/custom license|can't be ported|All Rights Reserved/i.test(h.s)) throw new Recusa('The license of this mod does not allow sharing a port. Tell the user they need the author\'s permission, or another mod.');
      const lic = h.s.match(/^License: (.*)$/m)?.[1];
      throw new Recusa(lic && !/\(Ok\)/i.test(lic) ? `The license of this mod does not allow sharing a port: ${lic}. Tell the user they need the author's permission, or another mod.` : 'A starter project could not be made for this mod. Tell the user this one does not work yet and suggest trying another.');
    }
    const fontes = fontesDe(tmp, d, p.slug);
    for (const n of fontes) { const d = path.join(proj, 'original', n); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(path.join(tmp, 'java', n), d); }
    const fora = recursos(path.join(tmp, 'java'), proj);
    // O Hopper marca "both" quando o mod nao diz nada. So fica assim se ele tem conteudo ou rede propria.
    const toml = texto(proj, 'sunrise-mod.toml');
    if (lado(new Map(fontes.map((n) => [n, fs.readFileSync(path.join(tmp, 'java', n))]))) === 'client') fs.writeFileSync(path.join(proj, 'sunrise-mod.toml'), toml.replace(/^side = "both"/m, 'side = "client"'));
    await termina(proj, alvo, p, v, h.s, jaresDentro(tmp), fora);
  } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); }
}
const grandeDemais = (total) => new Recusa(`This mod is too big to port here for now (${Math.round(total / 1000)} KB of code; the limit is ${MAX_JAVA / 1000} KB). The mod itself is fine: this is our limit. Tell the user exactly that and suggest a smaller mod; do not offer another big one.`);

/** Os .java que sairam do arquivo, ou a recusa certa. */
function fontesDe(tmp, d, slug) {
  const fontes = fs.existsSync(path.join(tmp, 'java')) ? fs.readdirSync(path.join(tmp, 'java'), { recursive: true }).filter((n) => /\.(?:java|kt)$/.test(n)) : [];
  if (d.codigo || /OutOfMemoryError/.test(d.s)) {
    console.log(`vineflower falhou em ${slug}: codigo ${d.codigo} ${d.s.slice(-300)}`);
    throw new Recusa('Our server ran out of time or memory reading this mod. This is a limit of our server, not a problem with the mod or the link. Tell the user exactly that and suggest a smaller mod for now.');
  }
  if (!fontes.length) throw new Recusa('The code of this mod could not be read, so it cannot be ported here.');
  const total = fontes.reduce((s, n) => s + fs.statSync(path.join(tmp, 'java', n)).size, 0);
  if (total > MAX_JAVA) throw grandeDemais(total);
  return fontes;
}

async function montaGithub(p, g, alvo) {
  // Quem o Modrinth diz ser fechado so passa se o repositorio provar o contrario.
  const x = await busca(g).catch((e) => { throw g.fechada && e instanceof Recusa && !/licen[sc]e|not free|try again/i.test(e.message) ? new Recusa(`The license of this mod on Modrinth does not allow sharing a port, and its GitHub repository could not prove otherwise: ${e.message} Tell the user they need the author's permission, or another mod.`) : e; }), total = [...x.java.values()].reduce((s, b) => s + b.length, 0);
  if (total > MAX_JAVA) throw grandeDemais(total);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'porter-gera-')), proj = path.join(tmp, 'projeto');
  try {
    escreve(proj, g, x);
    for (const [n, b] of x.arquivos) { const a = path.join(tmp, 'arquivos', n); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, b); }
    const fora = recursos(path.join(tmp, 'arquivos'), proj);
    // Aqui o Hopper so le o Java e diz os ganchos; a licenca ja foi conferida no repositorio.
    const h = await roda(HOPPER, ['convert', path.join(proj, 'original')], path.dirname(HOPPER), 60_000, { pasta: tmp });
    if (h.codigo) console.log(`hopper convert falhou em ${g.repo}: ${h.s.slice(0, 300)}`);
    fs.writeFileSync(path.join(proj, 'PORTING.md'), `# ${x.nome}\n\n${ganchos(h.codigo ? '' : h.s)}`);
    fs.writeFileSync(path.join(proj, 'README.md'), '');
    if (x.datagen) fora.push(`${x.datagen} Java files that only generate data/ (the generated files came)`);
    const v = { version_number: x.versao, game_versions: [x.jogo], de: `the author's code on GitHub (https://github.com/${g.repo}, branch ${x.ramo}, commit ${x.sha.slice(0, 10)}, license ${x.licenca.spdx} from its own license file)` };
    await termina(proj, alvo, { ...p, title: x.nome }, v, '', [], fora);
  } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); }
}

/** O que falta igual para os dois caminhos: do projeto cru ao que a pessoa abre. */
async function termina(proj, alvo, p, v, relatorio, dentro, fora) {
  // O mod pode trazer arquivos para outros mods (ex.: o Controlify); a ferramenta exige que esses nomes sejam declarados.
  const toml = texto(proj, 'sunrise-mod.toml'), meu = toml.match(/^id = "([^"]+)"/m)?.[1];
  const nomesDe = ['assets', 'data'].map((x) => path.join(proj, x)).filter((x) => fs.existsSync(x)).flatMap((x) => fs.readdirSync(x));
  const outrosNomes = [...new Set(nomesDe)].filter((n) => ![meu, 'minecraft', 'c', 'neoforge'].includes(n) && /^[a-z0-9_.-]+$/.test(n)).sort();
  if (outrosNomes.length && !/^namespaces/m.test(toml)) fs.writeFileSync(path.join(proj, 'sunrise-mod.toml'), toml.replace(/^capabilities = .*$/m, (l) => `${l}\nnamespaces = ${JSON.stringify(outrosNomes)}`));
  const extra = bichos(proj);
  tiraDoJogo(proj);
  poeArquivos(proj);
  await completa(proj, p, v, relatorio, dentro, fora, extra);
  fs.mkdirSync(path.dirname(alvo), { recursive: true });
  // Copia e renomeia: quem olhar no meio nunca ve um projeto pela metade.
  fs.cpSync(proj, `${alvo}.tmp`, { recursive: true }); fs.renameSync(`${alvo}.tmp`, alvo);
}

/** O Hopper so traz o idioma ingles. Sem as imagens, sons e outros idiomas o port compila, mas nada aparece no jogo. */
function recursos(de, para) {
  let cabe = 15e6;
  // Vai tudo, de qualquer tipo. Os que o jogo usa sempre vem primeiro; se o resto nao couber, fica de fora em vez de barrar o mod.
  const fora = [], extras = [];
  for (const sub of ['assets', 'data'].filter((n) => fs.existsSync(path.join(de, n)))) for (const d of fs.readdirSync(path.join(de, sub), { recursive: true, withFileTypes: true })) {
    if (!d.isFile()) continue;
    const a = path.join(d.parentPath, d.name), b = path.join(para, path.relative(de, a));
    if (!/\.(?:png|json|mcmeta|ogg|wav|fsh|vsh|glsl|txt|ttf|otf|nbt|mcfunction|bbmodel|obj|mtl|properties)$/i.test(d.name)) { extras.push([a, b]); continue; }
    if (fs.existsSync(b)) continue;
    cabe -= fs.statSync(a).size;
    if (cabe < 0) throw new Recusa('The images and sounds of this mod are too big to port here for now (the limit is 15 MB). This is our limit, the mod is fine. Suggest a smaller mod.');
    fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(a, b);
  }
  for (const [a, b] of extras.map((x) => [...x, fs.statSync(x[0]).size]).sort((x, y) => x[2] - y[2])) {
    if (fs.existsSync(b)) continue;
    const tam = fs.statSync(a).size;
    if (tam > cabe) { fora.push(path.relative(de, a).replaceAll('\\', '/')); continue; }
    cabe -= tam; fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(a, b);
  }
  return fora;
}

async function completa(proj, p, v, relatorio, dentro, fora, extra) {
  for (const n of ['AGENTS.md', 'CLAUDE.md']) fs.rmSync(path.join(proj, n), { force: true });
  const { citados } = await import('./consulta.mjs');
  const leia = texto(proj, 'README.md'), porting = texto(proj, 'PORTING.md').replace(/^# .*\n/, ''), lib = texto(proj, 'src/lib.rs');
  const corta = (t) => t.match(/^## (Converted code|Not ported)[\s\S]*/m)?.[0] ?? '';
  fs.writeFileSync(path.join(proj, 'PORTING.md'), `# ${p.title}: how to finish the port

This guide was made automatically from ${v.de ?? 'the mod\'s file'} (version ${v.version_number}, for Minecraft ${v.game_versions.join(', ')}). The port targets Minecraft ${JOGO}. The notes below say where each part goes; they can be incomplete. The truth about what the mod does is the Java code in original/.

## Phases

1. **Plan.** Read original/ and list every feature in PROGRESS.md: what it does, which hook or call it will use, and what has no equivalent. Look up what you are missing with look_up before writing code, and send what Starling does not have to the team with report_missing. If nothing the mod is mainly for can work, stop and ask the user before phase 2.
2. **Logic.** Put the calculations in their own file in src/ that does not use mod_api, with #[test] functions whose expected values come from the Java.
3. **Hooks.** Fill the hooks in src/lib.rs, one feature at a time. Compile after each one.
4. **Check.** Compare with original/ again, feature by feature. Remove every TODO that is done. Write in PROGRESS.md the known differences and a table of what to test in the game and what should happen.

Settings of the original: make them mod settings, which the game saves and shows in its menu (look up "setting"). Anything else it keeps between sessions, such as a config file or data of a world: save it with src/saved_files.rs, read docs/FILES.md.
Mixins on the game's own functions are not available here: use hooks. If a feature has no hook, that is a known difference.

**\`side\` in sunrise-mod.toml.** Check it before you submit, a wrong one stops players from joining servers:
- \`"client"\`: the mod only changes the player's own game (HUD, menus, keys, drawing, sounds). Any server accepts it.
- \`"server"\`: all of it runs on the server side (commands, drops, mob rules) and it adds no block, item or other content, uses no client hook and sends nothing to the player's mod. It also works in single player, and players who join do not need it.
- \`"both"\`: it adds blocks, items, mobs or other content, or its two sides talk to each other. Starling and Sunrise servers then refuse every player who does not have the same mod, and a player who has it cannot join servers without it. Use it only when it is needed.
- A particle type, attribute or entity type of its own (\`register_particle_type\`, \`declare_attribute\`, \`declare_general_entity\`) needs \`"both"\`: with another side the game closes at startup. A mod that only changes what the player sees should use the game's own particles or draw its own.

**Creative tabs.** A tab of the original (CreativeModeTab, FabricItemGroup) is a file, not code: \`data/<mod id>/sunrise/creative_tab/<name>.json\` with \`{ "title": "itemGroup.<mod id>.<name>", "icon": "<mod id>:<item>", "items": ["<mod id>:<item>", "<mod id>:<block>"] }\`. The title is a key of the lang files or plain English text, and the items show in the order of the list. To add items to a tab of the game, use the hook \`build_creative_mode_tab_contents\`.
${extra}${porting}
${corta(leia)}`);
  fs.mkdirSync(path.join(proj, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'docs/API.md'), `# API for this port

Signatures of what the guide mentions. For anything else use look_up; never invent a name. In code the crate is \`mod_api\`. Arguments named \`_\` have no published name.

Hooks take \`&self\` and may run on more than one thread: keep changing state in a \`static STATE: Mutex<State>\` and do not hold the lock while calling something that takes it too. A single-player world runs the client and the server in the same process: check the side.

\`\`\`text
${citados(`${porting}\n${lib}`)}\`\`\`
`);
  fs.writeFileSync(path.join(proj, 'PROGRESS.md'), `# Where we stopped

- **Done:** starter project with empty hooks. It does nothing in the game yet.
- **Next step:** phase 1 of PORTING.md.
${v.de ? `- **Where original/ came from:** ${v.de}.\n` : ''}- **Automatic check of the original:** ${relatorio.match(/Verdict:[\s\S]*?\n(.*)/)?.[1]?.trim() ?? 'not available'}
${dentro.length ? `- **Not in original/:** the code of other libraries packed inside the mod (${dentro.join(', ')}). If a feature depends on it, say so instead of guessing.\n` : ''}${fora.length ? `- **Files of the mod that were not brought over:** ${fora.slice(0, 20).join(', ')}${fora.length > 20 ? ` and ${fora.length - 20} more` : ''}. If a feature needs one, write it down as a known difference and tell the user.\n` : ''}- **Decisions:** none yet.
- **Open errors:** none.
- **Tested in game:** nothing.

| Phase | Status |
|---|---|
| 1. Plan | to do |
| 2. Logic | to do |
| 3. Hooks | to do |
| 4. Check | to do |
`);
}
