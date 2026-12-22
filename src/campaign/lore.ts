/** História de origem da guerra: exibida no prólogo da campanha e em "A Origem da Guerra". */
export interface LoreCard { year: string; title: string; text: string; mood: 'calm' | 'warn' | 'dark' | 'fire' }

export const LORE: LoreCard[] = [
  { year: '1939', title: 'O Mundo em Guerra', mood: 'warn',
    text: 'A Alemanha invade a Polônia e a Europa volta a arder. Dois anos depois, o Japão ataca Pearl Harbor e a guerra se torna mundial: Estados Unidos e União Soviética de um lado, Alemanha e Japão do outro.' },
  { year: '1942', title: 'O Sangue da Guerra', mood: 'calm',
    text: 'Fábricas trocam carros por tanques e geladeiras por munição. O petróleo vira o sangue da guerra: quem não tem combustível não move um único blindado.' },
  { year: '1943', title: 'A Virada', mood: 'warn',
    text: 'Em Stalingrado e nas ilhas do Pacífico, a maré começa a mudar. Os poços e as refinarias viram alvos tão importantes quanto as capitais.' },
  { year: '1944', title: 'O Desembarque', mood: 'fire',
    text: 'Em junho, os Aliados desembarcam na Normandia; a leste, o Exército Vermelho avança. A Alemanha luta em duas frentes e cada campo de petróleo vale uma divisão.' },
  { year: '1945', title: 'A Última Frente', mood: 'dark',
    text: 'Cidades em ruínas, pontes cortadas, refinarias bombardeadas. Na Europa e na Manchúria, os comandantes travam as batalhas finais por cada poço, cada ponte, cada quilômetro.' },
  { year: '1945', title: 'Você no Comando', mood: 'fire',
    text: 'Você é o comandante chamado para a Frente de Ferro. Escolha seu exército, garanta o petróleo e decida as batalhas que encerram a maior guerra da história.' },
];

/** Lições da guerra (tela final do prólogo). */
export const BLAMES: string[] = [
  'Sem combustível, nenhum tanque se movia: o petróleo decidia batalhas.',
  'Colunas blindadas sem cobertura aérea eram presas fáceis.',
  'Infantaria em trincheiras resistia a quase tudo, menos à artilharia.',
  'Uma ponte intacta podia valer mais do que uma cidade inteira.',
];
