import { DEFS, FREE_FACTIONS, MAPS, type Faction, type Kind } from '../config';

/** O que faz parte da Edição Completa. O resto do jogo pergunta aqui em vez de repetir a lista. */
/** site do jogo (página de venda) */
export const SITE_URL = 'https://bbrunno18.github.io/frente-de-ferro/';
export const PRICE = 'R$ 9,90';
export const PERKS: { t: string; d: string }[] = [
  { t: 'Reino Unido e Itália', d: 'Dois exércitos novos para jogar ou enfrentar, cada um com blindado exclusivo e vozes próprias.' },
  { t: '10 missões novas', d: 'Duas campanhas inéditas: do desembarque na Normandia ao passo dos Alpes.' },
  { t: 'Tropas novas', d: 'Morteiro, médico, moto com sidecar e o tanque superpesado de 128 mm.' },
  { t: 'Construções novas', d: 'Hospital de campanha, oficina, depósito de suprimentos e fortaleza costeira.' },
  { t: '3 mapas novos', d: 'Costa da Normandia, Passo dos Alpes e Cidade em Ruínas.' },
  { t: 'Salvar e continuar', d: 'Guarde a partida no meio da batalha e volte quando quiser.' },
  { t: 'Criar salas', d: 'Convide até 3 amigos. Eles entram de graça e jogam com tudo liberado.' },
];
export const isFullFaction = (f: Faction) => !FREE_FACTIONS.includes(f);
export const isFullMap = (id: string) => !!MAPS.find(m => m.id === id)?.full;
export const isFullKind = (k: Kind) => !!DEFS[k].full;
