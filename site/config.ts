/**
 * Dados da venda. É o único arquivo para mexer quando mudar preço, chave ou contato.
 * Tudo aqui aparece no site: não coloque senha nem a chave que assina os códigos.
 */
export const LOJA = {
  /** endereço do servidor da loja (pasta loja/). '.' = o mesmo endereço do site. Sem servidor, o site usa a venda conferida à mão */
  api: '.',
  preco: 9.9,
  pix: { chave: 'bbrunno20@hotmail.com', /** até 25 letras, sem acento */ nome: 'BRUNNO ALMEIDA', /** até 15 letras, sem acento */ cidade: 'BRASILIA' },
  email: 'bbrunno18@yahoo.com.br',
  /** número com DDI e DDD, só dígitos (ex.: 5561999999999). Vazio = o botão de WhatsApp não aparece */
  whatsapp: '',
  /** o Decreto 7.962/2013 pede nome, CPF ou CNPJ e endereço do vendedor no site. Vazio = a linha não aparece */
  vendedor: { nome: 'Brunno Almeida', documento: '', endereco: '' },
};
export const JOGO = './jogar/';
