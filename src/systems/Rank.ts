import { Storage } from './Storage';
import type { Difficulty, Faction, MatchOpts } from '../config';

/**
 * Perfil do jogador e ranking. O servidor (supabase/migrations/0001_ranking.sql) decide os pontos; aqui só se
 * envia o resultado de cada partida. Sem servidor configurado, o perfil funciona apenas no aparelho.
 */
const ENV = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const URL_ = ENV.VITE_RANK_URL ?? '', KEY = ENV.VITE_RANK_KEY ?? '';

export interface Card { id: string; name: string; faction: Faction; points: number; pos: number | null; wins: number; losses: number; onlineWins: number; onlineLosses: number; kills: number; missions: number; secs: number; since: string }
export interface Row { id: string; pos: number; points: number; total: number; name: string; faction: Faction; wins: number; losses: number; me: boolean }
export interface Board { total: number; top: Row[]; me: Row | null }
export interface Result { id: string; kind: 'skirmish' | 'mission' | 'online'; ref: string; won: boolean; stars: number; secs: number; kills: number }
export interface Prof { key: string; name: string; faction: Faction; registered?: boolean; card?: Card; queue?: Result[] }

/** patente do jogador conforme os pontos */
const RANKS: [number, string][] = [[0, 'Recruta'], [60, 'Cabo'], [200, 'Subtenente'], [500, 'Tenente'], [1000, 'Major'], [2000, 'Coronel'], [4000, 'Marechal']];
export function rankOf(pts: number) {
  let i = 0; while (i < RANKS.length - 1 && pts >= RANKS[i + 1][0]) i++;
  const next = RANKS[i + 1];
  return { level: i, name: RANKS[i][1], next: next?.[1], left: next ? next[0] - pts : 0, part: next ? (pts - RANKS[i][0]) / (next[0] - RANKS[i][0]) : 1 };
}

const ERR: Record<string, string> = {
  nome_invalido: 'Use de 3 a 16 letras ou números.', nome_proibido: 'Esse nome não é permitido. Escolha outro.', nome_em_uso: 'Esse nome já tem dono. Escolha outro.',
  muitos_cadastros: 'Muita gente se cadastrando agora. Tente daqui a pouco.',
};
export const NAME_OK = /^[A-Za-z0-9À-ÖØ-öø-ÿ _.-]{3,16}$/;
export const cleanName = (s: string) => s.replace(/\s+/g, ' ').trim();
export const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const uuid = () => crypto.randomUUID?.() ?? '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16));

async function rpc<T>(fn: string, body: object): Promise<T> {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 9000);
  try {
    const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: KEY }, body: JSON.stringify(body), signal: ac.signal });
    const tx = await r.text(), j = tx ? JSON.parse(tx) : null;
    if (!r.ok) throw new Error((j as { message?: string } | null)?.message ?? 'erro');
    return j as T;
  } finally { clearTimeout(t); }
}

let sending = false;
export const Rank = {
  /** há servidor de ranking neste build? */
  on: !!URL_,
  newId: uuid,
  me: () => Storage.data.prof,
  /** cria ou altera o perfil; devolve a mensagem de erro, ou null quando deu certo */
  async save(raw: string, faction: Faction): Promise<string | null> {
    const name = cleanName(raw), old = Storage.data.prof;
    if (!NAME_OK.test(name)) return ERR.nome_invalido;
    const p: Prof = { ...old, key: old?.key ?? uuid() + uuid(), name, faction };
    if (this.on) {
      try { p.card = await rpc<Card>('ffr_register', { p_key: p.key, p_name: name, p_faction: faction }); p.registered = true; }
      catch (e) { return ERR[(e as Error).message] ?? 'Sem conexão com o ranking. Tente de novo.'; }
    }
    Storage.data.prof = p; Storage.save(); void this.flush();
    return null;
  },
  /** pontos que a partida deve render (a mesma conta do servidor); 0 = nada a mostrar */
  award(kind: Result['kind'], ref: string, won: boolean, stars: number, best: number, secs: number): number {
    if (!this.on || !Storage.data.prof?.registered || secs < 60) return 0;
    if (kind === 'online') return won ? 50 : 10;
    if (kind === 'mission') return won ? Math.max(5, (Math.max(1, stars) - best) * 15) : 0;
    return !won ? 2 : secs < 90 ? 0 : { easy: 10, normal: 20, hard: 35, death: 60 }[ref as Difficulty] ?? 0;
  },
  /** guarda o resultado e envia; se estiver sem internet, vai na próxima vez */
  add(r: Omit<Result, 'id'>) {
    const p = Storage.data.prof;
    if (!this.on || !p?.registered || r.secs < 60) return;
    p.queue = [...(p.queue ?? []), { ...r, id: uuid(), secs: Math.round(r.secs) }].slice(-100); Storage.save();
    void this.flush();
  },
  async flush() {
    const p = Storage.data.prof;
    if (sending || !this.on || !p?.registered) return;
    sending = true;
    try {
      while (p.queue?.length) {
        const r = p.queue[0];
        try { p.card = await rpc<Card>('ffr_submit', { p_key: p.key, p_id: r.id, p_kind: r.kind, p_ref: r.ref, p_won: r.won, p_stars: r.stars, p_secs: r.secs, p_kills: r.kills }); }
        catch (e) { if (!/_/.test((e as Error).message)) break; } // recusado pelo servidor: descarta; sem rede: tenta depois
        p.queue = p.queue.filter(x => x.id !== r.id); Storage.save();
      }
    } finally { sending = false; }
  },
  /** avisa o servidor que esta partida online começou, para a vitória poder ser confirmada */
  startOnline(o: Omit<MatchOpts, 'onExit'>) {
    const p = Storage.data.prof; if (!this.on || !p?.registered || !o.mid || !o.slots) return;
    void rpc('ffr_online_start', { p_key: p.key, p_match: o.mid, p_alliance: o.slots[o.myTeam ?? 0].alliance }).catch(() => undefined);
  },
  board: (week: boolean) => rpc<Board>('ffr_board', { p_key: Storage.data.prof?.key ?? null, p_period: week ? 'week' : 'all' }),
  player: (id: string) => rpc<Card | null>('ffr_player', { p_id: id }),
  report: (id: string) => rpc('ffr_report', { p_key: Storage.data.prof!.key, p_id: id }),
  async remove(): Promise<boolean> {
    const p = Storage.data.prof;
    if (this.on && p?.registered) { try { await rpc('ffr_delete', { p_key: p.key }); } catch (e) { if ((e as Error).message !== 'sem_perfil') return false; } }
    delete Storage.data.prof; Storage.save(); return true;
  },
  /** tempo de resposta do servidor em ms, ou null se não respondeu */
  async ping(): Promise<number | null> { const t = performance.now(); try { await rpc('ffr_player', { p_id: '00000000-0000-0000-0000-000000000000' }); return Math.round(performance.now() - t); } catch { return null; } },
};
