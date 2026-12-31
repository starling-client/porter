// A nossa biblioteca: ports enviados esperam aqui a analise. Nada daqui vai para a loja sozinho.
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { compilar, separa } from './compila.mjs';
import { semEfeito } from './pedidos.mjs';
import { igual, username, trocaUsername, valida } from './pessoas.mjs';
import { DADOS, DO_PORTER, Recusa, base, ias, ler, listar, modelo as inicial, pasta } from './projeto.mjs';

export const BIBLIOTECA = process.env.PORTER_BIBLIOTECA ?? path.join(DADOS, 'library');
const FICHA = 'submission.json';

export const envios = () => (fs.existsSync(BIBLIOTECA) ? fs.readdirSync(BIBLIOTECA) : [])
  .filter((d) => fs.existsSync(path.join(BIBLIOTECA, d, FICHA)))
  .map((d) => ({ dir: path.join(BIBLIOTECA, d), ...JSON.parse(fs.readFileSync(path.join(BIBLIOTECA, d, FICHA), 'utf8')) }))
  .sort((a, b) => a.sent_at.localeCompare(b.sent_at));

export const gravaFicha = (dir, ficha) => fs.writeFileSync(path.join(dir, FICHA), `${JSON.stringify(ficha, null, 2)}\n`);

// Quem fez os ports que este continua, do primeiro ao ultimo. Anonimo nao aparece ao lado de um nome.
export function antes(ficha, todos = envios()) {
  const nomes = [], visto = new Set();
  for (let b = ficha.based_on; b && !visto.has(b);) { visto.add(b); const e = todos.find((x) => path.basename(x.dir) === b); if (!e) break; if (e.author !== 'Anonymous' && e.author !== ficha.author && !nomes.includes(e.author)) nomes.unshift(e.author); b = e.based_on; }
  return nomes;
}
const creditos = (ficha, todos) => { const n = antes(ficha, todos); return n.length && ficha.author === 'Anonymous' ? n : [...n, ficha.author]; };
const diz = (ficha) => { const n = antes(ficha); return `credited to ${ficha.author}${n.length ? `, next to ${n.join(' and ')}, who made the port it continues` : ''}`; };

/** Uma linha para a IA contar a pessoa, ou nada se o projeto nunca foi enviado. */
export function situacao(codigo) {
  const e = envios().filter((x) => x.project === codigo).at(-1);
  if (!e) return '';
  return `${diz(e)}; ` + ({ waiting: 'waiting for review', approved: `code review passed, waiting for the in-game test${e.comment ? `. Small fixes the team asks for (tell the user, make them and submit again): ${e.comment}` : ''}`, held: `needs changes: ${e.comment || e.review?.for_author || ''}`, accepted: 'approved by a reviewer, waiting to be published in the store' }[e.status] ?? e.status);
}

/** Regras fixas, que nao dependem da opiniao de nenhuma IA. */
function problemas(raiz) {
  const modelo = inicial(raiz), ruins = [];
  if (!modelo) return ['The starter project of this port was not found on the server.'];
  if (listar(modelo).filter((n) => n.endsWith('.rs')).every((n) => listar(raiz).includes(n) && ler(raiz, n) === ler(modelo, n))) return ['The port is still the empty starter project.'];
  if (semEfeito(raiz)) return ['This port only creates settings: no hook uses them, so it would do nothing in the game. Connect the features to hooks. If Starling has no hook for any of them, send the list with report_missing and tell the user this mod cannot work in Starling yet. The project stays saved.'];
  const de = base(raiz) && path.join(BIBLIOTECA, base(raiz)), conta = (d) => listar(d).filter((n) => !['PROGRESS.md', 'submission.json', 'sunrise-mod.toml', DO_PORTER, 'docs/FILES.md'].includes(n));
  if (de && fs.existsSync(de) && conta(raiz).length === conta(de).length && conta(raiz).every((n) => fs.existsSync(path.join(de, n)) && fs.readFileSync(path.join(raiz, n)).equals(fs.readFileSync(path.join(de, n))))) return ['Nothing changed from the port it continues. Do what was missing first. If nothing is missing, tell the user the existing port is already complete.'];
  for (const nome of listar(modelo).filter((n) => n.endsWith('.rs'))) {
    const linhas = (t) => t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const testes = ler(modelo, nome).split('#[cfg(test)]')[1];
    if (!testes) continue;
    // Pode acrescentar testes a vontade; so nao pode sumir nenhuma linha dos que vieram.
    const tem = new Set(listar(raiz).includes(nome) ? linhas(ler(raiz, nome).split('#[cfg(test)]').slice(1).join('\n')) : []);
    const falta = linhas(testes).filter((l) => !tem.has(l));
    if (falta.length) ruins.push(`${nome}: the original tests were changed or removed. You may add tests, but put these lines back:\n${falta.join('\n')}`);
  }
  for (const nome of listar(raiz).filter((n) => n.endsWith('.rs'))) if (/\bTODO(?: phase|: port| \(Java\))/.test(ler(raiz, nome))) ruins.push(`${nome}: there is still a TODO of the starter project. Do it, or remove it and write the difference in PROGRESS.md.`);
  return ruins;
}

const dono = (raiz) => { try { return fs.readFileSync(path.join(raiz, '.dono'), 'utf8'); } catch { return null; } };
/** O projeto passa a ser da primeira pessoa identificada que mexer nele. */
export function marcaDono(raiz, pessoa) {
  if (!pessoa || dono(raiz)) return;
  fs.writeFileSync(path.join(raiz, '.dono'), pessoa);
  for (const { dir, ...ficha } of envios()) if (ficha.project === path.basename(raiz) && !ficha.owner) gravaFicha(dir, { ...ficha, owner: pessoa });
}

function gravaToml(dir, ficha, todos) {
  const toml = path.join(dir, 'sunrise-mod.toml');
  fs.writeFileSync(toml, fs.readFileSync(toml, 'utf8').replace(/^authors = .*$/m, () => `authors = [${creditos(ficha, todos).map((n) => JSON.stringify(n)).join(', ')}]`));
}
// Quem troca de nome ou fica anonimo muda tambem nos ports que continuaram o dele.
const refaz = () => { const todos = envios(); for (const { dir, ...ficha } of todos) if (ficha.based_on) gravaToml(dir, ficha, todos); };
function gravaAutor(dir, ficha, autor) {
  gravaToml(dir, { ...ficha, author: autor });
  // Um nome novo volta para a analise; ficar anonimo nao precisa.
  const status = autor !== 'Anonymous' && ['approved', 'accepted'].includes(ficha.status) && autor !== ficha.author ? 'waiting' : ficha.status;
  gravaFicha(dir, { ...ficha, author: autor, status });
}

export async function enviar({ code, notes }) {
  const raiz = pasta(code), mod = code.slice(0, -11);
  const ruins = problemas(raiz);
  if (ruins.length) throw new Recusa(`Not submitted.\n${ruins.join('\n')}`);
  // As anotacoes mudam depois do envio; so elas nao fazem uma versao nova.
  const marca = () => { const h = createHash('sha256'); for (const n of listar(raiz)) if (n !== 'PROGRESS.md') h.update(`\0${n}\0`).update(fs.readFileSync(path.join(raiz, n))); return h.digest('hex'); };
  const sha = marca(), r = await compilar(raiz, true, true);
  if (marca() !== sha) throw new Recusa('Not submitted: the project changed while it was being checked. Submit again.');
  if (!r.passou || r.testes.some((t) => !t.passou && !t.pulado)) throw new Recusa('Not submitted: the saved project does not compile or a test fails. Call compile, fix it and submit again.');
  const arquivos = listar(raiz), meus = envios().filter((e) => e.project === code);
  if (meus.at(-1)?.sha256 === sha) return `This version was already submitted (${situacao(code)}).`;
  // Uma versao nova mantem o credito escolhido na anterior.
  const quem = dono(raiz), autor = meus.at(-1)?.author ?? username(quem) ?? 'Anonymous', versao = (meus.at(-1)?.version ?? 0) + 1;
  const dir = path.join(BIBLIOTECA, `${code}-v${versao}`);
  // A copia nao muda mais, mesmo que a pessoa continue mexendo no projeto.
  for (const n of arquivos) { fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true }); fs.copyFileSync(path.join(raiz, n), path.join(dir, n)); }
  gravaAutor(dir, { project: code, mod, version: versao, owner: quem, author: autor, notes: notes ?? '', ais: ias(raiz), ...(base(raiz) && { based_on: base(raiz) }), sent_at: new Date().toISOString(), sha256: sha, test: r.smod ? separa(r.smod) : null, status: 'waiting' }, autor);
  for (const { dir: velho, ...ficha } of meus) if (['waiting', 'approved', 'held'].includes(ficha.status)) gravaFicha(velho, { ...ficha, status: 'replaced' });
  return `Submitted as version ${versao}, ${diz(envios().find((e) => e.dir === dir))}. The Starling team will review the code and test it in the game before it can reach the store. ${autor === 'Anonymous' ? 'The user can pick a username for the credit with set_credit, now or later.' : 'The user can change the credit later with set_credit.'}`;
}

export function credito({ code, credit, username: pedido }, pessoa) {
  const raiz = pasta(code);
  marcaDono(raiz, pessoa);
  const quem = dono(raiz), todos = envios(), meus = todos.filter((e) => e.project === code);
  if (quem && quem !== pessoa) throw new Recusa('This project belongs to someone else, so its credit cannot be changed from here.');
  if (!meus.length) throw new Recusa('This port was not submitted yet. Call submit_port first.');
  const aplica = (lista, autor) => { lista.forEach(({ dir, ...ficha }) => gravaAutor(dir, ficha, autor)); refaz(); };
  if (credit === 'anonymous') { aplica(meus, 'Anonymous'); return 'This port is now credited to Anonymous. Other ports did not change.'; }
  const antes = username(pessoa), nome = pedido ? valida(pedido, pessoa) : antes;
  if (!nome) throw new Recusa('This user has no username yet. Ask for one and pass it in "username".');
  // Vale tambem o nome que ja aparece em um port de outra pessoa.
  if (todos.some((e) => igual(e.author) === igual(nome) && (pessoa ? e.owner !== pessoa : e.project !== code))) throw new Recusa(`The username "${nome}" is taken. Ask the user for another one.`);
  if (!pessoa) { aplica(meus, nome); return `This port is now credited to ${nome}.`; }
  if (nome !== antes) { trocaUsername(pessoa, nome); aplica(todos.filter((e) => e.owner === pessoa && antes && e.author === antes), nome); }
  aplica(envios().filter((e) => e.project === code), nome);
  return antes && nome !== antes ? `Username changed from ${antes} to ${nome}, here and in every port of this user credited to ${antes}.` : `This port is now credited to ${nome}. The next ports of this user will use the same username.`;
}
