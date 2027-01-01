// Entrada das pessoas: uma tela so, com Google, Discord ou sem conta. O Claude abre esta tela
// quando a pessoa toca em Conectar, e depois guarda o acesso; ela nao volta a aparecer.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import { InvalidClientMetadataError, InvalidGrantError, InvalidRequestError, InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { getOAuthProtectedResourceMetadataUrl, mcpAuthRouter } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { entraPessoa } from './pessoas.mjs';
import { DADOS } from './projeto.mjs';
import { abreSessao, aceitaConvite, conviteValido } from './revisao.mjs';

const DIA = 86_400_000, ACESSO = DIA, RENOVA = 365 * DIA, FOLGA = 300_000;
const novo = () => randomBytes(32).toString('base64url');
const resumo = (t) => createHash('sha256').update(t).digest('hex');

const ARQUIVO = path.join(DADOS, 'auth.json');
let guardado;
function dados() {
  guardado ??= fs.existsSync(ARQUIVO) ? JSON.parse(fs.readFileSync(ARQUIVO, 'utf8')) : { chave: novo(), clients: {}, tokens: {} };
  return guardado;
}
function grava() {
  const d = dados(), agora = Date.now();
  for (const [k, t] of Object.entries(d.tokens)) if (t.ate < agora) delete d.tokens[k];
  // Aplicativo que se registrou e nunca entrou nao fica guardado para sempre.
  const usados = new Set(Object.values(d.tokens).map((t) => t.client));
  for (const [k, c] of Object.entries(d.clients)) if (!usados.has(k) && c.client_id_issued_at * 1000 < agora - DIA) delete d.clients[k];
  fs.mkdirSync(DADOS, { recursive: true });
  fs.writeFileSync(`${ARQUIVO}.novo`, JSON.stringify(d)); fs.renameSync(`${ARQUIVO}.novo`, ARQUIVO);
}

// O nosso teste do servidor no ar se registra com este nome, e nao entra nos numeros de uso.
const ehProva = (client) => dados().clients[client]?.client_name === 'prova';
/** Quem ja conectou, uma vez cada: se tem conta e desde quando. */
export function conexoes() {
  const quem = new Map();
  for (const t of Object.values(dados().tokens)) {
    if (t.tipo !== 'renova' || ehProva(t.client)) continue;
    const desde = t.desde ?? t.ate - RENOVA, c = quem.get(t.uso);
    if (!c || desde < c.desde) quem.set(t.uso, { conta: Boolean(t.pessoa), desde });
  }
  return [...quem.values()];
}

// So devolve o acesso para aplicativos conhecidos. Sem isso, um site qualquer poderia pedir o acesso da pessoa.
// Cada endereco e exato: nenhum site inteiro e aceito.
const EXATOS = new Set([
  'https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback',
  'https://chatgpt.com/connector_platform_oauth_redirect',
  'https://agent.meta.ai/api/hatch/oauth/callback', 'https://muse.ai/api/hatch/oauth/callback', // Muse: o primeiro repassa para o segundo
  'https://www.cursor.com/agents/mcp/oauth/callback', 'cursor://anysphere.cursor-mcp/oauth/callback',
  'https://vscode.dev/redirect', 'https://insiders.vscode.dev/redirect',
  'https://antigravity.google/oauth-callback', 'https://antigravity.google.com/oauth/callback',
]);
// Estes trazem no fim o numero do conector da pessoa. O Gemini manda os seis dele no mesmo registro.
const COM_NUMERO = [
  /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/,
  /^https:\/\/oauth-redirect(?:-sandbox|-test)?\.googleusercontent\.com\/[ra]\/user_bound_custom-mcp-[0-9a-f]{24}$/,
];
export function destinoPermitido(uri) {
  if (EXATOS.has(uri) || COM_NUMERO.some((r) => r.test(uri))) return true;
  // O computador da propria pessoa, em qualquer porta.
  let u; try { u = new URL(uri); } catch { return false; }
  return u.protocol === 'http:' && !u.username && !u.password && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
}

const APPS = [['Claude', /^https:\/\/claude\.(?:ai|com)\//], ['ChatGPT', /^https:\/\/chatgpt\.com\//], ['Muse', /^https:\/\/(?:agent\.meta|muse)\.ai\//], ['Cursor', /^(?:cursor:|https:\/\/www\.cursor\.com\/)/],
  ['VS Code', /^https:\/\/(?:insiders\.)?vscode\.dev\//], ['Antigravity', /^https:\/\/antigravity\.google/], ['Gemini', /^https:\/\/oauth-redirect[a-z-]*\.googleusercontent\.com\//]];
/** O aplicativo da pessoa: { nome, certo }. O endereco de volta prova qual e; no computador dela so ha o nome que o proprio aplicativo deu. */
export function aplicativo(client) {
  const uris = client?.redirect_uris ?? [], achado = APPS.find(([, r]) => uris.some((u) => r.test(u)));
  // Certo so se todos os enderecos sao dele: senao bastaria juntar o do Claude a um do proprio computador.
  return achado ? { nome: achado[0], certo: uris.every((u) => achado[1].test(u)) } : { nome: String(client?.client_name ?? '').replace(/[^\x20-\x7e]/g, '').trim().slice(0, 40), certo: false };
}

/** O endereco para o registro do servidor: sem senha, sem parametros (podem trazer segredo) e curto. */
function destinoLimpo(uri) {
  try { const u = new URL(uri); return JSON.stringify(`${u.protocol}//${u.host}${u.pathname}`.slice(0, 200)); } catch { return '(invalido)'; }
}
const anota = (onde, uris, resultado) => console.log(new Date().toISOString(), onde, 'redirect_uri:', uris.slice(0, 6).map(destinoLimpo).join(' '), resultado);

const SERVICOS = {
  google: {
    nome: 'Google', entrar: 'https://accounts.google.com/o/oauth2/v2/auth', troca: 'https://oauth2.googleapis.com/token', escopo: 'openid',
    // Veio direto do Google por HTTPS, entao a assinatura nao precisa ser conferida de novo.
    quem: async (t) => JSON.parse(Buffer.from(t.id_token.split('.')[1], 'base64url')).sub,
  },
  discord: {
    nome: 'Discord', entrar: 'https://discord.com/oauth2/authorize', troca: 'https://discord.com/api/oauth2/token', escopo: 'identify',
    quem: async (t) => (await (await fetch('https://discord.com/api/users/@me', { headers: { authorization: `Bearer ${t.access_token}` }, signal: AbortSignal.timeout(10_000) })).json()).id,
  },
};
const credencial = (s) => ({ id: process.env[`PORTER_${s.toUpperCase()}_ID`], segredo: process.env[`PORTER_${s.toUpperCase()}_SECRET`] });
const ativos = () => Object.keys(SERVICOS).filter((s) => credencial(s).id && credencial(s).segredo);

const TEXTOS = {
  en: { titulo: 'Connect to Starling', frase: 'Port mods by chatting. Sign in to get your username in the credits.', com: 'Continue with', sem: 'Continue without an account', nota: 'Without an account, your ports are sent as Anonymous.', dado: 'We do not see your e-mail or name. We only keep a code that recognises your account.', erro: 'That did not work', volta: 'Go back to your AI app and tap Connect again.' },
  pt: { titulo: 'Conectar ao Starling', frase: 'Porte mods conversando. Entre para ter o seu username nos créditos.', com: 'Continuar com', sem: 'Continuar sem conta', nota: 'Sem conta, seus ports são enviados como Anônimo.', dado: 'Não vemos seu e-mail nem seu nome. Guardamos só um código que reconhece a sua conta.', erro: 'Não deu certo', volta: 'Volte ao aplicativo da sua IA e toque em Conectar de novo.' },
};
const idioma = (req) => (/^\s*pt/i.test(req.get('accept-language') ?? '') ? 'pt' : 'en');
function pagina(req, res, corpo, status = 200) {
  const l = idioma(req), t = TEXTOS[l];
  res.status(status).set({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'" });
  res.send(`<!DOCTYPE html><html lang="${l === 'pt' ? 'pt-BR' : 'en'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t.titulo}</title><style>
:root{color-scheme:light dark;--f:#f4f5f3;--c:#fff;--t:#1b211d;--s:#5b665f;--b:#d5dad6;--a:#1f6b4a}@media(prefers-color-scheme:dark){:root{--f:#121513;--c:#1b201d;--t:#eef2ef;--s:#a3aea7;--b:#343c37;--a:#7fd0a8}}
*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:20px;background:var(--f);color:var(--t);font:16px/1.5 system-ui,sans-serif}
main{width:100%;max-width:380px;background:var(--c);border:1px solid var(--b);border-radius:16px;padding:28px 24px}h1{font-size:22px;line-height:1.25;margin:0 0 8px}p{margin:0 0 20px;color:var(--s)}
form{margin:0 0 10px}button{width:100%;min-height:48px;border-radius:10px;border:1px solid var(--b);background:transparent;color:var(--t);font:600 16px system-ui,sans-serif;cursor:pointer}button:hover{border-color:var(--a)}button:focus-visible{outline:3px solid var(--a);outline-offset:2px}
small{display:block;color:var(--s);font-size:13.5px;margin-top:14px}</style><main>${corpo(t)}</main></html>`);
}
const falha = (req, res) => pagina(req, res, (t) => `<h1>${t.erro}</h1><p style="margin:0">${t.volta}</p>`, 400);

export function montaLogin(app, base) {
  const recurso = new URL('/mcp', base), pedidos = new Map(), codigos = new Map();
  const limpa = () => { for (const m of [pedidos, codigos]) for (const [k, v] of m) if (v.ate < Date.now()) m.delete(k); };
  const cookie = (req) => /(?:^|;\s*)porter_login=([\w-]+)/.exec(req.get('cookie') ?? '')?.[1];
  // O pedido so vale no navegador que o abriu.
  const pega = (req, id) => { limpa(); const p = typeof id === 'string' ? pedidos.get(id) : null; return p && cookie(req) === p.navegador ? p : null; };

  function emite(client, pessoa, uso, desde = Date.now()) {
    const acesso = novo(), renova = novo(), d = dados(), agora = Date.now();
    d.tokens[resumo(acesso)] = { tipo: 'acesso', client, pessoa, uso, ate: agora + ACESSO };
    d.tokens[resumo(renova)] = { tipo: 'renova', client, pessoa, uso, desde, ate: agora + RENOVA };
    grava();
    return { access_token: acesso, token_type: 'bearer', expires_in: ACESSO / 1000, refresh_token: renova };
  }
  function termina(res, id, p, pessoa) {
    pedidos.delete(id);
    const codigo = novo();
    codigos.set(codigo, { client: p.client, desafio: p.desafio, destino: p.destino, pessoa, uso: pessoa ?? `guest:${randomBytes(8).toString('hex')}`, ate: Date.now() + 120_000 });
    const u = new URL(p.destino); u.searchParams.set('code', codigo); if (p.state !== undefined) u.searchParams.set('state', p.state);
    res.set('cache-control', 'no-store').redirect(303, u.href);
  }

  const provider = {
    clientsStore: {
      getClient: (id) => (Object.hasOwn(dados().clients, id) ? dados().clients[id] : undefined),
      registerClient(c) {
        const aceito = c.redirect_uris.length > 0 && c.redirect_uris.every(destinoPermitido);
        anota('/register', c.redirect_uris, aceito ? 'aceito' : 'RECUSADO');
        if (!aceito) throw new InvalidClientMetadataError('This app is not supported yet.');
        if (Object.keys(dados().clients).length > 20_000) throw new InvalidClientMetadataError('Too many registrations. Try again tomorrow.');
        dados().clients[c.client_id] = c; grava(); return c;
      },
    },
    async authorize(client, a, res) {
      if (a.resource && a.resource.href.replace(/\/$/, '') !== recurso.href) throw new InvalidRequestError('Unknown resource');
      if (!destinoPermitido(a.redirectUri)) throw new InvalidRequestError('This app is not supported yet.');
      limpa();
      if (pedidos.size > 5000) throw new InvalidRequestError('Too many sign-ins at once');
      const id = novo(), navegador = cookie(res.req) ?? novo();
      pedidos.set(id, { client: client.client_id, desafio: a.codeChallenge, destino: a.redirectUri, state: a.state, navegador, ate: Date.now() + 900_000 });
      res.cookie('porter_login', navegador, { httpOnly: true, secure: base.protocol === 'https:', sameSite: 'lax', maxAge: 900_000, path: '/login' });
      const botao = (s, texto) => `<form method="post" action="/login/${s}"><input type="hidden" name="r" value="${id}"><button>${texto}</button></form>`;
      pagina(res.req, res, (t) => `<h1>${t.titulo}</h1><p>${t.frase}</p>${ativos().map((s) => botao(s, `${t.com} ${SERVICOS[s].nome}`)).join('')}${botao('guest', t.sem)}<small>${t.nota}</small>${ativos().length ? `<small>${t.dado}</small>` : ''}`);
    },
    async challengeForAuthorizationCode(client, codigo) {
      limpa(); const c = codigos.get(codigo);
      if (!c || c.client !== client.client_id) throw new InvalidGrantError('Invalid code');
      return c.desafio;
    },
    async exchangeAuthorizationCode(client, codigo, _, destino) {
      const c = codigos.get(codigo); codigos.delete(codigo);
      if (!c || c.client !== client.client_id || c.ate < Date.now() || (destino !== undefined && destino !== c.destino)) throw new InvalidGrantError('Invalid code');
      return emite(c.client, c.pessoa, c.uso);
    },
    async exchangeRefreshToken(client, token) {
      const t = dados().tokens[resumo(token)];
      if (!t || t.tipo !== 'renova' || t.client !== client.client_id || t.ate < Date.now()) throw new InvalidGrantError('Invalid refresh token');
      // A antiga ainda vale uns minutos: o aplicativo pode renovar duas vezes ao mesmo tempo.
      t.desde ??= t.ate - RENOVA;
      t.ate = Math.min(t.ate, Date.now() + FOLGA);
      return emite(t.client, t.pessoa, t.uso, t.desde);
    },
    async verifyAccessToken(token) {
      const t = dados().tokens[resumo(token)];
      if (!t || t.tipo !== 'acesso' || t.ate < Date.now()) throw new InvalidTokenError('Sign in again');
      return { token, clientId: t.client, scopes: [], expiresAt: Math.floor(t.ate / 1000), extra: { pessoa: t.pessoa, uso: t.uso, prova: ehProva(t.client), app: aplicativo(dados().clients[t.client]) } };
    },
    async revokeToken(client, { token }) {
      const k = resumo(token), t = dados().tokens[k];
      if (t?.client === client.client_id) { for (const [x, y] of Object.entries(dados().tokens)) if (y.uso === t.uso && y.client === t.client) delete dados().tokens[x]; grava(); }
    },
  };

  app.set('trust proxy', 'loopback');
  app.use('/authorize', (req, _, next) => { if (typeof req.query.redirect_uri === 'string') anota('/authorize', [req.query.redirect_uri], destinoPermitido(req.query.redirect_uri) ? 'conhecido' : 'DESCONHECIDO'); next(); });
  app.use(mcpAuthRouter({ provider, issuerUrl: base, baseUrl: base, resourceServerUrl: recurso, resourceName: 'Starling',
    // Estes pedidos vem dos servidores do Claude, os mesmos para todo mundo: o limite padrao, por endereco, travaria a comunidade.
    authorizationOptions: { rateLimit: { windowMs: 900_000, max: 1000 } }, clientRegistrationOptions: { rateLimit: { windowMs: 3_600_000, max: 3000 } }, tokenOptions: { rateLimit: { windowMs: 900_000, max: 5000 } } }));
  const formulario = (req, _, next) => { let s = ''; req.setEncoding('utf8'); req.on('data', (d) => { if (s.length < 2000) s += d; }); req.on('end', () => { req.body = Object.fromEntries(new URLSearchParams(s)); next(); }); };

  const vai = (res, s, id) => {
    const u = new URL(SERVICOS[s].entrar);
    for (const [k, v] of Object.entries({ client_id: credencial(s).id, redirect_uri: new URL(`/login/${s}/callback`, base).href, response_type: 'code', scope: SERVICOS[s].escopo, state: id })) u.searchParams.set(k, v);
    res.set('cache-control', 'no-store').redirect(303, u.href);
  };
  // A pagina de revisao usa a mesma entrada do Discord, mas nunca da acesso ao conector.
  app.post('/login/review', formulario, (req, res) => {
    limpa();
    if (!ativos().includes('discord') || pedidos.size > 5000) return falha(req, res);
    const convite = String(req.body.invite ?? '');
    if (convite && !conviteValido(convite)) return falha(req, res);
    const id = novo(), navegador = cookie(req) ?? novo();
    pedidos.set(id, { revisao: true, convite, navegador, ate: Date.now() + 900_000 });
    res.cookie('porter_login', navegador, { httpOnly: true, secure: base.protocol === 'https:', sameSite: 'lax', maxAge: 900_000, path: '/login' });
    vai(res, 'discord', id);
  });
  app.post('/login/guest', formulario, (req, res) => { const p = pega(req, req.body.r); return p && !p.revisao ? termina(res, req.body.r, p, null) : falha(req, res); });
  app.post('/login/:servico', formulario, (req, res) => {
    const s = req.params.servico, p = pega(req, req.body.r);
    if (!p || p.revisao || !ativos().includes(s)) return falha(req, res);
    vai(res, s, req.body.r);
  });
  app.get('/login/:servico/callback', async (req, res) => {
    const s = req.params.servico, id = req.query.state, p = pega(req, id);
    if (!p || !ativos().includes(s) || typeof req.query.code !== 'string') return falha(req, res);
    try {
      const c = credencial(s), r = await fetch(SERVICOS[s].troca, { method: 'POST', signal: AbortSignal.timeout(10_000), body: new URLSearchParams({ client_id: c.id, client_secret: c.segredo, grant_type: 'authorization_code', code: req.query.code, redirect_uri: new URL(`/login/${s}/callback`, base).href }) });
      if (!r.ok) throw new Error(`${s} respondeu ${r.status}`);
      const conta = await SERVICOS[s].quem(await r.json());
      if (typeof conta !== 'string' || !conta) throw new Error(`${s} nao disse quem e`);
      if (p.revisao) {
        pedidos.delete(id);
        const aceito = s === 'discord' && (!p.convite || aceitaConvite(conta, p.convite));
        return aceito && abreSessao(res, conta, base.protocol === 'https:') ? res.redirect(303, '/review') : falha(req, res);
      }
      // Guarda um codigo que so este servidor sabe calcular, nao o numero da conta.
      termina(res, id, p, entraPessoa(createHmac('sha256', dados().chave).update(`${s}:${conta}`).digest('hex')));
    } catch (e) { console.log(new Date().toISOString(), 'login falhou:', e.message); falha(req, res); }
  });
  return requireBearerAuth({ verifier: provider, resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(recurso) });
}
