// O jogo do celular nao traz o GeckoLib (o de PC traz). No .smod ele vai dentro do mod, como biblioteca propria (MIT).
// O projeto da pessoa nao muda: isto so mexe na copia que vira o .smod.
import * as fs from 'node:fs';
import * as path from 'node:path';

const DELE = '.sunrise/sdk/api/builtin/geckolib', AQUI = 'geckolib';
// Os ganchos que a biblioteca usa. {0}, {1} sao os nomes que o mod deu aos parametros.
const GANCHOS = {
  register: ['r: &mut dyn mod_api::Registrar, c: &mod_api::RegistrationContext', 'let _ = crate::geckolib::runtime(); crate::geckolib::network::register_payloads({0});'],
  component_types: ["c: &mod_api::RegistrationContext, e: &mut mod_api::ComponentTypesEvent<'_>", 'crate::geckolib::mod_hooks().component_types({0}, {1});'],
  add_client_reload_listeners: ["c: &dyn mod_api::ClientReloadListenerContext, e: &mut mod_api::AddClientReloadListenersEvent<'_>", 'crate::geckolib::mod_hooks().add_client_reload_listeners({0}, {1});'],
  default_components_bound: ['c: &dyn mod_api::ReloadContext, e: &mut mod_api::DefaultComponentsBoundEvent', 'crate::geckolib::runtime().refresh_armor_defaults({0});'],
  entity_leave_level: ["h: mod_api::HostSide<'_>, e: &mut mod_api::EntityLeaveLevelEvent<'_>", 'if matches!({0}, mod_api::HostSide::Client(_)) { crate::geckolib::runtime().remove_entity_from_caches(i64::from({1}.entity)); crate::geckolib::runtime().triggers().remove_entity({1}.entity); }'],
  client_level_unload: ["h: &mut dyn mod_api::ClientHost, e: &mut mod_api::ClientLevelUnloadEvent<'_>", 'crate::geckolib::runtime().clear_instance_caches(); crate::geckolib::runtime().triggers().clear();'],
};
const fecha = (t, i, a, b) => { for (let n = 0; i < t.length; i++) { if (t[i] === a) n++; else if (t[i] === b && !--n) return i; } throw new Error(`falta ${b}`); };
// Comentarios e textos viram espacos, para as chaves deles nao contarem.
const limpo = (t) => t.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|r(#*)"[\s\S]*?"\1|"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\\n]|\\[^\n]{1,8})'/g, (x) => x.replace(/[^\n]/g, ' '));
function separa(t) { const r = []; let n = 0, i = 0; for (let k = 0; k <= t.length; k++) { if ('(<['.includes(t[k])) n++; else if (')>]'.includes(t[k]) && t[k - 1] !== '-') n--; else if (k === t.length || (t[k] === ',' && !n)) { if (t.slice(i, k).trim()) r.push(t.slice(i, k).trim()); i = k + 1; } } return r; }
/** Liga os ganchos da biblioteca no `impl Hooks` do mod. null se este arquivo nao tem um. */
export function liga(t) {
  const c = limpo(t), m = /#\[(?:\w+::)?sunrise_mod\][\s\S]*?\bimpl\s+(?:\w+::)*Hooks\s+for\s+\w+\s*(\{)/.exec(c);
  if (!m) return null;
  const abre = m.index + m[0].length - 1, fim = fecha(c, abre, '{', '}'), mexe = [], novos = [];
  for (const [nome, [params, corpo]] of Object.entries(GANCHOS)) {
    const f = new RegExp(`\\bfn\\s+${nome}\\s*\\(`, 'g'); f.lastIndex = abre; const x = f.exec(c);
    if (!x || x.index > fim) { const [a, b] = params.match(/\b\w(?=: )/g); novos.push(`    fn ${nome}(&self, ${params}) { ${corpo.replaceAll('{0}', a).replaceAll('{1}', b)} }`); continue; }
    const p0 = x.index + x[0].length - 1, p1 = fecha(c, p0, '(', ')'), nomes = [], ps = separa(t.slice(p0 + 1, p1)).map((p, i) => { if (!i) return p; const j = p.indexOf(':'), v = p.slice(0, j).replace(/^mut\s+/, '').trim(), n = v === '_' ? `gk${i}` : v; nomes.push(n); return p.startsWith('mut ') ? p : `${n}:${p.slice(j + 1)}`; });
    const ch = c.indexOf('{', p1);
    mexe.push([p0 + 1, p1, ps.join(', ')], [ch + 1, ch + 1, ` ${corpo.replaceAll('{0}', nomes[0]).replaceAll('{1}', nomes[1])}`]);
  }
  mexe.push([fim, fim, `${novos.join('\n')}\n`]);
  for (const [a, b, x] of mexe.sort((p, q) => q[0] - p[0])) t = t.slice(0, a) + x + t.slice(b);
  return `#![allow(unused_variables)]\n${t}`;
}
const listar = (d) => fs.readdirSync(d, { recursive: true }).filter((n) => n.endsWith('.rs'));
const troca = (arq, ...pares) => { let t = fs.readFileSync(arq, 'utf8'); for (const [de, para] of pares) { const n = t.replace(de, para); if (n === t) throw new Error(`${path.basename(arq)}: nao achei ${de}`); t = n; } fs.writeFileSync(arq, t); };
// As bibliotecas dela, com as mesmas partes ligadas. Uma que o mod ja usa fica como esta no mod.
const USA = { glam: 'glam = "0.30"', log: 'log = "0.4"', serde: 'serde = { version = "1", features = ["derive"] }', serde_json: 'serde_json = "1"' };
/** Poe a biblioteca dentro da copia em `obra`, se o mod a usa. Vira uma pasta do codigo do mod: o empacotador nao aceita uma biblioteca separada que use o jogo. */
export function embute(obra) {
  const cargo = path.join(obra, 'Cargo.toml'), toml = path.join(obra, 'sunrise-mod.toml'), src = path.join(obra, 'src'), de = path.join(obra, DELE);
  const linha = /^geckolib\s*=.*builtin\/geckolib.*\r?\n/m;
  if (!linha.test(fs.readFileSync(cargo, 'utf8'))) return false;
  const id = fs.readFileSync(toml, 'utf8').match(/^id\s*=\s*"([a-z0-9_]+)"/m)[1], la = path.join(src, AQUI);
  for (const n of listar(src)) { const a = path.join(src, n); fs.writeFileSync(a, fs.readFileSync(a, 'utf8').replace(/(?<![\w:])(?:::)?geckolib::/g, 'crate::geckolib::')); }
  fs.cpSync(path.join(de, 'src'), la, { recursive: true }); fs.renameSync(path.join(la, 'lib.rs'), path.join(la, 'mod.rs')); fs.copyFileSync(path.join(de, 'LICENSE'), path.join(la, 'LICENSE'));
  // Cada mod leva a sua copia: com o mesmo nome no jogo, o segundo mod ficaria sem os modelos.
  for (const n of listar(la)) {
    const a = path.join(la, n), t = fs.readFileSync(a, 'utf8').replaceAll('\r\n', '\n');
    fs.writeFileSync(a, t.replace(/\bcrate::/g, 'crate::geckolib::').replace(/"geckolib:(?=[a-z_]+")/g, `"${id}:geckolib_`).replace('#[mod_api::sunrise_mod]\nimpl mod_api::Hooks for GeckoLibMod', 'impl GeckoLibMod').replace(/^    fn (component_types|add_client_reload_listeners)\(/gm, '    pub fn $1(').replace('Box<dyn mod_api::Hooks>', 'GeckoLibMod').replace('Box::new(GeckoLibMod)', 'GeckoLibMod').replace(/^pub const MANIFEST_TOML.*\n/m, '').replace(/\n#\[cfg\(test\)\]\nmod tests \{[\s\S]*$/, '\n'));
  }
  troca(cargo, [linha, ''], [/^\[dependencies\]\r?\n/m, `[dependencies]\n${Object.entries(USA).filter(([k]) => !new RegExp(`^${k}\\s*=`, 'm').test(fs.readFileSync(cargo, 'utf8'))).map(([, v]) => `${v}\n`).join('')}`]);
  troca(toml, [/^geckolib\s*=.*\r?\n/m, '']);
  const lib = path.join(src, 'lib.rs'), t = liga(fs.readFileSync(lib, 'utf8'));
  if (!t) throw new Error('src/lib.rs sem impl Hooks');
  fs.writeFileSync(lib, `${t}\n#[allow(dead_code, unused_imports, clippy::all)]\nmod geckolib;\n`);
  return true;
}
