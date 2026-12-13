import { getGoogleAccessToken } from './google';

/**
 * Google Drive, only the app's own hidden folder ("appDataFolder"): the backup lives there, in
 * the student's Drive. Atente can't see the student's other files, and the folder doesn't show
 * up in Drive.
 */
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const BACKUP_FILE = 'atente-backup.json';

export class DriveApiError extends Error {
  constructor(
    readonly status: number,
    detail: string,
  ) {
    super(`Google Drive API ${status}: ${detail}`);
  }
}

async function request(url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  let token = await getGoogleAccessToken();
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, {
      method: init.method ?? 'GET',
      headers: { Authorization: `Bearer ${token}`, ...init.headers },
      body: init.body,
    });
    // Expired token: get a fresh one once and retry.
    if (response.status === 401 && attempt === 0) {
      token = await getGoogleAccessToken(token);
      continue;
    }
    if (!response.ok) {
      throw new DriveApiError(response.status, (await response.text()).slice(0, 300));
    }
    return response;
  }
}

export type BackupFileInfo = { id: string; modifiedTime: string; size?: string };

/** The backup file in the app folder, or null when there is none. */
export async function findBackupFile(): Promise<BackupFileInfo | null> {
  const params = new URLSearchParams({
    spaces: 'appDataFolder',
    q: `name = '${BACKUP_FILE}' and trashed = false`,
    fields: 'files(id, modifiedTime, size)',
    orderBy: 'modifiedTime desc',
    pageSize: '10',
  });
  const response = await request(`${API}/files?${params}`);
  const { files } = (await response.json()) as { files: BackupFileInfo[] };
  return files[0] ?? null;
}

/** Writes the backup: replaces the file when there is one, creates it otherwise. */
export async function writeBackupFile(content: string, existingId?: string): Promise<BackupFileInfo> {
  if (existingId) {
    const response = await request(
      `${UPLOAD}/files/${encodeURIComponent(existingId)}?uploadType=media&fields=id,modifiedTime,size`,
      { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: content },
    );
    return (await response.json()) as BackupFileInfo;
  }
  const boundary = `atente-${Date.now().toString(36)}`;
  const metadata = { name: BACKUP_FILE, parents: ['appDataFolder'], mimeType: 'application/json' };
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${boundary}--`;
  const response = await request(`${UPLOAD}/files?uploadType=multipart&fields=id,modifiedTime,size`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  return (await response.json()) as BackupFileInfo;
}

export async function readBackupFile(id: string): Promise<string> {
  const response = await request(`${API}/files/${encodeURIComponent(id)}?alt=media`);
  return response.text();
}

export async function deleteBackupFile(id: string) {
  try {
    await request(`${API}/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch (error) {
    // Already gone: nothing to do.
    if (error instanceof DriveApiError && error.status === 404) return;
    throw error;
  }
}
