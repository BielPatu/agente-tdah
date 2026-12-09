import { TabList, TabSlot, TabTrigger, Tabs, type TabTriggerSlotProps } from 'expo-router/ui';
import { Pressable, StyleSheet, Text } from 'react-native';

import { colors } from '@/components/mvp-ui';

function TabButton({
  isFocused,
  label,
  ...props
}: Omit<TabTriggerSlotProps, 'ref'> & { label: string }) {
  return (
    <Pressable {...props} style={[styles.tab, isFocused && styles.tabActive]}>
      <Text style={[styles.label, isFocused && styles.labelActive]}>{label}</Text>
    </Pressable>
  );
}

export default function AppTabs() {
  return (
    <Tabs>
      <TabSlot style={{ height: '100%' }} />
      <TabList style={styles.list}>
        <TabTrigger name="home" href="/" asChild>
          <TabButton label="Hoje" />
        </TabTrigger>
        <TabTrigger name="explore" href="/explore" asChild>
          <TabButton label="Atividades" />
        </TabTrigger>
        <TabTrigger name="routine" href="/routine" asChild>
          <TabButton label="Rotina" />
        </TabTrigger>
        <TabTrigger name="account" href="/account" asChild>
          <TabButton label="Agenda" />
        </TabTrigger>
        <TabTrigger name="profile" href="/profile" asChild>
          <TabButton label="Perfil" />
        </TabTrigger>
      </TabList>
    </Tabs>
  );
}

const styles = StyleSheet.create({
  list: {
    backgroundColor: colors.navy,
    justifyContent: 'space-around',
    paddingVertical: 8,
    paddingHorizontal: 8,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 999,
  },
  tabActive: {
    backgroundColor: colors.navySoft,
  },
  label: {
    color: colors.silver,
    fontSize: 15,
    fontWeight: '600',
  },
  labelActive: {
    color: colors.mint,
    fontWeight: '700',
  },
});
