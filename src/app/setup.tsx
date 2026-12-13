import { ScheduleImport } from '@/components/schedule-import';
import { useSchedule } from '@/lib/schedule';

/** "Nova grade" (Agenda): sends a new timetable without deleting the classes added by hand. */
export default function SetupScreen() {
  const { cancelScheduleUpdate } = useSchedule();
  return <ScheduleImport cancelLabel="Cancelar" onCancel={cancelScheduleUpdate} />;
}
