// Pagina onde os revisores leem um port, baixam o .smod e aprovam ou devolvem. Nada daqui publica na loja.
import { createHash, randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { antes as feitoAntes, envios, gravaFicha } from './biblioteca.mjs';
import { guardaChave, temChave } from './github.mjs';
import { pedidos } from './pedidos.mjs';
import { DADOS, imagem, listar } from './projeto.mjs';
import { blocoDeUso } from './uso.mjs';

// PORTER_REVISORES=<id do Discord>:<nome>,...  Quem nao esta aqui nao entra.
const ROOTS = new Map((process.env.PORTER_REVISORES ?? '').split(',').filter(Boolean).map((x) => { const i = x.indexOf(':'); return [x.slice(0, i), x.slice(i + 1)]; }).filter(([id, nome]) => id && nome));
const ARQUIVO_EQUIPE = path.join(DADOS, 'reviewers.json');
const estado = () => {
  try { const x = JSON.parse(fs.readFileSync(ARQUIVO_EQUIPE, 'utf8')); return { reviewers: x.reviewers ?? {}, invites: x.invites ?? {} }; }
  catch { return { reviewers: {}, invites: {} }; }
};
const salvaEstado = (x) => { fs.mkdirSync(DADOS, { recursive: true }); fs.writeFileSync(`${ARQUIVO_EQUIPE}.novo`, JSON.stringify(x, null, 2)); fs.renameSync(`${ARQUIVO_EQUIPE}.novo`, ARQUIVO_EQUIPE); };
const revisores = () => {
  const x = estado(), todos = new Map(Object.entries(x.reviewers).filter(([, r]) => r?.active !== false).map(([id, r]) => [id, r]));
  for (const [id, nome] of ROOTS) todos.set(id, { name: nome, parent: null, root: true });
  return todos;
};
const sob = (todos, pessoa, ancestral) => { let p = todos.get(pessoa)?.parent; while (p) { if (p === ancestral) return true; p = todos.get(p)?.parent; } return false; };
const dentro = (todos, alvo, pessoa) => alvo === pessoa || sob(todos, alvo, pessoa);
const sessoes = new Map(), DURA = 12 * 3_600_000;
const resumo = (t) => createHash('sha256').update(t).digest('hex');
const E = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Depois do Discord dizer quem e. false se a pessoa nao revisa. */
export function abreSessao(res, conta, seguro) {
  if (!revisores().has(conta)) return false;
  for (const [k, s] of sessoes) if (s.ate < Date.now()) sessoes.delete(k);
  const t = randomBytes(32).toString('base64url');
  sessoes.set(resumo(t), { conta, ate: Date.now() + DURA });
  res.cookie('porter_review', t, { httpOnly: true, secure: seguro, sameSite: 'lax', maxAge: DURA, path: '/review' });
  return true;
}
const achaSessao = (req) => {
  const t = /(?:^|;\s*)porter_review=([\w-]+)/.exec(req.get('cookie') ?? '')?.[1], s = t && sessoes.get(resumo(t));
  return s && s.ate > Date.now() && revisores().has(s.conta) ? { t, s } : null;
};
const quem = (req) => { const sessao = achaSessao(req); return sessao ? revisores().get(sessao.s.conta)?.name : null; };

export function criaConvite(conta, nome) {
  const todos = revisores(); if (!todos.has(conta) || !nome?.trim()) return null;
  const token = randomBytes(32).toString('base64url'), x = estado();
  x.invites[resumo(token)] = { parent: conta, name: nome.trim().slice(0, 80), expires_at: Date.now() + 7 * 86_400_000 };
  salvaEstado(x); return token;
}
export function aceitaConvite(conta, token) {
  if (typeof token !== 'string' || !/^[\w-]{40,50}$/.test(token)) return false;
  const x = estado(), k = resumo(token), convite = x.invites[k], todos = revisores();
  if (!convite || convite.expires_at < Date.now() || !todos.has(convite.parent)) return false;
  delete x.invites[k];
  if (!todos.has(conta)) x.reviewers[conta] = { name: convite.name, parent: convite.parent, active: true, created_at: new Date().toISOString() };
  salvaEstado(x); return todos.has(conta) || Boolean(x.reviewers[conta]);
}
export function removeRevisor(conta, alvo) {
  const todos = revisores();
  if (!todos.has(conta) || !todos.has(alvo) || ROOTS.has(alvo) || !sob(todos, alvo, conta)) return false;
  const x = estado(), removidos = [...todos.keys()].filter((id) => dentro(todos, id, alvo));
  for (const id of removidos) if (x.reviewers[id]) x.reviewers[id].active = false;
  for (const [k, i] of Object.entries(x.invites)) if (removidos.includes(i.parent)) delete x.invites[k];
  salvaEstado(x); return true;
}
export function equipe(conta) {
  const todos = revisores();
  if (!todos.has(conta)) return { members: [], invites: [] };
  const raiz = ROOTS.has(conta), members = [...todos].filter(([id]) => raiz || dentro(todos, id, conta)).map(([id, r]) => ({ id, ...r }));
  const x = estado(), invites = Object.entries(x.invites).filter(([, i]) => i.expires_at > Date.now() && todos.has(i.parent) && (raiz || dentro(todos, i.parent, conta))).map(([id, i]) => ({ id, ...i }));
  return { members, invites };
}
export function removeConvite(conta, id) {
  const x = estado(), i = x.invites[id], todos = revisores();
  if (!i || !todos.has(conta) || !todos.has(i.parent) || !dentro(todos, i.parent, conta)) return false;
  delete x.invites[id]; salvaEstado(x); return true;
}
export function conviteValido(token) {
  if (typeof token !== 'string' || !/^[\w-]{40,50}$/.test(token)) return false;
  const i = estado().invites[resumo(token)]; return Boolean(i && i.expires_at > Date.now() && revisores().has(i.parent));
}

const T = {
  en: { ped: 'What is missing in Starling', pednota: 'Written by the AI of whoever is porting. Newest first.', pednada: 'No requests yet.', pedmain: 'main part of the mod', cf: 'CurseForge key', cfsim: 'A key is saved. Paste another one to replace it.', cfnao: 'No key yet: CurseForge links do not work.', cfg: 'Save key', cfr: { guardada: 'Key saved.', recusada: 'CurseForge did not accept this key. Nothing changed.', fora: 'CurseForge did not answer. Nothing changed; try again.' }, t: 'Port review', entra: 'Sign in with Discord', sair: 'Log out', so: 'Only reviewers can open this page.', fila: 'To review', feito: 'Written with', semia: 'AI not recorded', diz: 'the AI says it is', semmod: 'model not stated', app: 'unknown app', conf: 'app name not verified', arqs: 'files saved', feitos: 'Done', nada: 'Nothing here right now.', volta: 'All ports', por: 'by', notas: 'Notes from the port', ia: 'Automatic review', teste: 'Test file', como: 'In the launcher open Mods, paste this link in the search box and tap Import .smod. Then start the game, open Mods and tap Compile.', semteste: 'This version has no test file.', codigo: 'Code', cont: 'Continues', cred: 'Credits:', novo: 'changed since the last version', orig: 'Original Java', resto: 'Other files', imgs: 'Images', dec: 'Decision', testei: 'I tested this version in the game', com: 'Comment for the author (required to send back)', ap: 'Approve', dev: 'Send back', falta: 'To approve, tick that you tested it in the game.', faltac: 'To send back, write what has to change.', velho: 'Someone already decided this port, or a newer version arrived.', ajuste: 'small fixes asked', par: { approved: 'AI review: no problem found', held: 'AI review: needs changes' }, pa: 'For the author', bu: 'Problems', jo: 'Test in the game', se: 'Safety', fi: 'Compared with the original', est: { waiting: 'waiting', approved: 'code reviewed, test it in the game', held: 'sent back', accepted: 'approved', replaced: 'replaced by a newer version' }, team: 'Manage reviewers', invite: 'Invite reviewer', name: 'Name to show', create: 'Create invite link', pending: 'Pending invites', members: 'Reviewers', remove: 'Remove branch', root: 'Root reviewer', invalid: 'That invite is invalid, expired, or has already been used.', made: 'Invite link (share it with the reviewer)', back: 'Back to review', cancel: 'Cancel invite' },
  pt: { ped: 'O que falta no Starling', pednota: 'Escrito pela IA de quem está portando. Os mais novos primeiro.', pednada: 'Nenhum pedido ainda.', pedmain: 'parte principal do mod', cf: 'Chave do CurseForge', cfsim: 'Já existe uma chave guardada. Cole outra para trocar.', cfnao: 'Ainda sem chave: links do CurseForge não funcionam.', cfg: 'Guardar chave', cfr: { guardada: 'Chave guardada.', recusada: 'O CurseForge não aceitou esta chave. Nada mudou.', fora: 'O CurseForge não respondeu. Nada mudou; tente de novo.' }, t: 'Revisão de ports', entra: 'Entrar com Discord', sair: 'Sair', so: 'Só quem revisa pode abrir esta página.', fila: 'Para revisar', feito: 'Escrito com', semia: 'IA não registrada', diz: 'a IA diz ser', semmod: 'modelo não informado', app: 'aplicativo desconhecido', conf: 'nome do aplicativo não confirmado', arqs: 'arquivos salvos', feitos: 'Resolvidos', nada: 'Nada aqui agora.', volta: 'Todos os ports', por: 'por', notas: 'Notas do port', ia: 'Revisão automática', teste: 'Arquivo de teste', como: 'No launcher abra Mods, cole este link na busca e toque em Import .smod. Depois inicie o jogo, abra Mods e toque em Compile.', semteste: 'Esta versão não tem arquivo de teste.', codigo: 'Código', cont: 'Continua', cred: 'Créditos:', novo: 'mudou desde a última versão', orig: 'Java original', resto: 'Outros arquivos', imgs: 'Imagens', dec: 'Decisão', testei: 'Testei esta versão no jogo', com: 'Comentário para o autor (obrigatório para devolver)', ap: 'Aprovar', dev: 'Devolver', falta: 'Para aprovar, marque que testou no jogo.', faltac: 'Para devolver, escreva o que precisa mudar.', velho: 'Alguém já decidiu este port, ou chegou uma versão mais nova.', ajuste: 'com ajustes pedidos', par: { approved: 'Revisão por IA: nenhum problema', held: 'Revisão por IA: precisa mudar' }, pa: 'Para o autor', bu: 'Problemas', jo: 'Testar no jogo', se: 'Segurança', fi: 'Comparado com o original', est: { waiting: 'esperando', approved: 'código revisado, falta testar no jogo', held: 'devolvido', accepted: 'aprovado', replaced: 'trocado por uma versão mais nova' }, team: 'Gerenciar revisores', invite: 'Convidar revisor', name: 'Nome para mostrar', create: 'Criar link de convite', pending: 'Convites pendentes', members: 'Revisores', remove: 'Remover ramo', root: 'Revisor raiz', invalid: 'Este convite é inválido, expirou ou já foi usado.', made: 'Link de convite (envie ao revisor)', back: 'Voltar à revisão', cancel: 'Cancelar convite' },
};
const idioma = (req) => (/^\s*pt/i.test(req.get('accept-language') ?? '') ? 'pt' : 'en');
function pagina(req, res, corpo, status = 200) {
  const l = idioma(req);
  res.status(status).set({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'same-origin', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'self' https://discord.com; frame-ancestors 'none'" });
  res.send(`<!DOCTYPE html><html lang="${l === 'pt' ? 'pt-BR' : 'en'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${T[l].t}</title><style>
:root{color-scheme:light dark;--f:#f4f5f3;--c:#fff;--t:#1b211d;--s:#5b665f;--b:#d5dad6;--a:#1f6b4a;--at:#fff}@media(prefers-color-scheme:dark){:root{--f:#121513;--c:#1b201d;--t:#eef2ef;--s:#a3aea7;--b:#343c37;--a:#7fd0a8;--at:#10231a}}
*{box-sizing:border-box}body{margin:0;background:var(--f);color:var(--t);font:16px/1.5 system-ui,sans-serif}main{max-width:900px;margin:0 auto;padding:24px 16px 64px}
h1{font-size:24px;line-height:1.25;margin:0 0 4px}h2{font-size:18px;margin:32px 0 8px}p{margin:0 0 12px}a{color:var(--a)}.s{color:var(--s);font-size:14.5px}
.l{display:block;padding:12px 0;border-top:1px solid var(--b);color:inherit;text-decoration:none}.l:hover b{text-decoration:underline}.x{white-space:pre-wrap;overflow-wrap:anywhere}
details{border-top:1px solid var(--b)}summary{padding:10px 0;cursor:pointer;overflow-wrap:anywhere}pre{margin:0 0 12px;padding:12px;background:var(--c);border:1px solid var(--b);border-radius:8px;overflow-x:auto;font:13px/1.5 ui-monospace,Consolas,monospace;tab-size:4}
.i{display:flex;flex-wrap:wrap;gap:12px}.i figure{margin:0;width:120px;font-size:12px;overflow-wrap:anywhere;color:var(--s)}.i img{display:block;width:96px;height:96px;object-fit:contain;image-rendering:pixelated;background:var(--c);border:1px solid var(--b)}
.actions{display:flex;align-items:center;gap:8px;margin:12px 0}.actions form{margin:0}.actions a,.actions button{margin:0}
input[type=password]{display:block;width:100%;min-height:46px;margin-top:4px;padding:9px 12px;border:1px solid var(--b);border-radius:8px;background:var(--c);color:var(--t);font:inherit}textarea{width:100%;min-height:110px;padding:10px;border:1px solid var(--b);border-radius:8px;background:var(--c);color:var(--t);font:inherit}label{display:block;margin:0 0 12px}input[type=checkbox]{width:20px;height:20px;vertical-align:-4px;margin-right:8px}
button,.bt{display:inline-block;min-height:46px;padding:9px 20px;border-radius:10px;border:1px solid var(--b);background:transparent;color:var(--t);font:600 16px/1.6 system-ui,sans-serif;cursor:pointer;margin:0 8px 8px 0;text-decoration:none}.p{background:var(--a);border-color:var(--a);color:var(--at)}:focus-visible{outline:3px solid var(--a);outline-offset:2px}.e{padding:10px 12px;border:1px solid #b3261e;border-radius:8px}
</style><main>${corpo(T[l])}</main></html>`);
}

const id = (e) => path.basename(e.dir), NA_FILA = ['waiting', 'approved'];
const quais = (t, e) => (e.ais?.length ? [...new Set(e.ais.map((x) => (x.app || t.app) + (x.model ? ` (${x.model})` : '')))].join(', ') : t.semia);
const escrito = (t, e) => (e.ais?.length ? `<p class="s">${t.feito}: ${e.ais.map((x) => `<b>${E(x.app || t.app)}</b>${x.app && !x.certo ? ` (${t.conf})` : ''}, ${x.model ? `${t.diz} ${E(x.model)}` : t.semmod}, ${t.arqs}: ${Number(x.files)}`).join('; ')}</p>` : `<p class="s">${t.semia}</p>`);
const linha = (t, e) => `<a class="l" href="/review/${E(id(e))}"><b>${E(e.mod)}</b> v${e.version} ${t.por} ${E(e.author)}<br><span class="s">${E(t.est[e.status] ?? e.status)}${e.decided_by ? `, ${E(e.decided_by)}` : ''} · ${E(e.sent_at.slice(0, 10))} · ${E(quais(t, e))}${e.status === 'approved' ? (e.comment ? ` · ${t.ajuste}` : '') : e.review?.verdict ? ` · ${t.par[e.review.verdict]}` : ''}</span></a>`;
const bloco = (nome, conteudo, extra = '', aberto = false) => `<details${aberto ? ' open' : ''}><summary>${E(nome)}${extra}</summary><pre>${E(conteudo.length > 200_000 ? `${conteudo.slice(0, 200_000)}\n[...]` : conteudo)}</pre></details>`;

function detalhe(req, res, e, erro = '', status = 200) {
  const todos = envios(), base = todos.find((x) => id(x) === e.based_on), antes = todos.find((x) => x.project === e.project && x.version === e.version - 1) ?? base;
  const le = (d, n) => fs.readFileSync(path.join(d, n), 'utf8'), nomes = listar(e.dir).filter((n) => n !== 'submission.json');
  const mudou = (n) => { try { return antes ? le(antes.dir, n) !== le(e.dir, n) : false; } catch { return true; } };
  const rs = nomes.filter((n) => n.endsWith('.rs')), java = nomes.filter((n) => n.startsWith('original/')), png = nomes.filter((n) => /\.png$/i.test(n));
  const resto = nomes.filter((n) => !rs.includes(n) && !java.includes(n) && !n.startsWith('docs/') && /\.(?:md|toml|json|mcmeta)$/.test(n) && !/\/lang\/(?!en_us)/.test(n));
  const r = e.review ?? {}, url = e.test && `${req.protocol}://${req.get('host')}/test/${e.test}`;
  pagina(req, res, (t) => `<p><a href="/review">${t.volta}</a></p><h1>${E(e.mod)} v${e.version}</h1><p class="s">${t.por} ${E(e.author)} · ${E(t.est[e.status] ?? e.status)}${e.decided_by ? `, ${E(e.decided_by)}` : ''}</p>${escrito(t, e)}${base ? `<p class="s">${t.cont} <a href="/review/${E(id(base))}">${E(base.mod)} v${base.version} ${t.por} ${E(base.author)}</a> (${E(quais(t, base))})${feitoAntes(e, todos).length ? ` · ${t.cred} ${E([...feitoAntes(e, todos), ...(e.author === 'Anonymous' ? [] : [e.author])].join(', '))}` : ''}</p>` : ''}${erro ? `<p class="e">${E(t[erro])}</p>` : ''}
${e.comment ? `<p class="x">${E(e.comment)}</p>` : ''}${e.notes ? `<h2>${t.notas}</h2><p class="x">${E(e.notes)}</p>` : ''}
<h2>${t.teste}</h2>${url ? `<p class="x"><a href="${E(url)}">${E(url)}</a></p><p class="s">${t.como}</p>` : `<p>${t.semteste}</p>`}
${r.verdict ? `<h2>${t.ia}</h2><p><b>${t.par[r.verdict]}</b></p>${[['pa', [r.for_author]], ['bu', r.bugs], ['jo', r.game_tests], ['se', [r.safety]], ['fi', [r.fidelity]]].map(([k, l]) => { const v = (l ?? []).filter(Boolean); return v.length ? `<p class="s">${t[k]}</p>${v.map((x) => `<p class="x">${E(x)}</p>`).join('')}` : ''; }).join('')}` : ''}
<h2>${t.codigo}</h2>${rs.map((n) => bloco(n, le(e.dir, n), mudou(n) ? ` <span class="s">(${t.novo})</span>` : '', n === 'src/lib.rs')).join('')}
${java.length ? `<h2>${t.orig}</h2>${java.map((n) => bloco(n.slice(9), le(e.dir, n))).join('')}` : ''}
<h2>${t.resto}</h2>${resto.map((n) => bloco(n, le(e.dir, n), mudou(n) ? ` <span class="s">(${t.novo})</span>` : '')).join('')}
${png.length ? `<h2>${t.imgs}</h2><div class="i">${png.slice(0, 80).map((n) => { const b = imagem(e.dir, n); return `<figure>${b && b.length < 200_000 ? `<img alt="" src="data:image/png;base64,${b}">` : ''}${E(path.basename(n))}</figure>`; }).join('')}</div>` : ''}
${NA_FILA.includes(e.status) ? `<h2>${t.dec}</h2><form method="post" action="/review/${E(id(e))}"><label><input type="checkbox" name="tested" value="1">${t.testei}</label><label>${t.com}<textarea name="comment" maxlength="3000">${E(r.verdict === 'held' ? (r.for_author ?? '').slice(0, 3000) : '')}</textarea></label><button class="p" name="do" value="approve">${t.ap}</button><button name="do" value="back">${t.dev}</button></form>` : ''}`, status);
}

/** Um bloco por projeto, com o que a IA disse faltar e qual IA foi. */
function blocoDePedidos(t) {
  const por = new Map();
  for (const x of pedidos()) { const l = por.get(x.project) ?? []; l.push(x); por.set(x.project, l); }
  const lista = [...por.values()].sort((a, b) => b.at(-1).at.localeCompare(a.at(-1).at)).slice(0, 100);
  return `<h2>${t.ped}</h2><p class="s">${lista.length ? t.pednota : t.pednada}</p>${lista.map((l) => { const u = l.at(-1); return `<details><summary><b>${E(u.mod)}</b> (${l.length})<br><span class="s">${E(u.at.slice(0, 10))} · ${E(u.app || t.app)}${u.app && !u.certo ? ` (${t.conf})` : ''} · ${u.model ? `${t.diz} ${E(u.model)}` : t.semmod}</span></summary>${[...l].sort((a, b) => b.main - a.main).map((x) => `<p class="x"><b>${E(x.feature)}</b>${x.main ? ` <span class="s">(${t.pedmain})</span>` : ''}<br>${E(x.needs)}</p>`).join('')}</details>`; }).join('')}`;
}

export function montaRevisao(app, base) {
  const formulario = (req, _, next) => { let s = ''; req.setEncoding('utf8'); req.on('data', (d) => { if (s.length < 40_000) s += d; }); req.on('end', () => { req.body = Object.fromEntries(new URLSearchParams(s)); next(); }); };
  app.get('/review/invite/:token', (req, res) => {
    if (!conviteValido(req.params.token)) return pagina(req, res, (t) => `<h1>${t.t}</h1><p>${t.invalid}</p>`, 400);
    return pagina(req, res, (t) => `<h1>${t.invite}</h1><p>${t.so}</p><form method="post" action="/login/review"><input type="hidden" name="invite" value="${E(req.params.token)}"><button class="p">${t.entra}</button></form>`);
  });
  app.use('/review', (req, res, next) => {
    req.revisor = quem(req);
    if (req.revisor) return next();
    return pagina(req, res, (t) => `<h1>${t.t}</h1><p>${t.so}</p><form method="post" action="/login/review"><button class="p">${t.entra}</button></form>`, req.method === 'GET' ? 200 : 403);
  });
  app.post('/review/logout', (req, res) => {
    if (req.get('origin') !== base.origin) return res.status(403).end();
    const sessao = achaSessao(req);
    if (sessao) sessoes.delete(resumo(sessao.t));
    res.clearCookie('porter_review', { path: '/review', secure: base.protocol === 'https:', sameSite: 'lax' });
    return res.redirect(303, '/review');
  });
  app.get('/review', (req, res) => {
    const todos = envios().filter((e) => e.status !== 'replaced').reverse(), fila = todos.filter((e) => NA_FILA.includes(e.status)), resto = todos.filter((e) => !fila.includes(e)).slice(0, 100);
    pagina(req, res, (t) => `<h1>${t.t}</h1><p class="s">${E(req.revisor)}</p><div class="actions"><a class="bt" href="/review/team">${t.team}</a><form method="post" action="/review/logout"><button>${t.sair}</button></form></div><h2>${t.fila}</h2>${fila.reverse().map((e) => linha(t, e)).join('') || `<p class="s">${t.nada}</p>`}<h2>${t.feitos}</h2>${resto.map((e) => linha(t, e)).join('') || `<p class="s">${t.nada}</p>`}${blocoDePedidos(t)}${blocoDeUso(idioma(req))}<details><summary>${t.cf}</summary><p class="s">${temChave() ? t.cfsim : t.cfnao}</p><form method="post" action="/review/curseforge"><label>${t.cf}<input type="password" name="key" autocomplete="off" required maxlength="200"></label><button>${t.cfg}</button></form></details>`);
  });
  app.get('/review/team', (req, res) => {
    const { members, invites } = equipe(achaSessao(req).s.conta), byId = new Map(members.map((m) => [m.id, m]));
    const ordered = [], walk = (parent, depth) => { for (const m of members.filter((x) => x.parent === parent)) { ordered.push({ ...m, depth }); walk(m.id, depth + 1); } };
    const self = achaSessao(req).s.conta, me = byId.get(self);
    if (ROOTS.has(self)) for (const root of members.filter((m) => m.root)) { ordered.push({ ...root, depth: 0 }); walk(root.id, 1); }
    else { ordered.push({ ...me, depth: 0 }); walk(self, 1); }
    pagina(req, res, (t) => `<p><a class="bt" href="/review">${t.back}</a></p><h1>${t.team}</h1><h2>${t.invite}</h2><form method="post" action="/review/team/invite"><label>${t.name}<input name="name" required maxlength="80" autocomplete="off"></label><button class="p">${t.create}</button></form><h2>${t.members}</h2>${ordered.map((m) => `<p>${'　'.repeat(m.depth)}<b>${E(m.name)}</b> <span class="s">${m.root ? t.root : E(m.id)}</span>${m.id !== self && !m.root && sob(byId, m.id, self) ? `<form method="post" action="/review/team/remove"><input type="hidden" name="id" value="${E(m.id)}"><button>${t.remove}</button></form>` : ''}</p>`).join('')}${invites.length ? `<h2>${t.pending}</h2>${invites.map((i) => `<p>${E(i.name)} <span class="s">${E(byId.get(i.parent)?.name ?? '')}</span>${sob(byId, i.parent, self) || i.parent === self ? `<form method="post" action="/review/team/cancel"><input type="hidden" name="id" value="${E(i.id)}"><button>${t.cancel}</button></form>` : ''}</p>`).join('')}` : ''}`);
  });
  app.post('/review/team/invite', formulario, (req, res) => {
    if (req.get('origin') !== base.origin) return res.status(403).end();
    const nome = String(req.body.name ?? '').trim().replace(/[\x00-\x1f\x7f]/g, '').slice(0, 80), token = criaConvite(achaSessao(req).s.conta, nome);
    if (!token) return res.status(400).end();
    const url = `${base.origin}/review/invite/${token}`;
    return pagina(req, res, (t) => `<p><a href="/review/team">${t.back}</a></p><h1>${t.invite}</h1><p>${t.made}</p><p class="x"><a href="${E(url)}">${E(url)}</a></p>`);
  });
  app.post('/review/team/remove', formulario, (req, res) => {
    if (req.get('origin') !== base.origin) return res.status(403).end();
    if (!removeRevisor(achaSessao(req).s.conta, String(req.body.id ?? ''))) return res.status(403).end();
    return res.redirect(303, '/review/team');
  });
  app.post('/review/team/cancel', formulario, (req, res) => {
    if (req.get('origin') !== base.origin) return res.status(403).end();
    if (!removeConvite(achaSessao(req).s.conta, String(req.body.id ?? ''))) return res.status(403).end();
    return res.redirect(303, '/review/team');
  });
  // A chave entra por aqui e nunca volta para a tela nem para o registro.
  app.post('/review/curseforge', formulario, async (req, res) => {
    if (req.get('origin') !== base.origin) return res.status(403).end();
    const r = await guardaChave(String(req.body.key ?? '').trim()).catch(() => 'fora');
    console.log(new Date().toISOString(), 'chave do CurseForge', r, 'por', req.revisor);
    return pagina(req, res, (t) => `<p><a href="/review">${t.volta}</a></p><h1>${t.cf}</h1><p role="status">${t.cfr[r]}</p>`, r === 'guardada' ? 200 : 400);
  });
  const acha = (req) => envios().find((e) => id(e) === req.params.id);
  app.get('/review/:id', (req, res, next) => { const e = acha(req); return e ? detalhe(req, res, e) : next(); });
  app.post('/review/:id', formulario, (req, res, next) => {
    // O navegador diz de que site veio o pedido; outro site nao decide por ninguem.
    if (req.get('origin') !== base.origin) return res.status(403).end();
    const e = acha(req); if (!e) return next();
    const { do: faz, tested, comment = '' } = req.body, aprova = faz === 'approve';
    if (!NA_FILA.includes(e.status)) return detalhe(req, res, e, 'velho', 409);
    if (!aprova && faz !== 'back') return res.status(400).end();
    if (aprova && tested !== '1') return detalhe(req, res, e, 'falta', 400);
    if (!aprova && !comment.trim()) return detalhe(req, res, e, 'faltac', 400);
    const { dir, ...ficha } = e;
    gravaFicha(dir, { ...ficha, status: aprova ? 'accepted' : 'held', decided_by: req.revisor, decided_at: new Date().toISOString(), comment: comment.trim() });
    console.log(new Date().toISOString(), 'revisao', id(e), aprova ? 'aprovado' : 'devolvido', 'por', req.revisor);
    return res.redirect(303, '/review');
  });
}
