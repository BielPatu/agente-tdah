/**
 * Privacy policy and terms shown in the app. Bump LEGAL_VERSION whenever the meaning of either
 * text changes: everyone is asked to agree again on their next launch.
 *
 * TODO antes de publicar: preencher CONTROLLER com os dados reais e revisar com um advogado.
 */
export const LEGAL_VERSION = '2026-12-13';

export const CONTROLLER = {
  name: '[A PREENCHER: nome ou razão social do responsável pelo Atente]',
  document: '[A PREENCHER: CPF/CNPJ]',
  dpoEmail: '[A PREENCHER: e-mail do encarregado de dados]',
};

export type LegalSection = { title: string; body: string };

export const PRIVACY_POLICY: LegalSection[] = [
  {
    title: 'Quem cuida dos seus dados',
    body:
      `O controlador dos dados é ${CONTROLLER.name} (${CONTROLLER.document}). ` +
      `Fale com o encarregado de proteção de dados pelo e-mail ${CONTROLLER.dpoEmail}.`,
  },
  {
    title: 'Que dados o Atente usa',
    body:
      '• Conta Google: nome, e-mail e foto, para identificar você.\n' +
      '• Grade de aulas: disciplinas, dias, horários, salas, turmas e professores.\n' +
      '• Atividades: títulos, prazos e se foram entregues.\n' +
      '• Rotina: horários de sono, refeições e blocos de foco.\n' +
      '• Acompanhamento do dia: o que você marcou como feito ou pulado e o histórico usado no “Meu board” ' +
      '(entregas, prazos alterados, mudanças no plano de foco).\n' +
      '• Imagem da grade: lida no próprio aparelho. Só sai dele se você escolher a leitura com IA.',
  },
  {
    title: 'Dados sensíveis',
    body:
      'Informações sobre sono, foco, rotina e cumprimento de tarefas podem revelar aspectos da sua saúde, ' +
      'como o TDAH. Por isso só tratamos esses dados com o seu consentimento específico e destacado ' +
      '(LGPD, art. 11, I), que você pode revogar quando quiser no Perfil.',
  },
  {
    title: 'Para que usamos',
    body:
      'Para montar sua agenda, enviar lembretes, calcular seu tempo livre até cada prazo e mostrar seus ' +
      'indicadores no “Meu board”. Não vendemos seus dados, não fazemos publicidade e não tomamos decisões ' +
      'automatizadas sobre você.',
  },
  {
    title: 'Onde ficam',
    body:
      'No seu aparelho, em um banco de dados criptografado cuja chave fica no cofre do sistema ' +
      '(Android Keystore / iOS Keychain). O Atente não mantém um servidor com seus dados. ' +
      'O backup automático do Android está desligado para este app. Se você ativar o backup no Google Drive, ' +
      'uma cópia fica também numa pasta oculta do seu próprio Google Drive (veja abaixo).',
  },
  {
    title: 'Com quem compartilhamos',
    body:
      '• Google Sign-In: para você entrar com sua conta Google.\n' +
      '• Google Agenda (só se você ativar): títulos, horários, salas e prazos de aulas e atividades vão para ' +
      'uma agenda “Atente” na sua conta Google. Nada mais da sua conta é acessado.\n' +
      '• Google Drive (só se você ativar o backup): uma cópia de todos os dados do app (grade, atividades, rotina, ' +
      'acompanhamento do dia e histórico) vai para uma pasta oculta do seu Google Drive, reservada ao Atente. ' +
      'Ela serve para trazer tudo de volta quando você entrar com a mesma conta, em qualquer aparelho. O Atente ' +
      'não vê nem altera seus outros arquivos do Drive, e a cópia não passa por servidores nossos.\n' +
      '• Google Gemini (só se você escolher a leitura com IA): a imagem da grade é enviada para leitura, sem ' +
      'retenção pelo Google. O resultado fica temporariamente na memória do nosso servidor, identificado apenas ' +
      'por um código da imagem, para não cobrar duas vezes pela mesma leitura.\n' +
      '• Nager.Date (feriados na Agenda, se ligados): o app baixa a lista de feriados nacionais enviando só o ' +
      'código do país e o ano. Nenhum dado seu ou da sua conta é enviado. O país é sugerido pelo idioma da sua ' +
      'conta Google ou do aparelho, e você pode trocá-lo na Agenda.\n' +
      'Os servidores do Google podem ficar fora do Brasil (transferência internacional, LGPD art. 33), ' +
      'sob as garantias contratuais do Google.',
  },
  {
    title: 'Por quanto tempo',
    body:
      '• Histórico do “Meu board”: 90 dias; o que é mais antigo é apagado automaticamente.\n' +
      '• Todo o resto: até você apagar, sair da conta ou desinstalar o app — nesses casos tudo é removido do aparelho.\n' +
      '• Backup no Google Drive: até você desligar o backup escolhendo apagar a cópia, ou usar “Apagar meus dados”. ' +
      'Também dá para apagá-la nas configurações do Google Drive (Gerenciar apps).\n' +
      '• Eventos já enviados ao Google Agenda ficam na sua conta Google até você apagá-los por lá.',
  },
  {
    title: 'Seus direitos (LGPD, art. 18)',
    body:
      'No Perfil, em “Privacidade e dados”, você pode exportar uma cópia de tudo (acesso e portabilidade), ' +
      'apagar tudo, inclusive o backup no Google Drive, e revogar o consentimento (eliminação). Os dados podem ser corrigidos direto nas telas do app. ' +
      `Para qualquer outro pedido, escreva para ${CONTROLLER.dpoEmail}.`,
  },
  {
    title: 'Segurança',
    body:
      'Banco local criptografado, comunicação com o Google por conexão segura (HTTPS), acesso mínimo à sua ' +
      'conta Google e nenhum dado pessoal nos registros de erro do app.',
  },
  {
    title: 'Mudanças nesta política',
    body:
      `Versão de ${LEGAL_VERSION}. Se ela mudar, o Atente avisa e pede seu consentimento de novo antes de continuar.`,
  },
];

export const TERMS_OF_USE: LegalSection[] = [
  {
    title: 'O que é o Atente',
    body:
      'Um organizador de rotina acadêmica: grade de aulas, atividades, lembretes e acompanhamento pessoal. ' +
      'O uso é gratuito.',
  },
  {
    title: 'Não é um serviço de saúde',
    body:
      'O Atente não é dispositivo médico, não faz diagnóstico e não substitui acompanhamento profissional. ' +
      'Os indicadores do “Meu board” servem só para sua auto-observação.',
  },
  {
    title: 'Sua conta',
    body:
      'Você entra com sua conta Google e é responsável pelo uso do app no seu aparelho. ' +
      'Ao sair da conta, os dados dela são apagados do aparelho. Com o backup no Google Drive ligado, eles ' +
      'voltam quando você entrar de novo com a mesma conta.',
  },
  {
    title: 'Leituras automáticas',
    body:
      'A leitura da grade (no aparelho ou com IA) pode errar. Revise as aulas antes de confirmar; ' +
      'lembretes e cálculos de tempo livre dependem do que está cadastrado.',
  },
  {
    title: 'Uso adequado',
    body:
      'Não use o Atente para fins ilegais nem tente sobrecarregar ou burlar o serviço de leitura com IA, ' +
      'que tem limites de uso.',
  },
  {
    title: 'Responsabilidade',
    body:
      'O app é oferecido como está. Faremos o possível para que funcione bem, mas não respondemos por ' +
      'compromissos perdidos por falhas de lembrete, do aparelho ou de serviços de terceiros.',
  },
  {
    title: 'Lei aplicável',
    body:
      `Estes termos seguem as leis brasileiras, incluindo a LGPD e o Código de Defesa do Consumidor. Versão de ${LEGAL_VERSION}.`,
  },
];
