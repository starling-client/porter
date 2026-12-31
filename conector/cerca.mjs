// O Starling recusa arquivos de um mod nas pastas do proprio jogo (minecraft, c, neoforge), fora tags, atlas e data maps
// (check_namespace do Sunrise). Muitos mods Java poem arquivos la: os que so sao lidos pelo nome vao para a pasta do mod,
// os outros saem do port e ficam em original/ para a IA ler.
import * as fs from 'node:fs';
import * as path from 'node:path';

const DO_JOGO = /^(assets|data)\/(minecraft|c|neoforge)\/(.+)$/;
// Fora disto o caminho nem existe para o jogo, nem no Java (assets/icon.png, nomes com maiuscula ou espaco).
const INVALIDO = (n) => !/^(?:assets|data)(?:\/[a-z0-9_.-]+){2,}$/.test(n) || /\/\.{1,2}\//.test(n);
const PELO_NOME = { data: /^(?:loot_table|structure|function|predicate|item_modifier)\//, assets: /^(?:textures|sounds|models|font|shaders)\// };
// Trocar so metade de um shader do jogo (glint.fsh sem glint.vsh) nao troca nada fora da pasta dele, e sozinho o jogo o
// junta com outro par e recusa o mod inteiro.
const SHADER = /^(assets\/([^/]+)\/shaders\/core\/([^/]+))\.(fsh|vsh)$/;
const DO_JOGO_SHADER = new Set('animate_sprite_blit animate_sprite_interpolate blit_depth blit_screen block clouds entity glint gui integrate_depth item lightmap oit_composite oit_depth_bounds_cull panorama particle position position_color position_tex position_tex_color rendertype_beacon_beam rendertype_crumbling rendertype_end_portal rendertype_entity_shadow rendertype_leash rendertype_lightning rendertype_lines rendertype_outline rendertype_water_mask sky stars terrain text world_border'.split(' '));
const semPar = (raiz, n) => { const m = n.match(SHADER); return !!m && !fs.existsSync(path.join(raiz, `${m[1]}.${m[4] === 'fsh' ? 'vsh' : 'fsh'}`)); };
export const AVISO = 'docs/MOVED_FILES.md', GUARDADOS = 'original/minecraft_files';

export function recusado(nome) {
  if (INVALIDO(nome)) return true;
  const m = nome.match(DO_JOGO);
  if (!m) return false;
  const [, topo, dono, resto] = m;
  if (topo === 'data') return !(resto.startsWith('tags/') || /^data_maps\/[^/].*\/[^/]+\.json$/.test(resto) || nome === 'data/neoforge/recipe_priorities.json');
  return !(dono === 'minecraft' && resto.startsWith('atlases/'));
}

const leva = (de, para) => { fs.mkdirSync(path.dirname(para), { recursive: true }); fs.renameSync(de, para); };
// O que ja tem um nome livre vem primeiro, para um arquivo mudado nunca cair em cima de outro.
const anda = (raiz, topo) => { const todos = fs.readdirSync(path.join(raiz, topo), { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => path.relative(raiz, path.join(d.parentPath, d.name)).replaceAll('\\', '/')).sort(), conta = new Map(); for (const n of todos) conta.set(n.toLowerCase(), (conta.get(n.toLowerCase()) ?? 0) + 1); return todos.sort((a, b) => conta.get(a.toLowerCase()) - conta.get(b.toLowerCase())); };
const json = (f) => { try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); return j && typeof j === 'object' && !Array.isArray(j) ? j : null; } catch { return null; } };

/** Tira do caminho o que o jogo recusaria. Devolve o texto do que mudou agora, ou ''. */
export function tiraDoJogo(raiz) {
  const toml = path.join(raiz, 'sunrise-mod.toml'), id = fs.existsSync(toml) && fs.readFileSync(toml, 'utf8').match(/^id = "([a-z0-9_]+)"/m)?.[1];
  if (!id) return '';
  const nomes = ['assets', 'data'].filter((t) => fs.existsSync(path.join(raiz, t))).flatMap((t) => fs.readdirSync(path.join(raiz, t), { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => path.relative(raiz, path.join(d.parentPath, d.name)).replaceAll('\\', '/')));
  // A.java e a.java na mesma pasta (nomes embaralhados): o Windows nao separa os dois, e o empacotador recusa o port todo.
  const vistos = new Set();
  for (const n of fs.existsSync(path.join(raiz, 'original')) ? anda(raiz, 'original') : []) {
    let novo = n;
    for (let i = 2; vistos.has(novo.toLowerCase()); i++) novo = n.replace(/(\.[^./]+)?$/, `_${i}$1`);
    if (novo !== n) leva(path.join(raiz, n), path.join(raiz, novo));
    vistos.add(novo.toLowerCase());
  }
  const movidos = new Map(), guardados = [];
  // Os que uma versao antiga desta conta ja levou sozinhos para a pasta do mod.
  const levou = fs.existsSync(path.join(raiz, AVISO)) && fs.readFileSync(path.join(raiz, AVISO), 'utf8').includes(`assets/minecraft/shaders/core/ -> assets/${id}/shaders/core/`);
  const meias = new Set(nomes.filter((n) => { const m = n.match(SHADER); return m && semPar(raiz, n) && (m[2] === 'minecraft' || (levou && m[2] === id && DO_JOGO_SHADER.has(m[3]))); }));
  for (const n of meias) { leva(path.join(raiz, n), path.join(raiz, GUARDADOS, n)); guardados.push(n); }
  const conta = (de, para) => movidos.set(`${path.posix.dirname(de)}/ -> ${path.posix.dirname(para)}/`, (movidos.get(`${path.posix.dirname(de)}/ -> ${path.posix.dirname(para)}/`) ?? 0) + 1);
  for (const n of nomes.filter((x) => !meias.has(x) && recusado(x))) {
    if (INVALIDO(n)) { leva(path.join(raiz, n), path.join(raiz, GUARDADOS, n)); guardados.push(n); continue; }
    const [, topo, , resto] = n.match(DO_JOGO), aqui = path.join(raiz, n), novo = `${topo}/${id}/${resto}`, la = path.join(raiz, novo);
    // O jogo junta os textos de todas as pastas: os que ja estao na do mod ganham.
    const texto = topo === 'assets' && /^lang\/[^/]+\.json$/.test(resto) ? json(aqui) : null;
    if (texto && (!fs.existsSync(la) || json(la))) {
      const junto = JSON.stringify({ ...texto, ...(fs.existsSync(la) ? json(la) : {}) }, null, 2);
      fs.mkdirSync(path.dirname(la), { recursive: true }); fs.writeFileSync(la, `${junto}\n`); fs.rmSync(aqui); conta(n, novo);
    } else if (PELO_NOME[topo].test(resto) && !fs.existsSync(la)) { leva(aqui, la); conta(n, novo); } else { leva(aqui, path.join(raiz, GUARDADOS, n)); guardados.push(n); }
  }
  if (!movidos.size && !guardados.length) return '';
  const lista = (l) => `${l.slice(0, 40).map((x) => `- ${x}`).join('\n')}${l.length > 40 ? `\n- and ${l.length - 40} more` : ''}`;
  let t = `A mod cannot add files to the game's own folders (minecraft, c, neoforge), except tags and atlases, or files outside assets/<name>/ and data/<name>/ or with capital letters or spaces in the name.\n`;
  if (movidos.size) t += `\nMoved to the mod's own folder:\n${lista([...movidos].map(([k, v]) => `${k} (${v} ${v === 1 ? 'file' : 'files'})`))}\nThe code and the other files must now use the new name: what was minecraft:x/y is ${id}:x/y. If the original used this to replace a file the game already has, moving it does not replace it: use a hook, or write it down as a known difference.\n`;
  if (guardados.length) t += `\nTaken out of the port and kept in ${GUARDADOS}/ for reading:\n${lista(guardados)}\nDo the same thing with a hook or with files in the mod's own folder. If there is no way, write it down as a known difference and tell the user.\n`;
  const aviso = path.join(raiz, AVISO);
  fs.mkdirSync(path.dirname(aviso), { recursive: true });
  fs.writeFileSync(aviso, `${fs.existsSync(aviso) ? `${fs.readFileSync(aviso, 'utf8')}\n` : '# Files that changed place\n\n'}${t}`);
  return t;
}
