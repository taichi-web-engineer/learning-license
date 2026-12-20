import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SYNC_CONFIG,
  loadSyncConfig,
  saveSyncConfig,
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
