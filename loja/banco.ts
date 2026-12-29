import { DIA, type Banco, type Pedido } from './tipos';

/** As tabelas nascem sozinhas no primeiro uso: não é preciso rodar nada no painel. */
const TABELAS = [
  `CREATE TABLE IF NOT EXISTS pedidos (id TEXT PRIMARY KEY, k TEXT NOT NULL, nome TEXT NOT NULL, email TEXT NOT NULL, termos TEXT NOT NULL, base TEXT NOT NULL, criado INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'novo',
    cod TEXT, cod_ate INTEGER NOT NULL DEFAULT 0, cod_n INTEGER NOT NULL DEFAULT 0, cod_env INTEGER NOT NULL DEFAULT 0, envios INTEGER NOT NULL DEFAULT 0,
    valor INTEGER NOT NULL, pix_id TEXT, pix_qr TEXT, pix_ate INTEGER NOT NULL DEFAULT 0, visto INTEGER NOT NULL DEFAULT 0,
    pago INTEGER, codigo TEXT, mail_ok INTEGER NOT NULL DEFAULT 0, mail_n INTEGER NOT NULL DEFAULT 0, devol INTEGER)`,
  'CREATE INDEX IF NOT EXISTS pedidos_email ON pedidos (email, status)',
  'CREATE INDEX IF NOT EXISTS pedidos_status ON pedidos (status, mail_ok, pix_ate)',
  'CREATE TABLE IF NOT EXISTS limites (chave TEXT PRIMARY KEY, n INTEGER NOT NULL, ate INTEGER NOT NULL)',
];
const prontos = new WeakSet<Banco>();
export async function abre(db: Banco) { if (prontos.has(db)) return; for (const t of TABELAS) await db.prepare(t).run(); prontos.add(db); }

export const pedido = (db: Banco, id: string) => db.prepare('SELECT * FROM pedidos WHERE id = ?').bind(id).first<Pedido>();
/** altera só as colunas dadas; `se` acrescenta uma condição. Devolve quantas linhas mudaram (0 = outra chamada chegou antes) */
export async function muda(db: Banco, id: string, c: Partial<Pedido>, se = '1 = 1') {
  const k = Object.keys(c) as (keyof Pedido)[];
  return (await db.prepare(`UPDATE pedidos SET ${k.map(x => x + ' = ?').join(', ')} WHERE id = ? AND ${se}`).bind(...k.map(x => c[x] as string | number | null), id).run()).meta.changes;
}
export async function cria(db: Banco, p: Partial<Pedido>) {
  const k = Object.keys(p) as (keyof Pedido)[];
  await db.prepare(`INSERT INTO pedidos (${k.join(', ')}) VALUES (${k.map(() => '?').join(', ')})`).bind(...k.map(x => p[x] as string | number | null)).run();
}
/** conta um uso e diz se ainda está dentro do limite na janela de tempo */
export async function cabe(db: Banco, chave: string, max: number, janela: number): Promise<boolean> {
  const t = Date.now(), r = await db.prepare(`INSERT INTO limites (chave, n, ate) VALUES (?1, 1, ?2)
    ON CONFLICT (chave) DO UPDATE SET n = CASE WHEN ate < ?3 THEN 1 ELSE n + 1 END, ate = CASE WHEN ate < ?3 THEN ?2 ELSE ate END RETURNING n`).bind(chave, t + janela, t).first<{ n: number }>();
  return (r?.n ?? 1) <= max;
}
export const pagosDe = async (db: Banco, email: string) => (await db.prepare("SELECT * FROM pedidos WHERE email = ? AND status IN ('pago', 'devolucao') ORDER BY pago DESC LIMIT 5").bind(email).all<Pedido>()).results;
/** Pix sem notícia: conferidos de novo pela rotina de 10 em 10 minutos, até um dia depois de vencer */
export const pendentes = async (db: Banco) => (await db.prepare("SELECT * FROM pedidos WHERE status = 'pix' AND pix_id IS NOT NULL AND pix_ate > ? ORDER BY visto LIMIT 15").bind(Date.now() - DIA).all<Pedido>()).results;
export const semEmail = async (db: Banco) => (await db.prepare("SELECT * FROM pedidos WHERE status = 'pago' AND mail_ok = 0 AND mail_n < 12 ORDER BY pago LIMIT 10").all<Pedido>()).results;
/** LGPD: quem não comprou é esquecido em 30 dias */
export async function faxina(db: Banco) {
  await db.prepare("DELETE FROM pedidos WHERE status IN ('novo', 'pix') AND criado < ?").bind(Date.now() - 30 * DIA).run();
  await db.prepare('DELETE FROM limites WHERE ate < ?').bind(Date.now()).run();
}
