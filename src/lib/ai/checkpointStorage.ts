import type { ExamBlueprint, GeneratedTest } from '../../types/exam';
import type { GenerationMode } from './scheduler';

export interface Checkpoint {
  test: GeneratedTest;
  mode: GenerationMode;
  verify: boolean;
  start: boolean;
  saved: number;
}

// Never serialize request options, provider settings, prompts or credentials.
let database: Promise<IDBDatabase> | undefined;
function open() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('mockforge-generation', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function checkpoint(blueprint: ExamBlueprint, value?: Checkpoint | null) {
  const db = await open();
  return new Promise<Checkpoint | undefined>((resolve, reject) => {
    const tx = db.transaction('drafts', value === undefined ? 'readonly' : 'readwrite');
    const store = tx.objectStore('drafts');
    const key = blueprint.id;
    let result: Checkpoint | undefined;
    if (value === undefined) {
      const read = store.get(key);
      read.onsuccess = () => {
        if (read.result?.revision === blueprint.updatedAt) result = read.result.value;
      };
    } else if (value === null) store.delete(key);
    else store.put({ revision: blueprint.updatedAt, value }, key);
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error);
  });
}
