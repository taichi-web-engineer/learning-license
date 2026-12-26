import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FsrsStateFile, StoredFsrsCard } from '../types';
import {
  DEFAULT_SYNC_CONFIG,
  loadLastSyncedAt,
  loadLocalState,
  loadSyncConfig,
  saveSyncConfig,
  syncWithGitHub,
} from './githubSync';

const CONFIG_KEY = 'denko2_sync_config_v1';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('githubSync config branch migration', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('migrates legacy default branch "main" to "develop" once and persists it', () => {
    storage.setItem(
      CONFIG_KEY,
      JSON.stringify({
        owner: 'taichi-web-engineer',
        repo: 'learning-license',
        branch: 'main',
        token: 'github_pat_example',
      }),
    );

    const loaded = loadSyncConfig();

    expect(loaded.branch).toBe('develop');
    expect(JSON.parse(storage.getItem(CONFIG_KEY) ?? '{}').branch).toBe(
      'develop',
    );
  });

  it('preserves explicit "main" branch saved via saveSyncConfig on subsequent loads', () => {
    saveSyncConfig({
      ...DEFAULT_SYNC_CONFIG,
      branch: 'main',
    });

    const loaded = loadSyncConfig();

    expect(loaded.branch).toBe('main');
  });

  it('falls back to default branch when branch is blank or whitespace', () => {
    saveSyncConfig({
      ...DEFAULT_SYNC_CONFIG,
      branch: '   ',
    });
    expect(loadSyncConfig().branch).toBe('develop');

    storage.clear();
    storage.setItem(CONFIG_KEY, JSON.stringify({ branch: '  ' }));
    expect(loadSyncConfig().branch).toBe('develop');
  });
});

describe('syncWithGitHub の fsrs_state.json 書き込み判定', () => {
  const STATE_PATH = 'progress/fsrs_state.json';
  const config = { ...DEFAULT_SYNC_CONFIG, token: 'github_pat_example' };

  function card(overrides: Partial<StoredFsrsCard> = {}): StoredFsrsCard {
    return {
      due: '2026-12-25T00:00:00.000Z',
      stability: 3.2,
      difficulty: 5.1,
      scheduled_days: 3,
      learning_steps: 0,
      reps: 2,
      lapses: 0,
      state: 2,
      last_review: '2026-12-22T00:00:00.000Z',
      ...overrides,
    };
  }

  function state(cards: Record<string, StoredFsrsCard>): FsrsStateFile {
    return { version: 1, updatedAt: '2026-12-01T00:00:00.000Z', cards };
  }

  /** リモートの fsrs_state.json を返す fetch を差し込み、PUT したパスの一覧を返す。 */
  function stubGitHub(remoteState: FsrsStateFile | undefined): string[] {
    const putPaths: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const filePath = new URL(url).pathname.split('/contents/')[1];
        if (init?.method === 'PUT') {
          putPaths.push(filePath);
          return new Response('{}', { status: 200 });
        }
        if (filePath !== STATE_PATH || !remoteState) {
          return new Response('', { status: 404 });
        }
        return Response.json({
          sha: 'remote-sha',
          content: btoa(`${JSON.stringify(remoteState, null, 2)}\n`),
        });
      }),
    );
    return putPaths;
  }

  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('updatedAt だけが違うときは PUT せず、同期は成功として端末に保存する', async () => {
    const cards = { a: card() };
    const putPaths = stubGitHub(state(cards));

    const { syncedAt } = await syncWithGitHub(config, state(cards), []);

    expect(putPaths).not.toContain(STATE_PATH);
    expect(loadLocalState().cards).toEqual(cards);
    expect(loadLastSyncedAt()).toBe(syncedAt);
  });

  it('カードの並び順だけが違うときは PUT しない', async () => {
    const a = card();
    const b = card({ reps: 5 });
    const putPaths = stubGitHub(state({ a, b }));

    await syncWithGitHub(config, state({ b, a }), []);

    expect(putPaths).not.toContain(STATE_PATH);
  });

  it('カードの中身が違うときは PUT する', async () => {
    const putPaths = stubGitHub(state({ a: card() }));
    const reviewed = card({
      reps: 3,
      last_review: '2026-12-23T00:00:00.000Z',
    });

    await syncWithGitHub(config, state({ a: reviewed }), []);

    expect(putPaths).toContain(STATE_PATH);
  });

  it('リモートにファイルがないときは、カードが空でも PUT する', async () => {
    const putPaths = stubGitHub(undefined);

    await syncWithGitHub(config, state({}), []);

    expect(putPaths).toContain(STATE_PATH);
  });
});
