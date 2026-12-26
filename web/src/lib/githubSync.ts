import type {
  FsrsStateFile,
  StoredFsrsCard,
  StudyLogEntry,
  SyncConfig,
} from '../types';
import {
  createEmptyState,
  mergeFsrsStates,
  mergeStudyLogs,
} from './fsrsEngine';

const LS_STATE_KEY = 'denko2_fsrs_state_v1';
const LS_LOGS_KEY = 'denko2_study_logs_v1';
const LS_CONFIG_KEY = 'denko2_sync_config_v1';
const LS_LAST_SYNC_KEY = 'denko2_last_sync_v1';
const LS_BRANCH_MIGRATED_KEY = 'denko2_sync_branch_migrated_v1';

export const DEFAULT_SYNC_CONFIG: SyncConfig = {
  owner: 'taichi-web-engineer',
  repo: 'learning-license',
  branch: 'develop',
  token: '',
  autoSync: true,
  dailyGoalCards: 20,
};

export function loadLocalState(): FsrsStateFile {
  try {
    const raw = localStorage.getItem(LS_STATE_KEY);
    if (!raw) return createEmptyState();
    const parsed = JSON.parse(raw) as FsrsStateFile;
    if (!parsed || typeof parsed.cards !== 'object') return createEmptyState();
    return parsed;
  } catch {
    return createEmptyState();
  }
}

export function saveLocalState(state: FsrsStateFile): void {
  localStorage.setItem(LS_STATE_KEY, JSON.stringify(state));
}

export function loadLocalLogs(): StudyLogEntry[] {
  try {
    const raw = localStorage.getItem(LS_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalLogs(logs: StudyLogEntry[]): void {
  localStorage.setItem(LS_LOGS_KEY, JSON.stringify(logs));
}

export function loadSyncConfig(): SyncConfig {
  try {
    const raw = localStorage.getItem(LS_CONFIG_KEY);
    if (!raw) return DEFAULT_SYNC_CONFIG;
    const parsed = JSON.parse(raw) as Partial<SyncConfig>;
    const merged: SyncConfig = {
      ...DEFAULT_SYNC_CONFIG,
      ...parsed,
      branch: parsed.branch?.trim() || DEFAULT_SYNC_CONFIG.branch,
    };
    if (!localStorage.getItem(LS_BRANCH_MIGRATED_KEY)) {
      if (merged.branch === 'main') {
        merged.branch = DEFAULT_SYNC_CONFIG.branch;
        localStorage.setItem(LS_CONFIG_KEY, JSON.stringify(merged));
      }
      localStorage.setItem(LS_BRANCH_MIGRATED_KEY, '1');
    }
    return merged;
  } catch {
    return DEFAULT_SYNC_CONFIG;
  }
}

export function saveSyncConfig(config: SyncConfig): void {
  const normalized: SyncConfig = {
    ...config,
    branch: config.branch.trim() || DEFAULT_SYNC_CONFIG.branch,
  };
  localStorage.setItem(LS_CONFIG_KEY, JSON.stringify(normalized));
  localStorage.setItem(LS_BRANCH_MIGRATED_KEY, '1');
}

export function loadLastSyncedAt(): string | undefined {
  return localStorage.getItem(LS_LAST_SYNC_KEY) ?? undefined;
}

function saveLastSyncedAt(iso: string): void {
  localStorage.setItem(LS_LAST_SYNC_KEY, iso);
}

function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function decodeBase64Utf8(base64: string): string {
  const clean = base64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

interface GitHubFileResponse {
  sha: string;
  content: string;
}

async function fetchGitHubFile(
  config: SyncConfig,
  filePath: string,
): Promise<{ sha?: string; content?: string }> {
  const url = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${filePath}?ref=${encodeURIComponent(config.branch)}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${config.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    cache: 'no-store',
  });

  if (res.status === 404) return {};
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub読込エラー (${res.status}): ${text.slice(0, 120)}`);
  }

  const data = (await res.json()) as GitHubFileResponse;
  return {
    sha: data.sha,
    content: decodeBase64Utf8(data.content),
  };
}

async function putGitHubFile(
  config: SyncConfig,
  filePath: string,
  content: string,
  message: string,
  sha?: string,
): Promise<void> {
  const url = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${filePath}`;
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${config.token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify({
      message,
      content: encodeBase64Utf8(content),
      branch: config.branch,
      ...(sha ? { sha } : {}),
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub保存エラー (${res.status}): ${text.slice(0, 140)}`);
  }
}

function parseJsonl(text: string | undefined): StudyLogEntry[] {
  if (!text?.trim()) return [];
  return text
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line) as StudyLogEntry;
      } catch {
        return null;
      }
    })
    .filter((x): x is StudyLogEntry => x !== null);
}

function stringifyJsonl(entries: StudyLogEntry[]): string {
  if (entries.length === 0) return '';
  return `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`;
}

function sameCard(a: StoredFsrsCard, b: StoredFsrsCard | undefined): boolean {
  if (!b) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<
    keyof StoredFsrsCard
  >;
  return [...keys].every((key) => a[key] === b[key]);
}

/**
 * カード ID ごとの値が同じかを、カードの並び順によらず判定する。
 * mergeFsrsStates は updatedAt を毎回更新し、カードを端末側の並び順で返すので、
 * ファイルの文字列で比べると同期のたびに中身のないコミットができる。
 */
function sameCards(merged: FsrsStateFile, remote: FsrsStateFile): boolean {
  const a = merged.cards;
  const b = remote.cards ?? {};
  const ids = Object.keys(a);
  return (
    ids.length === Object.keys(b).length &&
    ids.every((id) => sameCard(a[id], b[id]))
  );
}

/**
 * Bidirectional conflict-free merge sync with GitHub repository `progress/` files.
 */
export async function syncWithGitHub(
  config: SyncConfig,
  localState: FsrsStateFile,
  localLogs: StudyLogEntry[],
): Promise<{
  mergedState: FsrsStateFile;
  mergedLogs: StudyLogEntry[];
  syncedAt: string;
}> {
  if (!config.token.trim()) {
    throw new Error(
      'GitHub Token が未設定です。「設定」タブから登録してください。',
    );
  }

  // 1. Fetch remote progress files
  const [remoteStateFile, remoteLogsFile] = await Promise.all([
    fetchGitHubFile(config, 'progress/fsrs_state.json'),
    fetchGitHubFile(config, 'progress/study_log.jsonl'),
  ]);

  const remoteState: FsrsStateFile = remoteStateFile.content
    ? (JSON.parse(remoteStateFile.content) as FsrsStateFile)
    : createEmptyState();
  const remoteLogs = parseJsonl(remoteLogsFile.content);

  // 2. Deterministic conflict-free merge
  const mergedState = mergeFsrsStates(localState, remoteState);
  const mergedLogs = mergeStudyLogs(localLogs, remoteLogs);

  const stateJson = `${JSON.stringify(mergedState, null, 2)}\n`;
  const logsJsonl = stringifyJsonl(mergedLogs);
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');

  // 3. Push merged files only if changed compared to remote
  if (!remoteStateFile.content || !sameCards(mergedState, remoteState)) {
    await putGitHubFile(
      config,
      'progress/fsrs_state.json',
      stateJson,
      `chore(progress): sync FSRS state from PWA (${stamp} UTC)`,
      remoteStateFile.sha,
    );
  }

  if (logsJsonl.trim() !== (remoteLogsFile.content ?? '').trim()) {
    await putGitHubFile(
      config,
      'progress/study_log.jsonl',
      logsJsonl,
      `chore(progress): sync study log from PWA (${stamp} UTC)`,
      remoteLogsFile.sha,
    );
  }

  // 4. Persist locally
  const syncedAt = new Date().toISOString();
  saveLocalState(mergedState);
  saveLocalLogs(mergedLogs);
  saveLastSyncedAt(syncedAt);

  return { mergedState, mergedLogs, syncedAt };
}
