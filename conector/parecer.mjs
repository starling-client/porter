// Acesso do agente revisor: le os ports da fila, escreve um parecer e, com a ordem do Juan, passa um port para o
// teste no jogo ou devolve. A aprovacao final e so de uma pessoa, na pagina, e nada daqui publica na loja.
// Cada pedido vem assinado. A chave aqui e a publica: so confere a assinatura, nao serve para entrar.
import { createHash, createPublicKey, verify } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { gunzipSync } from 'node:zlib';
import express from 'express';
import { envios, gravaFicha } from './biblioteca.mjs';
import { MAPA, releMapa } from './consulta.mjs';
import { pedidos } from './pedidos.mjs';
import { listar } from './projeto.mjs';

const CHAVE = createPublicKey({ key: Buffer.from(process.env.PORTER_AGENTE ?? 'MCowBQYDK2VwAyEArOPtO58ekezmyWuiC5eu/vDp8fExDj5Yi66yxbpz3TE=', 'base64'), format: 'der', type: 'spki' });
const PRAZO = 120_000, id = (e) => path.basename(e.dir), NA_FILA = ['waiting', 'approved'];

/** O que vai assinado: um pedido nao serve para outro endereco, outro servidor nem outro texto. */
export const assinado = (metodo, base, caminho, hora, corpo) => Buffer.from([metodo, base, caminho, hora, createHash('sha256').update(corpo).digest('hex')].join('\n'));
function confere(req, base) {
  const hora = req.get('x-porter-time') ?? '', corpo = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!/^\d{13}$/.test(hora) || Math.abs(Date.now() - Number(hora)) > PRAZO) return false;
  try { return verify(null, assinado(req.method, base.origin, req.originalUrl, hora, corpo), CHAVE, Buffer.from(req.get('x-porter-signature') ?? '', 'base64')); } catch { return false; }
}

const texto = (x, n) => typeof x === 'string' && x.length <= n, lista = (x) => Array.isArray(x) && x.length <= 30 && x.every((y) => texto(y, 1500));
/** So os campos conhecidos passam, ou null se algum estiver errado. */
function limpo(r) {
  if (!r || !['approved', 'held'].includes(r.verdict) || !['safety', 'fidelity', 'for_author'].every((k) => texto(r[k] ?? '', 4000)) || !lista(r.bugs ?? []) || !lista(r.game_tests ?? [])) return null;
  return { verdict: r.verdict, safety: r.safety ?? '', fidelity: r.fidelity ?? '', bugs: r.bugs ?? [], game_tests: r.game_tests ?? [], for_author: r.for_author ?? '' };
}

/** So a forma que a busca le: { m: { classe: { metodo: 0 | [[arquivo, funcao, grau, alvo, [ganchos], [ganchos]]] } }, pai: { classe: classe } }. */
function mapaBom(m) {
  const obj = (x) => x && typeof x === 'object' && !Array.isArray(x), curto = (x) => typeof x === 'string' && x.length <= 400, nomes = (x) => Array.isArray(x) && x.length <= 100 && x.every(curto);
  return obj(m) && obj(m.m) && obj(m.pai) && Object.values(m.pai).every(curto) && Object.values(m.m).every((c) => obj(c) && Object.values(c).every((l) => l === 0 || (Array.isArray(l) && l.every((a) => Array.isArray(a) && a.length === 6 && curto(a[0]) && curto(a[1]) && [0, 1, 2].includes(a[2]) && nomes(a[4]) && nomes(a[5])))));
}

export function montaParecer(app, base) {
  app.post('/agent/java-map', express.raw({ type: () => true, limit: '1mb', inflate: false }), (req, res) => {
    if (!confere(req, base)) return res.status(401).end();
    let texto; try { texto = gunzipSync(req.body, { maxOutputLength: 12_000_000 }); if (!mapaBom(JSON.parse(texto))) return res.status(400).end(); } catch { return res.status(400).end(); }
    fs.writeFileSync(`${MAPA}.new`, texto); fs.renameSync(`${MAPA}.new`, MAPA); releMapa();
    console.log(new Date().toISOString(), 'mapa do Java novo', texto.length);
    return res.status(204).end();
  });
  app.use('/review-agent', express.raw({ type: () => true, limit: '200kb', inflate: false }), (req, res, next) => { res.set('cache-control', 'no-store'); return confere(req, base) ? next() : res.status(401).end(); });
  app.get('/review-agent', (_, res) => res.json(envios().filter((e) => e.status !== 'replaced').map((e) => ({ id: id(e), mod: e.mod, version: e.version, author: e.author, notes: e.notes, ais: e.ais ?? [], status: e.status, sent_at: e.sent_at, sha256: e.sha256, based_on: e.based_on, reviewed: e.review?.verdict ?? null }))));
  // Sem o codigo do projeto, que e a chave de quem porta.
  app.get('/review-agent/needs', (_, res) => res.json(pedidos().map(({ project, ...x }) => x)));
  app.get('/review-agent/:id', (req, res, next) => {
    const e = envios().find((x) => id(x) === req.params.id); if (!e) return next();
    return res.json(Object.fromEntries(listar(e.dir).filter((n) => n !== 'submission.json').map((n) => [n, fs.readFileSync(path.join(e.dir, n)).toString('base64')])));
  });
  app.post('/review-agent/:id/decision', (req, res, next) => {
    const e = envios().find((x) => id(x) === req.params.id); if (!e) return next();
    let p; try { p = JSON.parse(req.body); } catch { return res.status(400).end(); }
    const comment = typeof p?.comment === 'string' ? p.comment.trim() : '';
    if (!['pass', 'back'].includes(p?.do) || comment.length > 3000 || (p.do === 'back' && !comment)) return res.status(400).end();
    if (p.sha256 !== e.sha256 || !NA_FILA.includes(e.status)) return res.status(409).end();
    const { dir, ...ficha } = e;
    gravaFicha(dir, { ...ficha, status: p.do === 'pass' ? 'approved' : 'held', decided_by: 'Claude (Juan)', decided_at: new Date().toISOString(), comment });
    console.log(new Date().toISOString(), 'decisao do agente', id(e), p.do);
    return res.status(204).end();
  });
  app.post('/review-agent/:id', (req, res, next) => {
    const e = envios().find((x) => id(x) === req.params.id); if (!e) return next();
    let p; try { p = JSON.parse(req.body); } catch { return res.status(400).end(); }
    const review = limpo(p?.review); if (!review) return res.status(400).end();
    // O parecer vale para o codigo que foi lido, e nunca muda uma decisao ja tomada.
    if (p.sha256 !== e.sha256 || !NA_FILA.includes(e.status)) return res.status(409).end();
    const { dir, ...ficha } = e;
    gravaFicha(dir, { ...ficha, reviewed_at: new Date().toISOString(), review });
    console.log(new Date().toISOString(), 'parecer', id(e), review.verdict);
    return res.status(204).end();
  });
}
