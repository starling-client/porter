// Responde "como se chama isto no Starling?": assinaturas da API do SDK fixado e o que o Hopper
// (MIT) sabe sobre cada nome do Java. Os textos do SDK servem para achar, nao sao repassados.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { LINUX, OPT } from './caixa.mjs';
import { HOPPER } from './gerador.mjs';

const SUPERFICIE = process.env.PORTER_SURFACE ?? (LINUX ? path.join(OPT, 'surface.json') : path.join(import.meta.dirname, '..', 'visuality/.sunrise/sdk/surface.json'));
let pronto;
function indice() {
  if (pronto) return pronto;
  const s = JSON.parse(fs.readFileSync(SUPERFICIE, 'utf8')), itens = new Map(), nome = (x) => x.id.slice(x.id.indexOf(':') + 1);
  const poe = (n, texto, doc, filhos = []) => { const a = itens.get(n); itens.set(n, { nome: n, texto: a ? `${a.texto}\n${texto}` : texto, busca: `${a?.busca ?? ''} ${n} ${doc ?? ''}`.toLowerCase(), filhos: [...(a?.filhos ?? []), ...filhos] }); };
  const campos = (l) => (l ?? []).map((f) => `${f.id.split('.').at(-1)}: ${f.type}`).join(', ');
  for (const h of s.hooks) poe(nome(h), `hook ${nome(h)} | side: ${h.side} | ${h.cancellable ? 'can return Flow::Cancel' : 'cannot be cancelled'} | event fields: { ${campos(h.fields)} }`, `${h.doc} ${JSON.stringify(h.counterparts ?? '')}`);
  for (const t of s.types) {
    const corpo = t.kind === 'enum' ? `{ ${(t.variants ?? []).map((v) => `${v.id.split('.').at(-1)}${v.fields?.length ? `(${v.fields.map((f) => f.type).join(', ')})` : ''}`).join(', ')} }` : t.kind === 'alias' ? `= ${t.target}` : t.fields ? `{ ${campos(t.fields)} }` : '';
    poe(nome(t), `${t.kind} ${nome(t)}${t.generics ?? ''} ${corpo}${t.paths?.length ? ` | mod_api::${t.paths[0]}` : ''}${t.constructible === false && t.kind !== 'enum' && t.fields ? ' | cannot be written with { .. }' : ''}`, t.doc);
  }
  // `host` e `Registrar` herdam tudo de partes menores: aqui cada chamada aparece no nome que se usa.
  const partes = new Map(s.traits.map((t) => [nome(t), t])), chama = (x) => `${nome(x).split('::').at(-1)}: ${x.signature}`;
  const metodos = (t) => [...(t.methods ?? []), ...(t.required ?? [])].filter((x) => x.id);
  for (const t of s.traits) {
    const n = nome(t), m = metodos(t);
    if (n === 'Hooks') { for (const x of m) poe(nome(x).slice(7), x.signature, ''); continue; }
    const herda = ['Host', 'ClientHost', 'Registrar'].includes(n) ? t.bounds.flatMap((b) => (partes.has(b) && b !== 'Host' ? metodos(partes.get(b)) : [])) : [];
    poe(n, `trait ${n}`, t.doc, [...m, ...herda].map(chama));
    for (const x of m) if (!/^prelude::|.Registrar::/.test(nome(x))) poe(nome(x), `${nome(x)}: ${x.signature}`, x.doc);
    for (const x of herda) poe(`${n}::${nome(x).split('::').at(-1)}`, `${n === 'Registrar' ? 'Registrar' : 'host'}.${chama(x)}`, x.doc);
  }
  for (const h of s.handles) {
    poe(nome(h), `${nome(h)}: ${h.signature}`, h.doc);
    const dono = nome(h).split('::').slice(0, -1).join('::');
    if (itens.has(dono)) itens.get(dono).filhos.push(`${nome(h)}: ${h.signature}`);
  }
  for (const f of s.functions) poe(nome(f), `${nome(f)}: ${f.signature}`, f.doc);
  for (const m of s.macros) poe(nome(m), `macro ${nome(m)} (${m.kind})`, m.doc);
  return (pronto = { itens, java: java(), hooks: new Set(s.hooks.map(nome)) });
}

/** As fichas do Hopper: nome do Java -> o que usar no lugar. */
function java() {
  const r = [], raiz = path.join(path.dirname(HOPPER), 'library');
  for (const f of fs.readdirSync(raiz, { recursive: true }).filter((x) => x.endsWith('.toml'))) {
    const t = fs.readFileSync(path.join(raiz, f), 'utf8').replaceAll('\r', '');
    const secao = (n) => t.match(new RegExp(`^\\[${n}\\]\\n([\\s\\S]*?)(?=^\\[|$(?![\\s\\S]))`, 'm'))?.[1] ?? '';
    const v = (s, k) => { const m = s.match(new RegExp(`^${k} = (".*")$`, 'm'))?.[1]; try { return m && JSON.parse(m); } catch { return m; } };
    const de = secao('from'), classe = v(de, 'class');
    if (!classe) continue;
    const membro = v(de, 'member');
    r.push({ nome: `${classe}${membro ? `#${membro}` : ''}`, para: secao('to').trim().replaceAll('\n', ', '), nota: v(secao('sunrise'), 'notes') ?? v(secao('info'), 'notes') ?? '' });
  }
  return r;
}

const MAX = 3500;
const corta = (t, dica) => (t.length > MAX ? `${t.slice(0, MAX)}\n[... cut: ${dica}]` : t);
const mostra = (i) => corta([i.texto, ...i.filhos.map((f) => `  ${f}`)].join('\n'), `ask for "${i.nome} <word>" to filter`);

export function consulta(pedido) {
  const { itens, java: fichas } = indice();
  const q = pedido.trim().replace(/^mod_api::/, '').replace(/\(.*\)$/, '').replace(/^host\./, '');
  const saida = [];
  const direto = itens.get(q) ?? itens.get(q.replace('.', '::')) ?? (/^host\./.test(pedido.trim()) ? itens.get(`ClientHost::${q}`) ?? itens.get(`Host::${q}`) : undefined);
  if (direto) saida.push(mostra(direto));
  const alvo = q.toLowerCase(), simples = (n) => n.split('.').at(-1).replace('#', '.').toLowerCase();
  const fj = fichas.filter((f) => f.nome.toLowerCase() === alvo || simples(f.nome) === alvo.replace('#', '.')).slice(0, 5);
  for (const f of fj) saida.push(`Java ${f.nome} -> ${f.para}${f.nota ? `\n  ${f.nota}` : ''}`);
  if (!direto) {
    const partes = alvo.split(/[\s:.#_]+/).filter((x) => x.length > 1);
    if (partes.length) {
      const pontos = (i) => { const n = i.nome.toLowerCase(); return partes.reduce((s, p) => s + (n.includes(p) ? 3 : 0), 0) - n.length / 100; };
      const achados = [...itens.values()].filter((i) => partes.every((p) => i.busca.includes(p))).sort((a, b) => pontos(b) - pontos(a)).slice(0, 10);
      for (const i of achados) saida.push(i.texto.length > 500 ? `${i.texto.slice(0, 500)}...` : i.texto);
      if (!fj.length) for (const f of fichas.filter((x) => partes.every((p) => x.nome.toLowerCase().includes(p))).slice(0, 5)) saida.push(`Java ${f.nome} -> ${f.para}`);
    }
  }
  return `## ${pedido}\n${saida.join('\n') || 'Nothing found. Try another word, the Java name or a shorter one.'}`;
}

/** As assinaturas do que um texto ja cita, para a IA comecar sem precisar perguntar. */
export function citados(texto, max = 14_000) {
  const { itens, hooks } = indice(), quer = new Set();
  for (const [w] of texto.matchAll(/[A-Za-z_]\w*(?:::\w+)*/g)) {
    const n = w.replace(/^mod_api::/, '');
    if (hooks.has(n) || (/^[A-Z]/.test(n) && itens.has(n) && !['Hooks', 'Flow', 'Host', 'Text'].includes(n))) quer.add(n);
  }
  for (const [, m] of texto.matchAll(/\bhost\.(\w+)/g)) for (const t of ['Host', 'ClientHost']) if (itens.has(`${t}::${m}`)) quer.add(`${t}::${m}`);
  let r = '';
  for (const n of [...quer].sort((a, b) => hooks.has(b) - hooks.has(a))) {
    const i = itens.get(n), bloco = `${i.texto}\n${i.filhos.length <= 30 ? i.filhos.map((f) => `  ${f}\n`).join('') : `  (${i.filhos.length} methods: look up "${n} <word>")\n`}`;
    if (r.length + bloco.length < max) r += bloco;
  }
  return r;
}
