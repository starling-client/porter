// O mod pedido ja existe para o Starling? Olha a loja do Sunrise e a nossa biblioteca antes de comecar um port,
// e da a pessoa a escolha: usar o que existe, continuar o de outra pessoa ou fazer o proprio.
import { envios } from './biblioteca.mjs';
import { acha } from './gerador.mjs';
import { Recusa, mods } from './projeto.mjs';

const LOJA = process.env.PORTER_LOJA ?? 'https://sunrise-org.github.io/sunrise-mods/v2/index.signed', HORA = 3_600_000;
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}]+/gu, '');
let lista = [], quando = 0;
async function loja() {
  if (Date.now() - quando < HORA) return lista;
  try {
    const r = await fetch(LOJA, { signal: AbortSignal.timeout(8000) }), t = await r.text();
    // As linhas de assinatura vem antes do JSON; daqui so saem nomes e enderecos.
    lista = JSON.parse(t.slice(t.indexOf('\n{') + 1)).projects.filter((p) => /^[\w.-]+$/.test(p.slug ?? '')).map((p) => ({ slug: p.slug, nome: String(p.name ?? '').replace(/[^\p{L}\p{N} '.!:&+()-]/gu, '').slice(0, 60) }));
    quando = Date.now();
  } catch (e) { console.log('loja nao respondeu:', e.message); quando = Date.now() - HORA + 60_000; }
  return lista;
}

const quem = async (pedido) => { const m = pedido.trim().toLowerCase(); return mods().includes(m) ? { slug: m, title: m } : acha(pedido); };
// O aprovado por uma pessoa primeiro, depois o mais novo. O devolvido serve para continuar, nao para usar.
const ORDEM = ['held', 'waiting', 'approved', 'accepted'];
const daqui = (p) => envios().filter((e) => norm(e.mod) === norm(p.slug) && ORDEM.includes(e.status)).sort((a, b) => ORDEM.indexOf(b.status) - ORDEM.indexOf(a.status) || b.sent_at.localeCompare(a.sent_at));
export const INSTALA = '1. In the Starling launcher open Mods, paste the link in the search box and tap Import .smod.\n2. Start the game, open Mods and tap Compile. It takes about 2 minutes. Then tap Restart now.';

/** O port da biblioteca que uma contribuicao continua. */
export async function paraContinuar(pedido) {
  const e = daqui(await quem(pedido))[0];
  if (!e) throw new Recusa('Nobody has sent a port of this mod yet, so there is nothing to continue. Call open_project with only "mod" to start it.');
  return e;
}

/** As escolhas para a IA contar, ou '' se da para comecar. */
export async function jaExiste(pedido, pessoa, endereco) {
  const p = await quem(pedido), nomes = new Set([norm(p.slug), norm(p.title)]);
  const fim = 'Tell the user the choices in their language, in plain words, and wait for their answer. Do not choose for them.';
  const proprio = 'Start their own port from zero: call open_project again with the same "mod" and "anyway": true.';
  const la = (await loja()).find((m) => nomes.has(norm(m.slug)) || nomes.has(norm(m.nome)));
  if (la) return `NOT STARTED: ${la.nome} already exists for Starling, in the mod store. ${fim}\n\nA. Try the one that exists (suggest this first): look for it in the Mods menu of Starling. Page: https://playsunrise.net/mods/${la.slug}\nB. ${proprio}`;
  const todos = daqui(p), meu = pessoa && todos.find((e) => e.owner === pessoa), e = todos[0];
  if (meu) return `NOT STARTED: this user already sent their own port of this mod. ${fim}\n\nA. Continue it: call open_project with "code": "${meu.project}".\nB. ${proprio}`;
  if (!e) return '';
  const usa = e.status !== 'held' && e.test, l = [];
  const cuidado = e.status === 'accepted' ? 'A person on the Starling team reviewed it and tested it in the game, but it is not in the store yet.' : 'Warn them clearly: AI wrote this port and no person has reviewed its code or tested it in the game yet, so it may have bugs. They should use it with care, in a world they do not mind losing or after a backup.';
  if (usa) l.push(`Use the port that exists. ${cuidado}\nTest file: ${endereco}/test/${e.test}\n${INSTALA}`);
  l.push(`Contribute to it: continue that port in a copy, doing what is still missing or wrong. Both people get the credit. Call open_project again with the same "mod" and "contribute": true.`, proprio);
  return `NOT STARTED: someone already ported this mod with this tool${e.author === 'Anonymous' ? '' : ` (credited to ${e.author})`}.${usa ? '' : e.status === 'held' ? ' The review sent it back because it needs changes, so it cannot be used yet.' : ' It has no test file, so it cannot be tried yet.'} ${fim}\n\n${l.map((x, i) => `${'ABC'[i]}. ${x}`).join('\n\n')}`;
}
