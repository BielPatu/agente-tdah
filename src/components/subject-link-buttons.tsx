'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { Pressable, Text, View } from 'react-native';

import { colors, themedStyles } from '@/components/mvp-ui';
import { linkLabel, openSubjectLink, otherLinks, useSubjectLinks } from '@/lib/subject-links';

/** "🏫 Classroom", "📔 NotebookLM", "📁 Drive"… for a class, when its links were saved. Nothing otherwise. */
export function SubjectLinkButtons({ subject }: { subject: string | undefined }) {
  const links = useSubjectLinks().linksFor(subject);
  const all = [...(links.classroom ? [links.classroom] : []), ...otherLinks(links)];
  if (!all.length) return null;
  return (
    <View style={styles.row}>
      {all.map((url) => {
        const { name, icon } = linkLabel(url);
        return (
          <Pressable
            key={url}
            accessibilityRole="link"
            accessibilityLabel={`Abrir ${subject} no ${name}`}
            hitSlop={4}
            onPress={() => openSubjectLink(url)}
            style={({ pressed }) => [styles.button, pressed ? styles.pressed : null]}>
            <Text style={styles.text} numberOfLines={1}>
              {icon} {name} ↗
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = themedStyles(() => ({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  button: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pressed: {
    opacity: 0.7,
  },
  text: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
}));
