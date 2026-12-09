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

export const FREE_PLAN: Plan = {
  id: 'free',
  name: 'Gratuito',
  tagline: 'O essencial para organizar o seu dia.',
  features: [
    { icon: '📸', title: 'Grade pelo print', description: 'A IA lê o print da sua agenda acadêmica.' },
    { icon: '✅', title: 'Atividades e prazos', description: 'Com prioridade e lembretes.' },
    { icon: '🌙', title: 'Rotina', description: 'Sono, refeições e blocos de foco.' },
    { icon: '📅', title: 'Google Agenda', description: 'Suas aulas e prazos na agenda “Atente”.' },
  ],
};

export const PLUS_PLAN: Plan = {
  id: 'plus',
  name: 'Atente Plus',
  tagline: 'Menos esforço para começar, mais apoio para terminar.',
  features: [
    {
      icon: '🧩',
      title: 'Quebra-tarefas com IA',
      description:
        'Transforma “fazer o TCC” em passos de 15 a 25 minutos, com o primeiro passo bem fácil.',
    },
    {
      icon: '🗂️',
      title: 'Projetos com marcos',
      description:
        'Defina a entrega final e o Atente calcula prazos intermediários de trás para frente.',
    },
    {
      icon: '🎧',
      title: 'Sessões de foco guiadas',
      description: 'Timer com pausas, “body doubling” e um resumo gentil do que você fez.',
    },
    {
      icon: '🔔',
      title: 'Lembretes que aprendem com você',
      description:
        'Avisos no horário em que você costuma agir, com tempo de deslocamento e preparo.',
    },
    {
      icon: '🔗',
      title: 'Integrações',
      description:
        'Google Tasks, Google Classroom, Notion, Todoist e Trello: tudo chega num só lugar.',
    },
    {
      icon: '🔄',
      title: 'Agenda nos dois sentidos',
      description: 'Traz seus compromissos do Google Agenda para planejar o dia com tudo à vista.',
    },
    {
      icon: '📊',
      title: 'Revisão semanal',
      description: 'O que deu certo, o que ficou para trás e um plano simples para a semana.',
    },
    {
      icon: '☁️',
      title: 'Backup e vários aparelhos',
      description: 'Seus dados salvos na nuvem, no celular e no computador.',
    },
  ],
};

/** Everyone is on the free plan until billing exists. */
export const CURRENT_PLAN: PlanId = 'free';
