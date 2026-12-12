// The emoji that represents each thing in the app. Chosen by the student; when not, these.

export const DEFAULT_EMOJI = {
  sleep: '💤',
  meal: '🍎',
  breakfast: '☀️',
  lunch: '🥗',
  dinner: '🍳',
  focus: '⏳',
  subject: '📓',
  activity: '📋',
  event: '📅',
  block: '📌',
} as const;

export type EmojiKind = keyof typeof DEFAULT_EMOJI;

/** A meal's default: its own for breakfast, lunch and dinner; 🍎 for snacks. */
export function mealEmojiKind(kind: string): EmojiKind {
  return kind === 'breakfast' || kind === 'lunch' || kind === 'dinner' ? kind : 'meal';
}

/** The chosen emoji, or the kind's default. */
export function emojiOr(emoji: string | undefined | null, kind: EmojiKind): string {
  return emoji?.trim() || DEFAULT_EMOJI[kind];
}

/** Ready-made choices, by theme. */
export const EMOJI_GROUPS: { title: string; emojis: string[] }[] = [
  {
    title: 'Estudos',
    emojis: ['📓', '📚', '📖', '📝', '✏️', '🖊️', '📐', '📏', '🧮', '🔬', '🧪', '🧬', '🌍', '🗺️', '💻', '🧠', '🎓', '🏫'],
  },
  {
    title: 'Matérias',
    emojis: ['➗', '🔢', '📊', '📈', '⚛️', '🧲', '⚗️', '🌱', '🦠', '🩺', '⚖️', '🏛️', '📜', '🗣️', '🇧🇷', '🇺🇸', '🎨', '🎵'],
  },
  {
    title: 'Tarefas',
    emojis: ['📋', '✅', '📌', '📎', '🗂️', '📁', '📄', '🖨️', '📤', '📮', '🎯', '🚀', '⭐', '❗', '⚠️', '🔥', '💡', '🏆'],
  },
  {
    title: 'Rotina',
    emojis: ['💤', '😴', '🛌', '🌙', '☀️', '⏰', '⏳', '🧘', '🏋️', '🏃', '🚿', '🧹', '💼', '🚌', '🚗', '🏠', '💊', '🐶'],
  },
  {
    title: 'Comida',
    emojis: ['🍎', '🍌', '🥪', '🥗', '🍝', '🍲', '🍳', '🥞', '🍕', '🍔', '🍜', '🍱', '🥤', '☕', '🧃', '🍪', '🍫', '🍉'],
  },
  {
    title: 'Eventos',
    emojis: ['📅', '🗓️', '🎂', '🎉', '🎤', '🎬', '⚽', '🏀', '🎮', '✈️', '🏥', '🦷', '💇', '🛒', '👥', '❤️', '🎁', '🙏'],
  },
];

/**
 * Something typed in the "outro emoji" field, if it looks like one: short, and no letters,
 * digits or spaces (an emoji may be several characters long, e.g. flags and 👩‍💻).
 */
export function cleanEmoji(text: string): string | null {
  const value = text.trim();
  if (!value || value.length > 16) return null;
  if (/[\sA-Za-z0-9À-ÿ.,;:!?'"()[\]{}<>/\\|@#$%^&*+=_~`-]/.test(value)) return null;
  return value;
}
