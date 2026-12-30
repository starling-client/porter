// Numeros de uso para a pagina de revisao: so totais por dia, sem dizer quem e quem.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { envios } from './biblioteca.mjs';
import { conexoes } from './login.mjs';
import { DADOS, DO_PORTER, listar } from './projeto.mjs';

const dia = (q) => new Date(q).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const hora = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return null; } };

/** { total, dias }: cada numero e de pessoas ou projetos diferentes, contados no dia em que aconteceu pela primeira vez. */
export function numeros() {
  const dias = new Map(), total = { contas: 0, visitas: 0, abertos: 0, escritos: 0, compilados: 0, enviados: 0 };
  const soma = (campo, quando) => { const d = dia(quando); if (!dias.has(d)) dias.set(d, { dia: d, ...Object.fromEntries(Object.keys(total).map((k) => [k, 0])) }); dias.get(d)[campo]++; total[campo]++; };
  for (const c of conexoes()) soma(c.conta ? 'contas' : 'visitas', c.desde);
  const enviado = new Map();
  for (const e of envios()) if (!enviado.has(e.project)) enviado.set(e.project, e.sent_at);
  for (const d of fs.existsSync(DADOS) ? fs.readdirSync(DADOS, { withFileTypes: true }) : []) {
    if (!d.isDirectory() || !/^[a-z0-9-]+-[a-z0-9]{10}$/.test(d.name)) continue;
    const p = path.join(DADOS, d.name), nasceu = hora(path.join(p, '.modelo'));
    if (!nasceu || fs.existsSync(path.join(p, '.prova'))) continue;
    soma('abertos', nasceu);
    // O projeto novo ja compila sozinho: so conta quando alguem gravou codigo depois de abrir.
    const mexeu = listar(p).filter((n) => n.endsWith('.rs') && n !== DO_PORTER).map((n) => hora(path.join(p, n))).filter((t) => t > nasceu);
    if (!mexeu.length) continue;
    soma('escritos', Math.min(...mexeu));
    const passou = hora(path.join(p, '.baixa'));
    if (passou) soma('compilados', passou);
    if (enviado.has(d.name)) soma('enviados', enviado.get(d.name));
  }
  return { total, dias: [...dias.values()].sort((a, b) => b.dia.localeCompare(a.dia)) };
}

const T = {
  en: { t: 'Usage', contas: 'Discord accounts', visitas: 'Connections without an account', abertos: 'Ports started', escritos: 'With code written', compilados: 'Compiled', enviados: 'Sent to review', dias: 'By day', dia: 'Day', nota: 'Brasília time. Someone without an account who connects again counts again.' },
  pt: { t: 'Uso', contas: 'Contas do Discord', visitas: 'Conexões sem conta', abertos: 'Ports começados', escritos: 'Com código escrito', compilados: 'Compilaram', enviados: 'Enviados para revisão', dias: 'Por dia', dia: 'Dia', nota: 'Horário de Brasília. Quem usa sem conta e conecta de novo conta outra vez.' },
};
let pronto = { ate: 0 };
/** O pedaco da pagina. Vale por um minuto, para nao ler todos os projetos a cada visita. */
export function blocoDeUso(idioma) {
  if (pronto.ate < Date.now()) pronto = { ate: Date.now() + 60_000, n: numeros() };
  const t = T[idioma], { total, dias } = pronto.n, campos = Object.keys(total);
  return `<h2>${t.t}</h2><style>.u{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:16px;margin:0 0 16px}.u div{font-size:14px;line-height:1.35;color:var(--s)}.u b{display:block;font-size:28px;line-height:1.2;color:var(--t)}.ut{overflow-x:auto}.ut table{border-collapse:collapse;width:100%;font-size:14px}.ut th,.ut td{text-align:right;padding:8px;border-top:1px solid var(--b);font-variant-numeric:tabular-nums}.ut th{font-weight:600;vertical-align:bottom}.ut th:first-child,.ut td:first-child{text-align:left;padding-left:0;white-space:nowrap}</style>
<div class="u">${campos.map((c) => `<div><b>${total[c]}</b>${t[c]}</div>`).join('')}</div>
<details><summary>${t.dias}</summary><div class="ut"><table><tr><th>${t.dia}</th>${campos.map((c) => `<th>${t[c]}</th>`).join('')}</tr>${dias.slice(0, 30).map((d) => `<tr><td>${d.dia.slice(8)}/${d.dia.slice(5, 7)}</td>${campos.map((c) => `<td>${d[c]}</td>`).join('')}</tr>`).join('')}</table></div></details><p class="s">${t.nota}</p>`;
}
