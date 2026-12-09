import { NativeTabs } from 'expo-router/native-tabs';
import { colors } from '@/components/mvp-ui';

const inactiveColor = colors.silver;
const activeColor = colors.mint;

export default function AppTabs() {
  return (
    <NativeTabs
      backgroundColor={colors.navy}
      indicatorColor={colors.navySoft}
      rippleColor={colors.navySoft}
      tintColor={activeColor}
      // Android esconde os rótulos das abas inativas quando há 4+ abas ("auto").
      labelVisibilityMode="labeled"
      iconColor={{ default: inactiveColor, selected: activeColor }}
      labelStyle={{
        default: { color: inactiveColor, fontWeight: '600' },
        selected: { color: activeColor, fontWeight: '700' },
      }}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Icon sf="sun.max.fill" md="today" />
        <NativeTabs.Trigger.Label>Hoje</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="explore">
        <NativeTabs.Trigger.Icon sf="checklist" md="checklist" />
        <NativeTabs.Trigger.Label>Atividades</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="routine">
        <NativeTabs.Trigger.Icon sf="clock.fill" md="schedule" />
        <NativeTabs.Trigger.Label>Rotina</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="account">
        <NativeTabs.Trigger.Icon sf="calendar" md="calendar_month" />
        <NativeTabs.Trigger.Label>Agenda</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="profile">
        <NativeTabs.Trigger.Icon sf="person.crop.circle.fill" md="account_circle" />
        <NativeTabs.Trigger.Label>Perfil</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
