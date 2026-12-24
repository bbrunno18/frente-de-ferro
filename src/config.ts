export const TILE = 32;
/** Tamanho do mapa em tiles. São "live bindings": `setMapSize` (chamado pelo World ao nascer) altera todos os importadores. */
export const MAP_SIZES = [64, 96, 128] as const;
export type MapSize = typeof MAP_SIZES[number];
export let MAP_W = 64;
export let MAP_H = 64;
export let WORLD_W = MAP_W * TILE;
export let WORLD_H = MAP_H * TILE;
export function setMapSize(n: number) { MAP_W = n; MAP_H = n; WORLD_W = n * TILE; WORLD_H = n * TILE; }

/** 0..3 = slots da partida. Só 0 e 1 existem no modo clássico (campanha, 1v1). */
export type Team = 0 | 1 | 2 | 3;
export const MAX_TEAMS = 4;
export const TEAMS: Team[] = [0, 1, 2, 3];
export type SlotType = 'human' | 'ai' | 'empty';
export interface Slot { active: boolean; type: SlotType; faction: Faction; alliance: number; difficulty?: Difficulty; peerId?: string; name?: string }
/** Cores de identificação por slot (minimapa, barras de vida, anéis de seleção). */
export const TEAM_COLORS: { name: string; main: string; light: string; accent: string }[] = [
  { name: 'Azul', main: '#3a7bd5', light: '#8fb8f0', accent: '#e8c25a' },
  { name: 'Vermelho', main: '#d24b3c', light: '#f0958a', accent: '#f2d9d4' },
  { name: 'Verde', main: '#1fae7a', light: '#7fe0b8', accent: '#d8f5e8' },
  { name: 'Roxo', main: '#8a5cc6', light: '#c4a6ec', accent: '#f08a3c' },
];
export const ALLIANCE_NAMES = ['A', 'B', 'C', 'D'];
/** Slots padrão: 2 jogadores (cada um na sua aliança). */
export function defaultSlots(f0: Faction, f1: Faction, d: Difficulty = 'normal'): Slot[] {
  const f2: Faction[] = ['viboras', 'boreal'];
  return [
    { active: true, type: 'human', faction: f0, alliance: 0 },
    { active: true, type: 'ai', faction: f1, alliance: 1, difficulty: d },
    { active: false, type: 'empty', faction: f2[0], alliance: 2, difficulty: d },
    { active: false, type: 'empty', faction: f2[1], alliance: 3, difficulty: d },
  ];
}
export type Armor = 'inf' | 'veh' | 'bld' | 'air';
export type Faction = 'solar' | 'ferro' | 'boreal' | 'viboras' | 'uk' | 'italia';
/** exércitos da versão gratuita; os demais são da Edição Completa (src/premium/catalogo.ts) */
export const FREE_FACTIONS: Faction[] = ['solar', 'ferro', 'boreal', 'viboras'];
/** níveis com nome de patente: Soldado, Sargento, Capitão e General */
export type Difficulty = 'easy' | 'normal' | 'hard' | 'death';
export type Category = 'structure' | 'infantry' | 'vehicle' | 'air';
export type ProjectileKind = 'bullet' | 'rocket' | 'shell' | 'laser';
export type Targets = 'ground' | 'air' | 'both';
export type Kind =
  | 'conyard' | 'power' | 'refinery' | 'barracks' | 'factory' | 'turret' | 'aa' | 'radar' | 'lab' | 'helipad' | 'wall'
  | 'rifle' | 'rocket' | 'sniper' | 'buggy' | 'tank' | 'artillery' | 'prism' | 'heli' | 'harvester'
  | 'engineer' | 'apc' | 'cryo' | 'raider'
  | 'bunker' | 'cannon' | 'flamer' | 'commando' | 'flak' | 'mlrs' | 'jet' | 'bomber'
  | 'trench' | 'wire' | 'tanktrap' | 'mine'
  // Edição Completa
  | 'mortar' | 'medic' | 'moto' | 'titan' | 'croc' | 'semovente' | 'hospital' | 'workshop' | 'depot' | 'fortress';

export const KINDS: Kind[] = [
  'conyard', 'power', 'refinery', 'barracks', 'factory', 'turret', 'aa', 'radar', 'lab', 'helipad', 'wall',
  'rifle', 'rocket', 'sniper', 'buggy', 'tank', 'artillery', 'prism', 'heli', 'harvester',
  'engineer', 'apc', 'cryo', 'raider',
  'bunker', 'cannon', 'flamer', 'commando', 'flak', 'mlrs', 'jet', 'bomber',
  'trench', 'wire', 'tanktrap', 'mine',
  'mortar', 'medic', 'moto', 'titan', 'croc', 'semovente', 'hospital', 'workshop', 'depot', 'fortress', // novos sempre no fim: o índice vai na rede
];
export const CATEGORIES: Category[] = ['structure', 'infantry', 'vehicle', 'air'];

export interface Def {
  kind: Kind;
  name: string;
  desc: string;
  building: boolean;
  w: number; h: number;
  cost: number;
  buildTime: number;
  hp: number;
  power: number;
  req: Kind[];
  category: Category;
  producer?: Kind;
  only?: Faction;
  armor: Armor;
  speed: number;
  sight: number;
  range: number;
  damage: number;
  cooldown: number;
  vs: Record<Armor, number>;
  projectile: ProjectileKind;
  targets: Targets;
  splash: number;
  radius: number;
  /** defesa de campo andável (trincheira, arame, mina): não bloqueia a passagem */
  walk?: boolean;
  /** bloqueia só veículos (ouriço antitanque) */
  vblock?: boolean;
  /** construída em linha, arrastando o dedo (como o muro) */
  line?: boolean;
  /** só existe em partidas com a Edição Completa ligada (World.full) */
  full?: boolean;
  /** limite por exército ao mesmo tempo */
  max?: number;
  /** cura quem estiver perto: raio em tiles e vida por segundo */
  aura?: { r: number; hp: number; who: 'infantry' | 'vehicle' };
  /** créditos por segundo enquanto estiver de pé e com energia */
  trickle?: number;
}

const V = (inf: number, veh: number, bld: number, air = 0): Record<Armor, number> => ({ inf, veh, bld, air });
const B = {
  w: 1, h: 1, cost: 0, buildTime: 1, power: 0, req: [] as Kind[], speed: 0, sight: 5, range: 0, damage: 0, cooldown: 1,
  vs: V(1, 1, 1, 0), projectile: 'bullet' as ProjectileKind, targets: 'ground' as Targets, splash: 0, radius: 0,
};
type DefIn = Partial<Def> & Pick<Def, 'kind' | 'name' | 'desc' | 'building' | 'category' | 'armor' | 'hp'>;
const def = (d: DefIn): Def => ({ ...B, ...d });

export const DEFS: Record<Kind, Def> = {
  conyard: def({ kind: 'conyard', name: 'Quartel-General', desc: 'Coração da base: constrói as demais estruturas. Não pode ser vendido.', building: true, category: 'structure', armor: 'bld', hp: 1500, w: 3, h: 3, sight: 8 }),
  power: def({ kind: 'power', name: 'Gerador', desc: 'Gerador a diesel: +100 de energia. Sem energia a produção cai pela metade e o radar desliga.', building: true, category: 'structure', armor: 'bld', hp: 500, w: 2, h: 2, cost: 300, buildTime: 8, power: 100, req: ['conyard'], sight: 4 }),
  refinery: def({ kind: 'refinery', name: 'Refinaria', desc: 'Refina o petróleo bruto e o transforma em créditos. Vem com 1 Caminhão-Tanque grátis.', building: true, category: 'structure', armor: 'bld', hp: 800, w: 3, h: 2, cost: 600, buildTime: 14, power: -30, req: ['power'], sight: 5 }),
  barracks: def({ kind: 'barracks', name: 'Quartel', desc: 'Treina infantaria: fuzileiros, bazucas e atiradores de elite.', building: true, category: 'structure', armor: 'bld', hp: 600, w: 2, h: 2, cost: 400, buildTime: 10, power: -20, req: ['power'], sight: 5 }),
  factory: def({ kind: 'factory', name: 'Fábrica de Blindados', desc: 'Produz veículos: caminhões-tanque, jipes, tanques e artilharia.', building: true, category: 'structure', armor: 'bld', hp: 1000, w: 3, h: 2, cost: 800, buildTime: 16, power: -30, req: ['refinery'], sight: 5 }),
  turret: def({ kind: 'turret', name: 'Canhão Antitanque', desc: 'Canhão de 75 mm com escudo de aço, entrincheirado em sacos de areia. Perfura blindados à distância.', building: true, category: 'structure', armor: 'bld', hp: 450, cost: 350, buildTime: 9, power: -15, req: ['barracks'], sight: 8, range: 6.5, damage: 20, cooldown: 0.8, projectile: 'laser', vs: V(1, 0.9, 1, 0) }),
  aa: def({ kind: 'aa', name: 'Bateria Antiaérea', desc: 'Canhão antiaéreo de tiro rápido: só atinge aeronaves, com grande eficácia.', building: true, category: 'structure', armor: 'bld', hp: 380, cost: 400, buildTime: 10, power: -15, req: ['radar'], sight: 8, range: 7.5, damage: 16, cooldown: 0.45, projectile: 'rocket', targets: 'air', vs: V(0, 0, 0, 2) }),
  radar: def({ kind: 'radar', name: 'Central de Radar', desc: 'Antenas de radar e rádio: ampliam muito a visão do mapa e liberam tecnologia avançada.', building: true, category: 'structure', armor: 'bld', hp: 500, w: 2, h: 2, cost: 500, buildTime: 12, power: -40, req: ['barracks'], sight: 14 }),
  lab: def({ kind: 'lab', name: 'Centro de Pesquisa', desc: 'Engenheiros e projetistas: liberam unidades de elite e a evolução para o Nível 3.', building: true, category: 'structure', armor: 'bld', hp: 700, w: 2, h: 2, cost: 900, buildTime: 18, power: -50, req: ['factory', 'radar'], sight: 5 }),
  helipad: def({ kind: 'helipad', name: 'Aeródromo', desc: 'Pista e hangar: produz caças, aviões de ataque e bombardeiros.', building: true, category: 'structure', armor: 'bld', hp: 600, w: 2, h: 2, cost: 700, buildTime: 14, power: -30, req: ['factory', 'radar'], sight: 5 }),
  wall: def({ kind: 'wall', name: 'Muro Reforçado', desc: 'Bloqueia a passagem inimiga. Barato e resistente.', building: true, category: 'structure', armor: 'bld', hp: 450, cost: 60, buildTime: 2, req: ['barracks'], sight: 2, line: true }),

  trench: def({ kind: 'trench', name: 'Trincheira', desc: 'Vala com sacos de areia: a infantaria dentro dela recebe muito menos dano. Passável. Arraste para cavar em linha.', building: true, category: 'structure', armor: 'bld', hp: 320, cost: 40, buildTime: 1, req: ['barracks'], sight: 2, walk: true, line: true }),
  wire: def({ kind: 'wire', name: 'Arame Farpado', desc: 'Atrasa muito a infantaria inimiga. Blindados passam por cima e o arrancam.', building: true, category: 'structure', armor: 'bld', hp: 90, cost: 25, buildTime: 1, req: ['barracks'], sight: 1, walk: true, line: true }),
  tanktrap: def({ kind: 'tanktrap', name: 'Ouriço Antitanque', desc: 'Vigas de aço cruzadas: bloqueiam veículos, mas a infantaria passa e se abriga entre elas.', building: true, category: 'structure', armor: 'bld', hp: 600, cost: 50, buildTime: 1, req: ['factory'], sight: 1, vblock: true, line: true }),
  mine: def({ kind: 'mine', name: 'Mina Terrestre', desc: 'Invisível para o inimigo: explode quando um blindado ou soldado inimigo passa por cima.', building: true, category: 'structure', armor: 'bld', hp: 40, cost: 75, buildTime: 1, req: ['factory'], sight: 1, walk: true, line: true }),
  rifle: def({ kind: 'rifle', name: 'Infantaria', desc: 'Soldado de fuzil, barato e eficaz contra outra infantaria.', building: false, category: 'infantry', armor: 'inf', hp: 60, cost: 100, buildTime: 5, producer: 'barracks', req: ['barracks'], speed: 76, sight: 6, range: 4, damage: 6, cooldown: 0.5, radius: 8, targets: 'ground', vs: V(1, 0.16, 0.35, 0.6) }),
  rocket: def({ kind: 'rocket', name: 'Bazuca', desc: 'Lança-rojão portátil contra blindados e aviões em voo baixo. Frágil contra infantaria.', building: false, category: 'infantry', armor: 'inf', hp: 50, cost: 200, buildTime: 8, producer: 'barracks', req: ['barracks'], speed: 66, sight: 6.5, range: 6, damage: 32, cooldown: 1.6, radius: 8, projectile: 'rocket', targets: 'both', splash: 22, vs: V(0.4, 2, 0.8, 1.5) }),
  sniper: def({ kind: 'sniper', name: 'Atirador de Elite', desc: 'Alcance enorme e dano alto contra infantaria. Muito frágil.', building: false, category: 'infantry', armor: 'inf', hp: 60, cost: 300, buildTime: 9, producer: 'barracks', req: ['barracks', 'radar'], speed: 62, sight: 8, range: 8.5, damage: 48, cooldown: 1.7, radius: 8, vs: V(1.6, 0.2, 0.3, 0) }),
  buggy: def({ kind: 'buggy', name: 'Jipe Batedor', desc: 'Jipe 4x4 de reconhecimento com metralhadora .30. Rápido para flanquear.', building: false, category: 'vehicle', armor: 'veh', hp: 165, cost: 350, buildTime: 7, producer: 'factory', req: ['factory'], speed: 125, sight: 8, range: 4.5, damage: 7, cooldown: 0.35, radius: 11, targets: 'ground', vs: V(1.45, 0.3, 0.3, 0.5) }),
  tank: def({ kind: 'tank', name: 'Tanque Médio', desc: 'Espinha dorsal do exército: canhão de 75 mm e blindagem equilibrada, forte contra tudo no solo.', building: false, category: 'vehicle', armor: 'veh', hp: 320, cost: 600, buildTime: 14, producer: 'factory', req: ['factory'], speed: 70, sight: 6.5, range: 5.5, damage: 28, cooldown: 1.1, radius: 13, projectile: 'shell', splash: 28, vs: V(1.05, 1, 1, 0) }),
  artillery: def({ kind: 'artillery', name: 'Obuseiro Autopropulsado', desc: 'Exclusivo da Alemanha. Obuseiro de 105 mm sobre lagartas: bombardeio de longo alcance com dano em área.', building: false, category: 'vehicle', armor: 'veh', hp: 140, cost: 850, buildTime: 16, producer: 'factory', req: ['factory', 'radar'], only: 'ferro', speed: 45, sight: 7, range: 10, damage: 55, cooldown: 3, radius: 14, projectile: 'shell', splash: 46, vs: V(1.2, 1, 1.4, 0) }),
  prism: def({ kind: 'prism', name: 'Tanque Pesado', desc: 'Exclusivo dos Estados Unidos. Blindagem grossa e canhão de 90 mm que perfura qualquer tanque.', building: false, category: 'vehicle', armor: 'veh', hp: 520, cost: 1100, buildTime: 20, producer: 'factory', req: ['factory', 'lab'], only: 'solar', speed: 55, sight: 7, range: 6.5, damage: 48, cooldown: 1.3, radius: 15, projectile: 'laser', vs: V(0.8, 1.2, 1.2, 0) }),
  heli: def({ kind: 'heli', name: 'Avião de Ataque', desc: 'Avião a hélice de apoio aéreo: metralha e lança foguetes no solo. Só bazucas, antiaéreos e caças o atingem.', building: false, category: 'air', armor: 'air', hp: 180, cost: 900, buildTime: 16, producer: 'helipad', req: ['helipad'], speed: 110, sight: 8, range: 5, damage: 14, cooldown: 0.5, radius: 13, targets: 'both', vs: V(1.2, 0.8, 0.6, 1) }),
  engineer: def({ kind: 'engineer', name: 'Engenheiro', desc: 'Desarmado. Ordene-o a atacar uma construção inimiga para CAPTURÁ-LA (ele é consumido). Frágil: escolte-o.', building: false, category: 'infantry', armor: 'inf', hp: 45, cost: 350, buildTime: 9, producer: 'barracks', req: ['barracks', 'radar'], speed: 70, sight: 5, radius: 8, targets: 'ground', vs: V(0, 0, 0, 0) }),
  apc: def({ kind: 'apc', name: 'Meia-Lagarta', desc: 'Rodas na frente e lagartas atrás: leva até 5 soldados. Toque nela com infantaria selecionada para embarcar; use Descer para desembarcar. Desarmada.', building: false, category: 'vehicle', armor: 'veh', hp: 280, cost: 500, buildTime: 10, producer: 'factory', req: ['factory'], speed: 105, sight: 6, radius: 13, targets: 'ground', vs: V(0, 0, 0, 0) }),
  cryo: def({ kind: 'cryo', name: 'Caça-Tanques', desc: 'Exclusivo da União Soviética. Casamata blindada com canhão de 100 mm de curto alcance: arrasa tanques e infantaria de perto.', building: false, category: 'vehicle', armor: 'veh', hp: 620, cost: 1150, buildTime: 19, producer: 'factory', req: ['factory', 'lab'], only: 'boreal', speed: 52, sight: 6.5, range: 5, damage: 32, cooldown: 0.9, radius: 15, projectile: 'laser', vs: V(1.4, 1.1, 0.9, 0) }),
  raider: def({ kind: 'raider', name: 'Carro Blindado', desc: 'Exclusivo do Japão. Carro blindado de rodas, muito rápido, com foguetes contra blindados e aviões. Frágil.', building: false, category: 'vehicle', armor: 'veh', hp: 170, cost: 650, buildTime: 11, producer: 'factory', req: ['factory', 'radar'], only: 'viboras', speed: 150, sight: 8, range: 6, damage: 30, cooldown: 0.9, radius: 11, projectile: 'rocket', targets: 'both', splash: 14, vs: V(0.5, 1.8, 0.9, 1.05) }),
  bunker: def({ kind: 'bunker', name: 'Casamata', desc: 'Abrigo de concreto com metralhadora pesada. Ótimo contra infantaria, fraco contra blindados.', building: true, category: 'structure', armor: 'bld', hp: 650, cost: 300, buildTime: 7, req: ['barracks'], sight: 7, range: 5, damage: 9, cooldown: 0.3, vs: V(1.5, 0.3, 0.4, 0) }),
  cannon: def({ kind: 'cannon', name: 'Obuseiro Fixo', desc: 'Canhão pesado de longo alcance com dano em área. Protege a base contra blindados e artilharia.', building: true, category: 'structure', armor: 'bld', hp: 600, cost: 800, buildTime: 14, power: -30, req: ['radar'], sight: 10, range: 11, damage: 60, cooldown: 3.2, projectile: 'shell', splash: 40, vs: V(1, 1.1, 1.2, 0) }),
  flamer: def({ kind: 'flamer', name: 'Lança-Chamas', desc: 'Curto alcance e fogo em área: limpa trincheiras de infantaria e castiga construções.', building: false, category: 'infantry', armor: 'inf', hp: 110, cost: 250, buildTime: 7, producer: 'barracks', req: ['barracks'], speed: 66, sight: 5.5, range: 3.3, damage: 18, cooldown: 0.45, radius: 8, splash: 24, vs: V(1.8, 0.4, 1.4, 0) }),
  commando: def({ kind: 'commando', name: 'Comando', desc: 'Soldado de elite: elimina infantaria com poucos disparos e derruba construções rápido. Caro e lento para treinar.', building: false, category: 'infantry', armor: 'inf', hp: 280, cost: 1000, buildTime: 18, producer: 'barracks', req: ['barracks', 'lab'], speed: 82, sight: 8, range: 6.5, damage: 40, cooldown: 0.6, radius: 8, targets: 'ground', vs: V(3, 0.5, 2.5, 0.5) }),
  flak: def({ kind: 'flak', name: 'Antiaéreo Autopropulsado', desc: 'Canhões automáticos de 20 mm sobre lagartas: só atingem aeronaves. Acompanhe o exército para protegê-lo do ar.', building: false, category: 'vehicle', armor: 'veh', hp: 260, cost: 600, buildTime: 11, producer: 'factory', req: ['factory'], speed: 80, sight: 9, range: 8, damage: 14, cooldown: 0.3, radius: 13, targets: 'air', vs: V(0, 0, 0, 2.2) }),
  mlrs: def({ kind: 'mlrs', name: 'Lança-Foguetes Múltiplo', desc: 'Caminhão com trilhos de foguetes: salvas de longo alcance que arrasam construções e tropas agrupadas.', building: false, category: 'vehicle', armor: 'veh', hp: 260, cost: 800, buildTime: 14, producer: 'factory', req: ['factory', 'radar'], speed: 58, sight: 7, range: 9.5, damage: 40, cooldown: 2.1, radius: 14, projectile: 'rocket', splash: 30, vs: V(1.1, 1, 1.5, 0) }),
  jet: def({ kind: 'jet', name: 'Caça a Hélice', desc: 'Caça monomotor muito rápido com metralhadoras e foguetes. Caça blindados e outras aeronaves.', building: false, category: 'air', armor: 'air', hp: 140, cost: 1200, buildTime: 18, producer: 'helipad', req: ['helipad', 'radar'], speed: 190, sight: 9, range: 6, damage: 33, cooldown: 1.4, radius: 14, projectile: 'rocket', splash: 12, targets: 'both', vs: V(0.35, 1.5, 0.8, 1.4) }),
  bomber: def({ kind: 'bomber', name: 'Bombardeiro', desc: 'Quadrimotor pesado que despeja bombas em área. Devastador contra bases; indefeso contra caças.', building: false, category: 'air', armor: 'air', hp: 420, cost: 1600, buildTime: 26, producer: 'helipad', req: ['helipad', 'lab'], speed: 85, sight: 8, range: 3, damage: 120, cooldown: 3.5, radius: 18, projectile: 'shell', splash: 60, vs: V(0.45, 0.6, 2.4, 0) }),
  // ---------- Edição Completa ----------
  mortar: def({ kind: 'mortar', name: 'Morteiro', desc: 'Dupla com morteiro de 81 mm: granadas em arco que castigam tropas agrupadas e trincheiras. Indefeso de perto.', building: false, full: true, category: 'infantry', armor: 'inf', hp: 70, cost: 320, buildTime: 10, producer: 'barracks', req: ['barracks', 'factory'], speed: 56, sight: 7, range: 9, damage: 34, cooldown: 2.6, radius: 8, projectile: 'shell', splash: 40, vs: V(1.35, 0.45, 1.1, 0) }),
  medic: def({ kind: 'medic', name: 'Médico', desc: 'Desarmado. Procura sozinho os soldados feridos por perto, estanca o sangramento e devolve a vida deles.', building: false, full: true, category: 'infantry', armor: 'inf', hp: 70, cost: 250, buildTime: 9, producer: 'barracks', req: ['barracks'], speed: 80, sight: 6, radius: 8, max: 4, aura: { r: 2.2, hp: 7, who: 'infantry' }, vs: V(0, 0, 0, 0) }),
  moto: def({ kind: 'moto', name: 'Moto com Sidecar', desc: 'Motocicleta com metralhadora no carrinho lateral: a tropa mais rápida em terra. Ótima para reconhecer e caçar caminhões-tanque.', building: false, full: true, category: 'vehicle', armor: 'veh', hp: 115, cost: 250, buildTime: 5, producer: 'factory', req: ['factory'], speed: 165, sight: 9, range: 4.5, damage: 7, cooldown: 0.3, radius: 10, targets: 'ground', vs: V(1.5, 0.3, 0.25, 0.4) }),
  titan: def({ kind: 'titan', name: 'Tanque Superpesado', desc: 'Protótipo de mais de cem toneladas com canhão de 128 mm. Quase imparável de frente e muito lento. No máximo 2 por exército.', building: false, full: true, category: 'vehicle', armor: 'veh', hp: 1350, cost: 2400, buildTime: 34, producer: 'factory', req: ['factory', 'lab'], max: 2, speed: 34, sight: 7, range: 7.5, damage: 95, cooldown: 2.3, radius: 19, projectile: 'shell', splash: 36, vs: V(0.9, 1.45, 1.4, 0) }),
  croc: def({ kind: 'croc', name: 'Tanque Lança-Chamas', desc: 'Exclusivo do Reino Unido. Tanque de infantaria com lança-chamas no casco: limpa casamatas e trincheiras de perto.', building: false, full: true, category: 'vehicle', armor: 'veh', hp: 600, cost: 1100, buildTime: 19, producer: 'factory', req: ['factory', 'lab'], only: 'uk', speed: 50, sight: 6.5, range: 4.2, damage: 16, cooldown: 0.35, radius: 15, splash: 30, vs: V(1.9, 0.75, 1.6, 0) }),
  semovente: def({ kind: 'semovente', name: 'Canhão de Assalto', desc: 'Exclusivo da Itália. Blindado baixo e veloz com obus de 75 mm no casco: embosca tanques e recua antes da resposta.', building: false, full: true, category: 'vehicle', armor: 'veh', hp: 270, cost: 650, buildTime: 12, producer: 'factory', req: ['factory', 'radar'], only: 'italia', speed: 92, sight: 7, range: 6.4, damage: 42, cooldown: 1.5, radius: 13, projectile: 'shell', splash: 16, vs: V(0.75, 1.35, 1, 0) }),
  hospital: def({ kind: 'hospital', name: 'Hospital de Campanha', desc: 'Barracas da saúde: trata os feridos e devolve a vida da infantaria que estiver por perto.', building: true, full: true, category: 'structure', armor: 'bld', hp: 550, w: 2, h: 2, cost: 500, buildTime: 11, power: -15, req: ['barracks'], sight: 6, max: 2, aura: { r: 6.5, hp: 8, who: 'infantry' } }),
  workshop: def({ kind: 'workshop', name: 'Oficina', desc: 'Pátio com guindaste: conserta de graça os veículos que pararem por perto.', building: true, full: true, category: 'structure', armor: 'bld', hp: 700, w: 2, h: 2, cost: 700, buildTime: 13, power: -20, req: ['factory'], sight: 6, max: 2, aura: { r: 6, hp: 14, who: 'vehicle' } }),
  depot: def({ kind: 'depot', name: 'Depósito de Suprimentos', desc: 'Recebe comboios da retaguarda: rende 4 créditos por segundo, sem precisar de petróleo. Até 3 por exército.', building: true, full: true, category: 'structure', armor: 'bld', hp: 600, w: 2, h: 2, cost: 900, buildTime: 15, power: -25, req: ['refinery', 'radar'], sight: 5, max: 3, trickle: 4 }),
  fortress: def({ kind: 'fortress', name: 'Fortaleza Costeira', desc: 'Casamata de concreto com dois canhões de 152 mm. Alcança muito longe e aguenta bombardeio pesado. Até 2 por exército.', building: true, full: true, category: 'structure', armor: 'bld', hp: 1700, w: 2, h: 2, cost: 2200, buildTime: 28, power: -60, req: ['lab'], sight: 13, range: 13, damage: 90, cooldown: 4.4, projectile: 'shell', splash: 52, max: 2, vs: V(1, 1.15, 1.3, 0) }),
  harvester: def({ kind: 'harvester', name: 'Caminhão-Tanque', desc: 'Bombeia petróleo dos poços sozinho e leva à Refinaria.', building: false, category: 'vehicle', armor: 'veh', hp: 300, cost: 700, buildTime: 15, producer: 'factory', req: ['factory'], speed: 50, sight: 5, radius: 15 }),
};

export const STRUCTURES: Kind[] = ['power', 'refinery', 'barracks', 'factory', 'radar', 'turret', 'bunker', 'aa', 'cannon', 'wall', 'trench', 'wire', 'tanktrap', 'mine', 'lab', 'helipad', 'hospital', 'workshop', 'depot', 'fortress'];
/** defesas de campo (não contam para manter um jogador vivo nem viram alvo automático) */
export const FIELD: Kind[] = ['trench', 'wire', 'tanktrap', 'mine'];
export const INFANTRY: Kind[] = ['rifle', 'rocket', 'flamer', 'sniper', 'engineer', 'commando', 'mortar', 'medic'];
export const VEHICLES: Kind[] = ['harvester', 'buggy', 'apc', 'flak', 'tank', 'mlrs', 'artillery', 'prism', 'cryo', 'raider', 'croc', 'semovente', 'moto', 'titan'];
export const AIRCRAFT: Kind[] = ['heli', 'jet', 'bomber'];
export const COMBAT: Kind[] = ['rifle', 'rocket', 'sniper', 'buggy', 'tank', 'artillery', 'prism', 'heli', 'cryo', 'raider', 'flamer', 'commando', 'flak', 'mlrs', 'jet', 'bomber', 'mortar', 'medic', 'moto', 'titan', 'croc', 'semovente'];

export const HARVEST_CAP = 300;
export const HARVEST_RATE = 30;
export const UNLOAD_RATE = 100;
export const MAX_TECH = 3;
/** Vagas de aeronave: cada Heliponto abriga `base` aeronaves no nível 1 e ganha `perLevel` vaga a cada evolução. */
export const AIR_SLOTS = { base: 2, perLevel: 1 };
export const VET_KILLS = [0, 2, 5]; // abates para nível de veterania 1, 2, 3
export const VET_NAMES = ['Recruta', 'Veterano', 'Elite'];
export const PROJ_SPEED: Record<ProjectileKind, number> = { bullet: 520, rocket: 260, shell: 380, laser: 1100 };

export interface FactionDef {
  id: Faction; name: string; tagline: string;
  hpMul: number; speedMul: number; rangeMul: number; powerMul: number;
  /** multiplicador de ganho de cristal */ inc: number;
  /** superpoder: pulso orbital ou barragem de artilharia */ power: 'pulse' | 'barrage';
  role: string; perk: string; excl: string;
  main: string; light: string; dark: string; accent: string;
}
export const FACTIONS: Record<Faction, FactionDef> = {
  solar: {
    id: 'solar', name: 'Estados Unidos', tagline: 'Indústria e blindagem: +20% blindagem, +30% energia e o Tanque Pesado exclusivo.',
    hpMul: 1.2, speedMul: 0.92, rangeMul: 1, powerMul: 1.3, inc: 1.05, power: 'pulse', role: 'INDÚSTRIA · BLINDAGEM', perk: '+20% blindagem · +30% energia', excl: 'Exclusivo · Tanque Pesado · Bombardeio Aéreo',
    main: '#5d6238', light: '#8f9268', dark: '#2d301c', accent: '#ececdf',
  },
  ferro: {
    id: 'ferro', name: 'Alemanha', tagline: 'Blindados rápidos e artilharia: +20% velocidade e alcance, Obuseiro Autopropulsado exclusivo.',
    hpMul: 0.9, speedMul: 1.2, rangeMul: 1.2, powerMul: 1, inc: 1, power: 'barrage', role: 'MOBILIDADE · ALCANCE', perk: '+20% velocidade · +20% alcance', excl: 'Exclusivo · Obuseiro Autopropulsado · Barragem',
    main: '#a99561', light: '#cdbf92', dark: '#3f3a2c', accent: '#e8e8e8',
  },
  boreal: {
    id: 'boreal', name: 'União Soviética', tagline: 'Massa e resistência: +35% blindagem e +10% energia, porém lenta. Caça-Tanques exclusivo.',
    hpMul: 1.35, speedMul: 0.85, rangeMul: 1.05, powerMul: 1.1, inc: 1.05, power: 'pulse', role: 'RESISTÊNCIA · DEFESA', perk: '+35% blindagem · −15% velocidade', excl: 'Exclusivo · Caça-Tanques · Bombardeio Aéreo',
    main: '#4e5a36', light: '#7c8a5c', dark: '#232a18', accent: '#c8302a',
  },
  viboras: {
    id: 'viboras', name: 'Japão', tagline: 'Ataques rápidos: +15% de petróleo, tropas rápidas e leves. Carro Blindado exclusivo.',
    hpMul: 0.85, speedMul: 1.1, rangeMul: 1.1, powerMul: 1, inc: 1.15, power: 'barrage', role: 'ECONOMIA · EMBOSCADA', perk: '+15% petróleo · +10% velocidade e alcance', excl: 'Exclusivo · Carro Blindado · Barragem',
    main: '#86744a', light: '#b0a074', dark: '#3a3120', accent: '#c8302a',
  },
  // ---------- Edição Completa ----------
  uk: {
    id: 'uk', name: 'Reino Unido', tagline: 'Disciplina e pontaria: +15% blindagem e +15% alcance. Tanque Lança-Chamas exclusivo.',
    hpMul: 1.15, speedMul: 1, rangeMul: 1.15, powerMul: 1.1, inc: 1, power: 'pulse', role: 'DISCIPLINA · ALCANCE', perk: '+15% blindagem · +15% alcance', excl: 'Exclusivo · Tanque Lança-Chamas · Bombardeio Aéreo',
    main: '#5a5636', light: '#8c8760', dark: '#2b2918', accent: '#e8e2cf',
  },
  italia: {
    id: 'italia', name: 'Itália', tagline: 'Velocidade e improviso: +25% velocidade, com blindagem mais leve. Canhão de Assalto exclusivo.',
    hpMul: 0.9, speedMul: 1.25, rangeMul: 1, powerMul: 1, inc: 1, power: 'barrage', role: 'VELOCIDADE · IMPROVISO', perk: '+25% velocidade · −10% blindagem', excl: 'Exclusivo · Canhão de Assalto · Barragem',
    main: '#93865a', light: '#beb189', dark: '#39331f', accent: '#ece8dc',
  },
};

/** A IA ataca quando o exército pronto atinge um tamanho — sem cronômetro. */
/** `sub`: explicação curta no menu; `flank`: divide o ataque em duas frentes; `grace`: segundos de paz antes do 1º ataque (só na escaramuça); `cap`: ondas do tamanho mínimo */
export interface DiffDef { label: string; sub: string; flank?: boolean; cap?: boolean; grace: number; need: number; growth: number; frac: number; speed: number; income: number; think: number }
export const DIFFS: Record<Difficulty, DiffDef> = {
  easy: { label: 'Soldado', sub: 'Fácil', grace: 210, cap: true, need: 6, growth: 1.5, frac: 0.7, speed: 0.75, income: 0.75, think: 2 },
  normal: { label: 'Sargento', sub: 'Médio', grace: 130, need: 7, growth: 2, frac: 0.85, speed: 1, income: 1, think: 1 },
  hard: { label: 'Capitão', sub: 'Difícil', grace: 80, need: 8, growth: 2, frac: 1, speed: 1.4, income: 1.45, think: 0.6 },
  death: { label: 'General', sub: 'Morte', flank: true, grace: 25, need: 6, growth: 1, frac: 1, speed: 1.8, income: 2, think: 0.4 },
};

/** grama, deserto, neve (pinheiros) e outono (bosque); `town` troca os obstáculos por casas de barro */
export type Biome = 'grass' | 'desert' | 'snow' | 'autumn';
export interface MapDef { id: string; name: string; seed: number; rocks: number; unlockWins: number; desc: string; biome: Biome; water?: number; town?: boolean; /** só na Edição Completa */ full?: boolean }
export const MAPS: MapDef[] = [
  { id: 'planicie', name: 'Vale Verde', seed: 11, rocks: 40, unlockWins: 0, biome: 'grass', desc: 'Campos verdes com estrada central, ideal para começar.' },
  { id: 'crateras', name: 'Crateras de Ferro', seed: 23, rocks: 75, unlockWins: 1, biome: 'desert', desc: 'Obstáculos densos e rotas estreitas.' },
  { id: 'rio', name: 'Rio das Garças', seed: 51, rocks: 95, unlockWins: 2, biome: 'grass', water: 0.85, desc: 'Lagos e pontes naturais: o controle do centro decide.' },
  { id: 'dunas', name: 'Mar de Dunas', seed: 64, rocks: 60, unlockWins: 4, biome: 'desert', water: 0, desc: 'Deserto aberto com poucos abrigos: movimento rápido vence.' },
  { id: 'canions', name: 'Cânions do Sul', seed: 37, rocks: 110, unlockWins: 3, biome: 'desert', desc: 'Labirinto de rochas: defesa vale ouro.' },
  { id: 'neve', name: 'Frente Gelada', seed: 77, rocks: 90, unlockWins: 0, biome: 'snow', water: 0.5, desc: 'Inverno no norte: pinheiros dão abrigo e o campo aberto mata.' },
  { id: 'outono', name: 'Bosque de Outono', seed: 88, rocks: 105, unlockWins: 0, biome: 'autumn', desc: 'Mata densa de folhas secas: emboscadas a cada clareira.' },
  { id: 'vilarejo', name: 'Vilarejo do Deserto', seed: 99, rocks: 95, unlockWins: 0, biome: 'desert', water: 0, town: true, desc: 'Casas de barro e becos estreitos: luta de rua, casa por casa.' },
  { id: 'costa', name: 'Costa da Normandia', seed: 144, rocks: 80, unlockWins: 0, biome: 'grass', water: 0.95, full: true, desc: 'Charcos e canais atrás da praia: quem segura as passagens segura o front.' },
  { id: 'alpes', name: 'Passo dos Alpes', seed: 131, rocks: 140, unlockWins: 0, biome: 'snow', water: 0.12, full: true, desc: 'Desfiladeiros gelados entre pinheiros: caminhos estreitos e muita emboscada.' },
  { id: 'cidade', name: 'Cidade em Ruínas', seed: 207, rocks: 120, unlockWins: 0, biome: 'autumn', water: 0, town: true, full: true, desc: 'Quarteirões bombardeados: cada esquina é uma trincheira.' },
];

export type Role = 'solo' | 'host' | 'guest';
export interface MatchOpts {
  difficulty: Difficulty;
  faction: Faction;          // facção do jogador local
  enemyFaction?: Faction;    // exército inimigo (escolhido no menu ou online)
  credits?: number; noSuper?: boolean; noFog?: boolean;
  /** conteúdo da Edição Completa liberado para todos na partida (vale o que o anfitrião tem) */
  full?: boolean;
  /** partida salva a retomar */
  resume?: import('./premium/SaveGame').SavedGame;
  mapId: string;
  role: Role;
  /** 4 slots (ativos ou não). Ausente = partida clássica de 2 jogadores. */
  slots?: Slot[];
  /** 64 (padrão), 96 ou 128 (Enorme); com 3–4 jogadores o mínimo é 96. */
  mapSize?: MapSize;
  /** time controlado por este aparelho (online: o do convidado) */
  myTeam?: Team;
  mission?: import('./campaign/missions').Mission;
  onNext?: (m: import('./campaign/missions').Mission) => void;
  net?: import('./systems/Net').NetSession;
  /** código desta partida online: os dois lados o informam ao ranking */
  mid?: string;
  onExit: () => void;
}

