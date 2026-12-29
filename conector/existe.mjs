// O mod pedido ja existe para o Starling? Olha a loja do Sunrise e a nossa biblioteca antes de comecar um port.
import { envios } from './biblioteca.mjs';
import { acha } from './gerador.mjs';
import { mods } from './projeto.mjs';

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

/** O aviso para a IA, ou '' se da para comecar. */
export async function jaExiste(pedido) {
  if (mods().includes(pedido.trim().toLowerCase())) return '';
  const p = await acha(pedido), nomes = new Set([norm(p.slug), norm(p.title)]);
  const la = (await loja()).find((m) => nomes.has(norm(m.slug)) || nomes.has(norm(m.nome)));
  const segue = 'If they still want to make their own port, call open_project again with "anyway": true.';
  if (la) return `Not started: ${la.nome} is already in the mod store, so it does not need a port. Tell the user to look for it in the Mods menu of Starling (page: https://playsunrise.net/mods/${la.slug}). ${segue}`;
  const nossa = envios().find((e) => norm(e.mod) === norm(p.slug) && ['waiting', 'approved', 'accepted'].includes(e.status));
  return nossa ? `Not started: someone already sent a port of ${p.title} to the Starling library, and it is waiting for review. Tell the user. ${segue}` : '';
}
