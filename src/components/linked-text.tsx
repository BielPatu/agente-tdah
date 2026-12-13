'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { Linking, Pressable, Text, View, type StyleProp, type TextStyle } from 'react-native';

import { colors, themedStyles } from '@/components/mvp-ui';

// Any address written in the app (notes, details, places) is a tappable link: with "https://",
// with "www." or a bare "site.com.br/…".
const URL_PATTERN =
  /\b(?:https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|net|org|edu|gov|br|io|app|dev|me|co|info|link|ly|gl|page)(?:\.[a-z]{2})?(?:[/?#][^\s<>"']*)?)(?![\w@])/gi;

/** Sentence punctuation right after a link isn't part of it. */
const TRAILING = /[).,;:!?\]]+$/;

export type TextPart = { text: string; url?: string };

/** Splits the text into plain pieces and links (with the address to open). */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index ?? 0;
    const raw = match[0];
    // "nome@site.com" is an e-mail, not a link.
    if (start > 0 && text[start - 1] === '@') continue;
    const link = raw.replace(TRAILING, '');
    if (!link) continue;
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ text: link, url: /^https?:\/\//i.test(link) ? link : `https://${link}` });
    last = start + link.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/** Text whose addresses open in the browser (or their app) when tapped. */
export function LinkedText({
  children,
  style,
  linkStyle,
  numberOfLines,
}: {
  children: string;
  style?: StyleProp<TextStyle>;
  linkStyle?: StyleProp<TextStyle>;
  numberOfLines?: number;
}) {
  const parts = splitLinks(children);
  if (!parts.some((part) => part.url)) {
    return (
      <Text style={style} numberOfLines={numberOfLines}>
        {children}
      </Text>
    );
  }
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {parts.map((part, index) =>
        part.url ? (
          <Text
            key={index}
            accessibilityRole="link"
            onPress={() =>
              Linking.openURL(part.url!).catch((error) => console.warn('[links] could not open', error))
            }
            style={[{ color: colors.primary, textDecorationLine: 'underline' }, linkStyle]}>
            {part.text}
          </Text>
        ) : (
          part.text
        ),
      )}
    </Text>
  );
}

/** "docs.google.com" from a link, for its button. */
export function linkHost(url: string) {
  return url.replace(/^https?:\/\//i, '').split(/[/?#]/)[0].replace(/^www\./, '');
}

/** One button per saved link ("🔗 site.com ↗"), opening it. Nothing when there are none. */
export function LinkButtons({ links }: { links?: string[] }) {
  if (!links?.length) return null;
  return (
    <View style={linkStyles.row}>
      {links.map((link) => (
        <Pressable
          key={link}
          accessibilityRole="link"
          accessibilityLabel={`Abrir ${linkHost(link)}`}
          onPress={() => Linking.openURL(link).catch((error) => console.warn('[links] could not open', error))}
          style={({ pressed }) => [linkStyles.button, pressed ? linkStyles.pressed : null]}>
          <Text style={linkStyles.text} numberOfLines={1}>
            🔗 {linkHost(link)} ↗
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const linkStyles = themedStyles(() => ({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  button: {
    maxWidth: '100%',
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: colors.primarySoft,
  },
  text: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.75,
  },
}));
