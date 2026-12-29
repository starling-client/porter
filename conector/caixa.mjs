// No Linux, tudo que mexe com codigo de fora roda numa caixa (bubblewrap): so enxerga as ferramentas e as
// pastas dadas aqui, sem rede, sem os outros projetos e sem os dados do conector. No Windows nao ha caixa.
import * as fs from 'node:fs';
import * as path from 'node:path';

export const LINUX = process.platform === 'linux';
export const OPT = process.env.PORTER_OPT ?? '/opt/porter';
const SISTEMA = ['/usr', '/bin', '/lib', '/lib64', '/sbin', '/etc/alternatives', '/etc/java-21-openjdk', '/etc/ld.so.cache'];
// O instalador do servidor poe aqui um bwrap novo o bastante para --overlay (0.11); no WSL serve o do sistema.
const BWRAP = fs.existsSync(path.join(OPT, 'bin/bwrap')) ? path.join(OPT, 'bin/bwrap') : 'bwrap';
const REDE = ['/etc/resolv.conf', '/etc/ssl', '/etc/ca-certificates', '/etc/hosts', '/etc/nsswitch.conf'];

/** Devolve o que passar para o spawn. `escreve` e `le` sao { 'pasta de verdade': 'onde aparece na caixa' }. */
export function caixa(cmd, args, { cwd, escreve = {}, le = {}, env = {}, rede = false, camada }) {
  const b = ['--unshare-all', '--unshare-user', '--disable-userns', '--die-with-parent', '--new-session', '--clearenv', '--cap-drop', 'ALL', '--hostname', 'porter', '--proc', '/proc', '--dev', '/dev', '--size', String(512e6), '--tmpfs', '/tmp'];
  if (rede) b.push('--share-net');
  for (const p of [...SISTEMA, ...(rede ? REDE : [])]) if (fs.existsSync(p)) b.push('--ro-bind', fs.realpathSync(p), p);
  b.push('--ro-bind', OPT, OPT);
  for (const [de, para] of Object.entries(le)) b.push('--ro-bind', de, para);
  for (const [de, para] of Object.entries(escreve)) b.push('--bind', de, para);
  // Por cima de uma pasta comum a todos, que ninguem muda: o que esta caixa gravar fica em `cima`.
  if (camada) b.push('--overlay-src', camada.base, '--overlay', camada.cima, camada.obra, camada.destino);
  for (const [k, v] of Object.entries({ PATH: '/usr/bin:/bin', HOME: '/tmp', LANG: 'C.UTF-8', ...env })) b.push('--setenv', k, v);
  // Se faltar memoria, o Linux encerra primeiro quem esta na caixa, nunca o conector.
  return ['choom', ['-n', '1000', '--', 'prlimit', '--nproc=512', '--fsize=300000000', '--core=0', '--', BWRAP, ...b, '--chdir', cwd, '--', cmd, ...args]];
}
