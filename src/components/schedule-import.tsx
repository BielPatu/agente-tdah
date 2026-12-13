'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { ClassroomSuggestion } from '@/components/classroom-ui';
import { ClassReviewCard, ClassReviewEditor, needsReview } from '@/components/scan/class-review';
import { CropEditor } from '@/components/scan/crop-editor';
import { ActionButton, Card, colors, PageHeader, Screen, themedStyles } from '@/components/mvp-ui';
import {
  sortEvents,
  useSchedule,
  WEEKDAY_LABELS,
  WEEKDAYS,
  type AnalyzeAgendaResponse,
  type ClassEvent,
} from '@/lib/schedule';
import {
  captureWithCamera,
  cropImage,
  isDocumentScannerAvailable,
  isScannerAvailable,
  pickFromGallery,
  pickPdf,
  readOnDevice,
  rotateImage,
  toUploadableBase64,
  type CropRect,
  type SourceImage,
} from '@/lib/scanner/device';
import type { DraftClass } from '@/lib/scanner/types';
import { suggestCourse, useClassroom } from '@/lib/classroom';
import { subjectKey } from '@/lib/schedule-model';
import { useThemeMode } from '@/lib/theme';

type Step = 'source' | 'adjust' | 'reading' | 'review';
/** 'device' = read on the phone (free, private). 'ai' = Gemini on our server (opt-in). */
type ReadMethod = 'device' | 'ai';

/**
 * The AI reader needs the /api/agenda/analyze server. It runs with the dev server; standalone
 * builds only offer it when built with EXPO_PUBLIC_AI_READER=on (and a deployed server origin).
 */
const isAiReaderEnabled = __DEV__ || process.env.EXPO_PUBLIC_AI_READER === 'on';

const STEP_NUMBER: Record<Step, number> = { source: 1, adjust: 2, reading: 2, review: 3 };

async function analyzeWithAi(image: SourceImage) {
  const { base64, mimeType } = await toUploadableBase64(image);
  // Relative URL hits the Expo dev server in development. For production native
  // builds, set the expo-router plugin `origin` in app.json to the deployed server.
  const response = await fetch('/api/agenda/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64: base64, mimeType }),
  });
  const data = (await response.json()) as AnalyzeAgendaResponse;
  if ('error' in data) throw new Error(data.error);
  return data;
}

function messageOf(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function toClassEvent({ uncertain: _u, issues: _i, ...event }: DraftClass): ClassEvent {
  return event;
}

/**
 * Reads the timetable from a print, a photo or a PDF and saves the reviewed classes. Used by the
 * "Nova grade" screen and by the first-run setup.
 */
export function ScheduleImport({
  cancelLabel,
  onCancel,
  onSaved,
}: {
  /** The quiet button on the first screen ("Cancelar", "Voltar"…). */
  cancelLabel: string;
  onCancel: () => void;
  /** After the classes were saved. */
  onSaved?: () => void;
}) {
  useThemeMode();
  const { completeSetup } = useSchedule();
  const classroom = useClassroom();
  // Classroom class chosen per subject in the review. Not chosen yet: suggested by name.
  const [courseChoice, setCourseChoice] = useState<Record<string, string | null>>({});
  const courseIdFor = (title: string) => {
    const key = subjectKey(title);
    return key in courseChoice ? courseChoice[key] : (suggestCourse(title, classroom.courses)?.id ?? null);
  };
  const courseName = (title: string) =>
    classroom.courses.find((course) => course.id === courseIdFor(title))?.name;
  const [step, setStep] = useState<Step>('source');
  const [pages, setPages] = useState<SourceImage[]>([]);
  const [pageCount, setPageCount] = useState(0);
  const [pageIndex, setPageIndex] = useState(0);
  /** The page after rotation; cropping happens right before reading. */
  const [image, setImage] = useState<SourceImage | null>(null);
  const [readImage, setReadImage] = useState<SourceImage | null>(null);
  const [method, setMethod] = useState<ReadMethod>('device');
  const [classes, setClasses] = useState<DraftClass[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [editing, setEditing] = useState<DraftClass | 'new' | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // ---------- stage 1 ----------

  function openImages(next: SourceImage[], total = next.length) {
    setPages(next);
    setPageCount(total);
    setPageIndex(0);
    setImage(next[0]);
    setError('');
    if (isScannerAvailable) {
      setStep('adjust');
    } else {
      // Expo Go / web: no on-device reader in this build, only the AI reader.
      void read(next[0], 'ai');
    }
  }

  async function acquire(source: 'camera' | 'gallery' | 'pdf') {
    setError('');
    setBusy(true);
    try {
      if (source === 'pdf') {
        const pdf = await pickPdf();
        if (pdf) openImages(pdf.pages, pdf.pageCount);
      } else {
        const picked = source === 'camera' ? await captureWithCamera() : await pickFromGallery();
        if (picked) openImages([picked]);
      }
    } catch (e) {
      setError(messageOf(e, 'Não foi possível abrir esse arquivo. Tente outro.'));
    } finally {
      setBusy(false);
    }
  }

  // ---------- stage 2 ----------

  function choosePage(index: number) {
    setPageIndex(index);
    setImage(pages[index]);
  }

  async function rotate() {
    if (!image) return;
    setBusy(true);
    try {
      setImage(await rotateImage(image));
    } catch (e) {
      setError(messageOf(e, 'Não foi possível girar a imagem.'));
    } finally {
      setBusy(false);
    }
  }

  async function confirmCrop(crop: CropRect) {
    if (!image) return;
    setBusy(true);
    try {
      const cropped = await cropImage(image, crop);
      await read(cropped, 'device');
    } catch (e) {
      setError(messageOf(e, 'Não foi possível recortar a imagem.'));
    } finally {
      setBusy(false);
    }
  }

  // ---------- stages 3–6 ----------

  async function read(target: SourceImage, nextMethod: ReadMethod) {
    setError('');
    setReadImage(target);
    setMethod(nextMethod);
    setStep('reading');
    try {
      if (nextMethod === 'device') {
        const outcome = await readOnDevice(target);
        setClasses(outcome.classes);
        setWarnings(outcome.warnings);
      } else {
        const result = await analyzeWithAi(target);
        const stamp = Date.now();
        setClasses(
          sortEvents(
            result.events.map((event, index) => ({ ...event, id: `${stamp}-${index}` })),
          ).map((event) => ({ ...event, uncertain: [], issues: [] })),
        );
        setWarnings(result.warnings);
      }
      setStep('review');
    } catch (e) {
      setError(messageOf(e, 'Não foi possível ler a imagem agora. Tente de novo.'));
      setStep(isScannerAvailable ? 'adjust' : 'source');
    }
  }

  // ---------- stage 7 ----------

  function saveEdit(item: DraftClass, courseId: string | null) {
    setCourseChoice((current) => ({ ...current, [subjectKey(item.title)]: courseId }));
    setClasses((current) => {
      const exists = current.some((c) => c.id === item.id);
      const next = exists ? current.map((c) => (c.id === item.id ? item : c)) : [...current, item];
      return next;
    });
    setEditing(null);
  }

  function removeClass(id: string) {
    setClasses((current) => current.filter((c) => c.id !== id));
    setEditing(null);
  }

  async function save() {
    setError('');
    setIsSaving(true);
    try {
      // Each subject's Classroom class (chosen or suggested), then its coursework comes in.
      if (classroom.connected) {
        const titles = [...new Map(classes.map((c) => [subjectKey(c.title), c.title])).values()];
        for (const title of titles) {
          const courseId = courseIdFor(title);
          if (courseId) await classroom.linkSubject(title, courseId);
        }
      }
      await completeSetup(sortEvents(classes.map(toClassEvent)));
      if (classroom.connected) {
        classroom.syncActivities().catch((e) => console.warn('[setup] classroom sync failed', e));
      }
      onSaved?.();
    } catch (e) {
      console.error('[setup] failed to save schedule', e);
      setError('Não foi possível salvar agora. Tente de novo.');
      setIsSaving(false);
    }
  }

  function startOver() {
    setPages([]);
    setImage(null);
    setReadImage(null);
    setClasses([]);
    setWarnings([]);
    setError('');
    setStep('source');
  }

  const toCheck = classes.filter(needsReview).length;

  return (
    <Screen>
      <View style={styles.progressRow}>
        <Text style={styles.progressText}>Passo {STEP_NUMBER[step]} de 3</Text>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${(STEP_NUMBER[step] / 3) * 100}%` }]} />
        </View>
      </View>

      {step === 'source' ? (
        <>
          <PageHeader
            eyebrow="CONFIGURAÇÃO"
            title="Vamos montar sua semana"
            subtitle={
              isScannerAvailable
                ? 'Mostre sua grade de aulas. A leitura acontece no seu celular: a imagem não sai dele.'
                : 'Envie um print da sua grade de aulas. A gente lê e monta sua agenda para você revisar.'
            }
          />

          <ClassroomSuggestion />

          <Card>
            <Text style={styles.cardTitle}>Dicas para uma boa leitura</Text>
            <Tip text="Mostre a semana inteira, com os dias e horários visíveis." />
            <Tip text="Print do portal da faculdade é melhor que foto. PDF exportado também funciona." />
            <Tip text="Se tiver legenda com nomes das disciplinas e professores, inclua." />
          </Card>

          {isScannerAvailable ? (
            <>
              <ActionButton
                label={busy ? 'Abrindo…' : 'Escolher print da galeria'}
                disabled={busy}
                onPress={() => acquire('gallery')}
              />
              <ActionButton
                label={isDocumentScannerAvailable ? 'Escanear com a câmera' : 'Fotografar a grade'}
                variant="secondary"
                disabled={busy}
                onPress={() => acquire('camera')}
              />
              <ActionButton
                label="Importar PDF"
                variant="secondary"
                disabled={busy}
                onPress={() => acquire('pdf')}
              />
            </>
          ) : (
            <ActionButton
              label="Escolher print da galeria"
              disabled={busy}
              onPress={() => acquire('gallery')}
            />
          )}

          {error ? (
            <Text accessibilityRole="alert" style={styles.errorText}>
              {error}
            </Text>
          ) : null}

          <ActionButton label={cancelLabel} variant="quiet" disabled={isSaving} onPress={onCancel} />
        </>
      ) : null}

      {step === 'adjust' && image ? (
        <>
          <PageHeader eyebrow="AJUSTE" title="Enquadre a grade" />
          {pages.length > 1 ? (
            <View style={styles.pageRow}>
              {pages.map((page, index) => (
                <Pressable
                  key={page.uri}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: index === pageIndex }}
                  onPress={() => choosePage(index)}
                  style={[styles.pageChip, index === pageIndex ? styles.pageChipSelected : null]}>
                  <Text style={[styles.pageChipText, index === pageIndex ? styles.pageChipTextSelected : null]}>
                    Página {index + 1}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {pageCount > pages.length ? (
            <Text style={styles.bodyText}>
              Mostrando as {pages.length} primeiras de {pageCount} páginas.
            </Text>
          ) : null}
          <CropEditor image={image} busy={busy} onRotate={rotate} onConfirm={confirmCrop} />
          {error ? (
            <Text accessibilityRole="alert" style={styles.errorText}>
              {error}
            </Text>
          ) : null}
          <ActionButton label="Escolher outra imagem" variant="quiet" disabled={busy} onPress={startOver} />
        </>
      ) : null}

      {step === 'reading' ? (
        <Card style={styles.readingCard}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text accessibilityRole="header" style={styles.cardTitle}>
            Lendo sua agenda…
          </Text>
          <Text style={styles.bodyText}>
            {method === 'device'
              ? 'No seu celular, sem enviar a imagem. Você vai revisar tudo antes de salvar.'
              : 'Isso costuma levar alguns segundos. Você vai poder revisar tudo antes de salvar.'}
          </Text>
        </Card>
      ) : null}

      {step === 'review' ? (
        <>
          <PageHeader
            eyebrow="REVISÃO"
            title={classes.length ? 'Confira suas aulas' : 'Não encontramos aulas'}
            subtitle={
              classes.length
                ? toCheck
                  ? 'Toque nas aulas marcadas em amarelo para conferir. Você também pode editar qualquer outra.'
                  : 'Toque numa aula para editar ou remover.'
                : 'Ajuste o recorte para mostrar só a tabela, ou adicione as aulas à mão.'
            }
          />

          {warnings.length ? (
            <Card style={styles.warningCard}>
              {warnings.map((warning) => (
                <Text key={warning} style={styles.bodyText}>
                  • {warning}
                </Text>
              ))}
            </Card>
          ) : null}

          {WEEKDAYS.map((day) => {
            const dayClasses = sortEvents(classes.filter((c) => c.weekday === day));
            if (!dayClasses.length) return null;
            return (
              <Card key={day}>
                <Text style={styles.dayTitle}>{WEEKDAY_LABELS[day]}</Text>
                {dayClasses.map((item) => (
                  <ClassReviewCard
                    key={item.id}
                    item={item}
                    courseName={courseName(item.title)}
                    onPress={() => setEditing(item)}
                  />
                ))}
              </Card>
            );
          })}

          <ActionButton label="Adicionar aula que faltou" variant="secondary" onPress={() => setEditing('new')} />

          {classes.length ? (
            <ActionButton
              label={
                isSaving
                  ? 'Salvando…'
                  : `Salvar ${classes.length} ${classes.length === 1 ? 'aula' : 'aulas'} na agenda`
              }
              disabled={isSaving}
              onPress={save}
            />
          ) : null}
          {toCheck && classes.length ? (
            <Text style={styles.footnote}>
              {toCheck === 1 ? '1 aula ainda está marcada' : `${toCheck} aulas ainda estão marcadas`} para
              conferir. Dá para salvar assim e corrigir depois na Agenda.
            </Text>
          ) : null}
          {error ? (
            <Text accessibilityRole="alert" style={styles.errorText}>
              {error}
            </Text>
          ) : null}

          {isScannerAvailable && image ? (
            <ActionButton
              label="Ajustar recorte e ler de novo"
              variant="quiet"
              disabled={isSaving}
              onPress={() => setStep('adjust')}
            />
          ) : null}
          <ActionButton label="Usar outra imagem" variant="quiet" disabled={isSaving} onPress={startOver} />
          {isAiReaderEnabled && method === 'device' && !classes.length && readImage ? (
            <>
              <ActionButton
                label="Tentar a leitura com IA"
                variant="quiet"
                disabled={isSaving}
                onPress={() => read(readImage, 'ai')}
              />
              <Text style={styles.footnote}>
                A leitura com IA envia a imagem recortada para o nosso servidor.
              </Text>
            </>
          ) : null}
        </>
      ) : null}

      {editing ? (
        <ClassReviewEditor
          item={editing === 'new' ? null : editing}
          courseId={editing === 'new' ? null : courseIdFor(editing.title)}
          onCancel={() => setEditing(null)}
          onSave={saveEdit}
          onRemove={removeClass}
        />
      ) : null}
    </Screen>
  );
}

function Tip({ text }: { text: string }) {
  return (
    <View style={styles.tipRow}>
      <View style={styles.tipDot} />
      <Text style={[styles.bodyText, styles.tipText]}>{text}</Text>
    </View>
  );
}

const styles = themedStyles(() => ({
  progressRow: {
    gap: 8,
    marginTop: 8,
  },
  progressText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.border,
    overflow: 'hidden',
  },
  progressFill: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
  cardTitle: {
    color: colors.ink,
    fontSize: 18,
    fontWeight: '700',
  },
  bodyText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
  },
  footnote: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  tipRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
  },
  tipDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 7,
    backgroundColor: colors.primary,
  },
  tipText: {
    flex: 1,
  },
  pageRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pageChip: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pageChipSelected: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  pageChipText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '600',
  },
  pageChipTextSelected: {
    color: colors.primary,
    fontWeight: '700',
  },
  errorText: {
    color: colors.accent,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  readingCard: {
    alignItems: 'center',
    paddingVertical: 32,
    marginTop: 40,
  },
  warningCard: {
    backgroundColor: colors.yellow,
    borderColor: colors.sand,
    gap: 6,
  },
  dayTitle: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
}));
