// Server-only route: POST /api/agenda/analyze
// Sends a screenshot of the student's academic agenda to Gemini and returns
// the weekly classes as structured JSON. GEMINI_API_KEY never reaches the app bundle.
//
// Token budget (measured on a real 5-day grid, 2026-11-14): ~1,270 tokens and ~6 s per call
// with the settings below, vs ~3,400 tokens / ~18 s with model defaults. If you change the
// prompt, schema, thinking level or resolution, re-measure: logs print usage for every call.

import {
  mergeConsecutiveClasses,
  WEEKDAYS,
  type AnalyzeAgendaResponse,
  type ClassEvent,
} from '@/lib/schedule-model';

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GEMINI_API_REVISION = '2026-05-20';
const DEFAULT_MODEL = 'gemini-3.8-flash';
/** 'low' cut ~1,500 thinking tokens per call with no accuracy loss in testing ('minimal' is unsupported). */
const THINKING_LEVEL = 'low';
/** 'medium' = ~530 image tokens (vs ~1,090 default) and still reads grid text reliably. */
const IMAGE_RESOLUTION = 'medium';
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
const MAX_BASE64_LENGTH = 14_000_000; // ~10 MB image, well under Gemini's 20 MB inline limit
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// Kept short on purpose: every word here is paid on every call.
const PROMPT = `Transcreva a grade de aulas semanal deste print.
1. Percorra todas as colunas de dias da grade, sem pular nenhuma.
2. Em "subjects", uma entrada por disciplina: abbr (texto da célula), name (nome completo da legenda), professor (só o nome dele/dela), code.
3. Em "events", junte células consecutivas da mesma disciplina no mesmo dia: subject = abbr, weekday, start/end "HH:MM" 24h, location (sala), class_group (turma).
Dias: 2ª=mon, 3ª=tue, 4ª=wed, 5ª=thu, 6ª=fri, sáb=sat, dom=sun. Não invente horários. Se não for uma grade, events vazio e explique em warnings (português).`;

// Names and professors live once in `subjects`; events only reference them by `subject`.
// This roughly halves output tokens and avoids the model looping while repeating long names.
const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    subjects: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          abbr: { type: 'string' },
          name: { type: 'string' },
          professor: { type: 'string' },
          code: { type: 'string' },
        },
        required: ['abbr', 'name'],
      },
    },
    events: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          subject: { type: 'string' },
          weekday: { type: 'string', enum: [...WEEKDAYS] },
          start: { type: 'string' },
          end: { type: 'string' },
          location: { type: 'string' },
          class_group: { type: 'string' },
        },
        required: ['subject', 'weekday', 'start', 'end'],
      },
    },
    warnings: { type: 'array', items: { type: 'string' } },
  },
  required: ['subjects', 'events', 'warnings'],
};

type AnalyzeResult = { events: Omit<ClassEvent, 'id'>[]; warnings: string[] };

// Same screenshot again (retry, double tap, re-running the wizard) = zero tokens.
// In-memory: survives until the server restarts; per instance if deployed to several.
// Stored on globalThis because the dev server re-evaluates this module on every request.
const CACHE_MAX_ENTRIES = 100;
const cacheHolder = globalThis as typeof globalThis & { __agendaCache?: Map<string, AnalyzeResult> };
const cache = (cacheHolder.__agendaCache ??= new Map<string, AnalyzeResult>());

async function sha256(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function remember(key: string, result: AnalyzeResult) {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    cache.delete(cache.keys().next().value!);
  }
  cache.set(key, result);
}

// Abuse guard: the route has no login, so cap how many paid calls one client (and everyone
// together) can make. In-memory like the cache; put a real limiter/auth in front before scaling.
const PER_CLIENT_LIMIT = 10;
const PER_CLIENT_WINDOW_MS = 60 * 60 * 1000;
const DAILY_LIMIT = 300;
type Usage = { perClient: Map<string, number[]>; day: string; dayCount: number };
const usageHolder = globalThis as typeof globalThis & { __agendaUsage?: Usage };
const usage: Usage = (usageHolder.__agendaUsage ??= { perClient: new Map(), day: '', dayCount: 0 });

function clientId(request: Request) {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || request.headers.get('x-real-ip') || 'unknown';
}

/** Records one paid call; false when this client or the whole service is over its limit. */
function takeQuota(client: string, now = Date.now()) {
  const today = new Date(now).toISOString().slice(0, 10);
  if (usage.day !== today) {
    usage.day = today;
    usage.dayCount = 0;
    usage.perClient.clear();
  }
  const recent = (usage.perClient.get(client) ?? []).filter((t) => now - t < PER_CLIENT_WINDOW_MS);
  if (recent.length >= PER_CLIENT_LIMIT || usage.dayCount >= DAILY_LIMIT) {
    usage.perClient.set(client, recent);
    return false;
  }
  recent.push(now);
  usage.perClient.set(client, recent);
  usage.dayCount += 1;
  return true;
}

function json(body: AnalyzeAgendaResponse, status = 200) {
  return Response.json(body, { status });
}

function normalizeTime(value: unknown) {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^(\d{1,2})[:hH](\d{2})$/);
  if (!match) return null;
  const time = `${match[1].padStart(2, '0')}:${match[2]}`;
  return TIME_RE.test(time) ? time : null;
}

function optionalText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** Never trust model output blindly: keep only well-formed events, joined with their subject. */
function sanitize(raw: unknown): AnalyzeResult {
  const data = (raw ?? {}) as { subjects?: unknown; events?: unknown; warnings?: unknown };
  const warnings = Array.isArray(data.warnings)
    ? data.warnings.filter((w): w is string => typeof w === 'string')
    : [];

  const subjects = new Map<string, { name?: string; professor?: string; code?: string }>();
  for (const item of Array.isArray(data.subjects) ? data.subjects : []) {
    const s = (item ?? {}) as Record<string, unknown>;
    const abbr = optionalText(s.abbr);
    if (!abbr) continue;
    subjects.set(abbr.toLowerCase(), {
      name: optionalText(s.name),
      professor: optionalText(s.professor),
      code: optionalText(s.code),
    });
  }

  const events: Omit<ClassEvent, 'id'>[] = [];
  let dropped = 0;
  for (const item of Array.isArray(data.events) ? data.events : []) {
    const e = (item ?? {}) as Record<string, unknown>;
    const abbr = optionalText(e.subject);
    const weekday = WEEKDAYS.find((d) => d === e.weekday);
    const start = normalizeTime(e.start);
    const end = normalizeTime(e.end);
    if (!abbr || !weekday || !start || !end) {
      dropped += 1;
      continue;
    }
    const subject = subjects.get(abbr.toLowerCase());
    const group = optionalText(e.class_group);
    const notes = [group && `Turma ${group}`, subject?.code].filter(Boolean).join(' · ');
    events.push({
      title: subject?.name ?? abbr,
      weekday,
      start,
      end,
      location: optionalText(e.location),
      professor: subject?.professor,
      notes: notes || undefined,
    });
  }

  if (dropped > 0) {
    warnings.push(`${dropped} item(ns) foram ignorados por estarem incompletos.`);
  }
  // The model doesn't always join consecutive periods; do it here so each block is one event.
  return { events: mergeConsecutiveClasses(events), warnings };
}

function extractText(interaction: unknown) {
  const steps = (interaction as { steps?: unknown[] })?.steps ?? [];
  return steps
    .flatMap((step) => {
      const s = step as { type?: string; content?: { type?: string; text?: string }[] };
      return s.type === 'model_output' ? (s.content ?? []) : [];
    })
    .filter((part) => part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('');
}

export async function POST(request: Request) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error('[analyze-agenda] GEMINI_API_KEY is not set');
    return json({ error: 'O serviço de leitura da agenda não está configurado.' }, 500);
  }

  let body: { imageBase64?: unknown; mimeType?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Requisição inválida.' }, 400);
  }

  const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64 : '';
  const mimeType = typeof body.mimeType === 'string' ? body.mimeType : 'image/jpeg';
  if (!imageBase64) {
    return json({ error: 'Nenhuma imagem foi enviada.' }, 400);
  }
  if (!ALLOWED_MIME_TYPES.includes(mimeType)) {
    return json({ error: 'Formato de imagem não suportado. Use JPG, PNG ou WEBP.' }, 415);
  }
  if (imageBase64.length > MAX_BASE64_LENGTH) {
    return json({ error: 'A imagem é muito grande. Tente um print menor.' }, 413);
  }

  const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const cacheKey = await sha256(`${model}:${imageBase64}`);
  const cached = cache.get(cacheKey);
  if (cached) {
    console.log('[analyze-agenda] cache hit, 0 tokens');
    return json(cached);
  }

  if (!takeQuota(clientId(request))) {
    return json({ error: 'Muitas leituras em pouco tempo. Tente de novo mais tarde.' }, 429);
  }

  let geminiResponse: Response;
  try {
    geminiResponse = await fetch(GEMINI_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
        'Api-Revision': GEMINI_API_REVISION,
      },
      body: JSON.stringify({
        model,
        store: false, // don't retain students' schedules on Google's side
        input: [
          { type: 'text', text: PROMPT },
          { type: 'image', mime_type: mimeType, data: imageBase64, resolution: IMAGE_RESOLUTION },
        ],
        generation_config: { thinking_level: THINKING_LEVEL },
        response_format: { type: 'text', mime_type: 'application/json', schema: RESPONSE_SCHEMA },
      }),
    });
  } catch (error) {
    console.error('[analyze-agenda] network error', error);
    return json({ error: 'Não foi possível falar com o serviço agora. Tente de novo.' }, 502);
  }

  if (!geminiResponse.ok) {
    // Status only: the body can echo request details.
    console.error('[analyze-agenda] Gemini error', geminiResponse.status);
    return json({ error: 'Não conseguimos ler a imagem agora. Tente de novo em instantes.' }, 502);
  }

  try {
    const interaction = await geminiResponse.json();
    const usage = interaction?.usage;
    console.log(
      `[analyze-agenda] tokens total=${usage?.total_tokens} input=${usage?.total_input_tokens} ` +
        `thinking=${usage?.total_thought_tokens} output=${usage?.total_output_tokens}`,
    );
    const text = extractText(interaction);
    if (!text) {
      console.error('[analyze-agenda] empty output', interaction?.status, interaction?.errors);
      return json({ error: 'Não conseguimos ler a imagem. Tente outro print.' }, 502);
    }
    const result = sanitize(JSON.parse(text));
    if (result.events.length > 0) remember(cacheKey, result);
    return json(result);
  } catch (error) {
    console.error('[analyze-agenda] invalid model output', error);
    return json({ error: 'A leitura veio incompleta. Tente de novo.' }, 502);
  }
}
