/**
 * Plan catalog. Today everyone is on the free plan and the paid plan is only a preview;
 * when billing exists, read the student's plan from it instead of `CURRENT_PLAN`.
 */
export type PlanId = 'free' | 'plus';

export type PlanFeature = {
  /** Emoji shown next to the feature. */
  icon: string;
  title: string;
  description: string;
};

export type Plan = {
  id: PlanId;
  name: string;
  tagline: string;
  features: PlanFeature[];
};

/** What is already in the app, for everyone. */
export const FREE_PLAN: Plan = {
  id: 'free',
  name: 'Gratuito',
  tagline: 'O essencial para organizar o seu dia.',
  features: [
    { icon: '📸', title: 'Grade pelo print', description: 'Lê o print da sua grade no próprio celular.' },
    { icon: '🏫', title: 'Google Classroom', description: 'Turmas, atividades e prazos importados.' },
    { icon: '📅', title: 'Agenda e Google Agenda', description: 'Disciplinas, eventos com repetição e sincronização.' },
    { icon: '✅', title: 'Atividades e prazos', description: 'Prioridade, links, atrasadas e histórico de entregas.' },
    { icon: '🎯', title: 'Plano de foco', description: 'Tempo de foco distribuído por prioridade e prazo.' },
    { icon: '🌙', title: 'Rotina com despertador', description: 'Sono, refeições, foco e itens seus, com alarme.' },
    { icon: '📈', title: 'Meu board', description: 'Constância, entregas no prazo e sua semana.' },
  ],
};

/**
 * The paid plan: what costs to run (AI, servers, people, more integrations) and goes beyond
 * organizing, into starting, studying and finishing.
 */
export const PLUS_PLAN: Plan = {
  id: 'plus',
  name: 'Atente Plus',
  tagline: 'Menos esforço para começar, mais apoio para terminar.',
  features: [
    {
      icon: '🧩',
      title: 'Quebra-tarefas com IA',
      description:
        'Transforma “fazer o TCC” em passos de 15 a 25 minutos, já encaixados nos seus horários de foco.',
    },
    {
      icon: '🔁',
      title: 'Replanejamento automático',
      description:
        'Perdeu um bloco ou o dia saiu do plano? A IA reorganiza a semana sem você refazer tudo, respeitando prazos e rotina.',
    },
    {
      icon: '📚',
      title: 'Estudo a partir do material da aula',
      description:
        'Envie PDFs, slides ou materiais do Classroom e receba resumo, flashcards e quiz, com revisão espaçada até a prova.',
    },
    {
      icon: '📝',
      title: 'Modo prova',
      description:
        'Informe a data e o conteúdo: o Atente monta o plano de estudo de trás para frente, com revisões e simulados.',
    },
    {
      icon: '🎙️',
      title: 'Aulas gravadas e transcritas',
      description:
        'Grave a aula e receba a transcrição, os pontos principais e as tarefas que o professor citou.',
    },
    {
      icon: '🗣️',
      title: 'Captura por voz',
      description:
        'Diga “prova de cálculo sexta às 10h” e vira atividade com matéria, prazo e lembrete.',
    },
    {
      icon: '👥',
      title: 'Foco em grupo (body doubling)',
      description:
        'Salas de foco ao vivo com outros estudantes, câmera opcional, e sessões guiadas com pausas.',
    },
    {
      icon: '🗂️',
      title: 'Projetos com marcos',
      description:
        'Defina a entrega final e o Atente calcula prazos intermediários de trás para frente.',
    },
    {
      icon: '🔔',
      title: 'Lembretes que aprendem com você',
      description:
        'Avisos no horário em que você costuma agir, contando deslocamento e preparo.',
    },
    {
      icon: '🤝',
      title: 'Rede de apoio',
      description:
        'Com a sua permissão, um resumo semanal para terapeuta, coach ou família, e relatório em PDF para consultas.',
    },
    {
      icon: '🔗',
      title: 'Mais integrações',
      description:
        'Moodle, Canvas, Microsoft Teams e Outlook, Notion, Todoist e Trello: tudo num só lugar.',
    },
    {
      icon: '☁️',
      title: 'Backup, computador e relógio',
      description:
        'Dados salvos na nuvem, versão para computador, widget na tela inicial e lembretes no smartwatch.',
    },
  ],
};

/** Everyone is on the free plan until billing exists. */
export const CURRENT_PLAN: PlanId = 'free';
