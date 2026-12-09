// ============================================================================
// snapshot-worker.ts — Worker thread module for the snapshot fan-out pool.
// ============================================================================
// Spawned by `initSnapshotWorkerPool()` in index.ts when SNAPSHOT_WORKERS > 0.
// Each worker encodes per-client snapshots in parallel, offloading the
// per-client encode work (the biggest CPU cost at 500 players) from the main
// event loop.
//
// MESSAGE CONTRACT (tagged request-response with Task Correlation IDs):
//
//   Receives:
//     { taskId: number, items: Array<{ connId: string, data: SnapshotData, strings: string[] }> }
//
//   Posts back:
//     { taskId: number, results: Array<{ connId: string, buf: ArrayBuffer, newStrings: string[] }> }
//
// The taskId correlates a bounded latest-snapshot-wins request. The worker
// processes one request at a time; the main thread never waits for encoding.
//
//   - `data` is the per-client snapshot base (already culled to the client's
//     viewport by the main thread). The worker does NOT cull — it only encodes.
//   - `strings` is the connection's StringTable array at post time. The worker
//     seeds a LOCAL StringTable with these (so encodeSnapshot's getOrAdd calls
//     produce indices matching the live per-connection table).
//   - `newStrings` returned by encodeSnapshot are INDICES into the local table;
//     we convert them to STRING VALUES here because the main thread's
//     `sendEncodedSnapshot(buf, newStrings)` calls `getOrAdd` on each value
//     (idempotent for existing strings, appends new ones in the SAME order the
//     worker assigned them → indices in the worker-emitted buffer match the
//     live table exactly).
//   - ArrayBuffers are TRANSFERRED (zero-copy) via the transferList.
//
// FALLBACK: on any error per-item, the worker omits that connId from the
// results array; the main thread's apply phase falls back to synchronous
// encode for any client missing from the results.
// ============================================================================

import { parentPort } from 'worker_threads';
import { encodeSnapshot } from './snapshot-encoder';
import { StringTable } from './protocol';

interface WorkerTaskItem {
  connId: string;
  data: any; // SnapshotData (typed loosely for the structured-clone boundary)
  strings: string[];
}

interface WorkerTask {
  taskId: number;
  items: WorkerTaskItem[];
}

interface WorkerResultItem {
  connId: string;
  buf: ArrayBuffer;
  newStrings: string[]; // STRING VALUES (not indices) — see contract above
}

interface WorkerResult {
  taskId: number;
  results: WorkerResultItem[];
}

if (!parentPort) {
  // Defensive: a worker without parentPort can't communicate. Should never
  // happen when spawned via `new Worker(file)`. Fail fast + loudly.
  throw new Error('snapshot-worker.ts must be spawned as a worker_threads Worker (no parentPort)');
}

parentPort.on('message', (task: WorkerTask) => {
  const items = task?.items;
  const taskId = task?.taskId ?? 0;

  if (!Array.isArray(items) || items.length === 0) {
    // Empty/no-op task — post back with the taskId so the main thread's
    // resolver matches the response (even if results is empty).
    parentPort!.postMessage({ taskId, results: [] } satisfies WorkerResult);
    return;
  }

  const results: WorkerResultItem[] = [];
  const transferList: ArrayBuffer[] = [];

  for (let i = 0; i < items.length; i++) {
    const { connId, data, strings } = items[i];
    try {
      // Seed a LOCAL StringTable with the connection's string array at post
      // time. getOrAdd is idempotent + preserves index assignment order, so
      // the local table mirrors the live per-connection table state.
      const localTable = new StringTable();
      if (strings && strings.length > 0) {
        for (let s = 0; s < strings.length; s++) {
          localTable.getOrAdd(strings[s]);
        }
      }

      // Encode — produces { buffer, newStrings: number[] (indices) }.
      const sizeBefore = localTable.strings.length;
      const encoded = encodeSnapshot(data, localTable);

      // Convert new-string INDICES → STRING VALUES. The main thread's
      // sendEncodedSnapshot calls getOrAdd on each value (not index), so it
      // can append the new strings to the LIVE per-connection table in the
      // exact order the worker assigned them → wire indices match.
      const newStringValues: string[] = [];
      for (let j = 0; j < encoded.newStrings.length; j++) {
        const idx = encoded.newStrings[j];
        if (idx >= sizeBefore && idx < localTable.strings.length) {
          newStringValues.push(localTable.strings[idx]);
        }
      }

      results.push({
        connId,
        buf: encoded.buffer,
        newStrings: newStringValues,
      });
      transferList.push(encoded.buffer);
    } catch (e) {
      // Per-item failure — omit this connId. The main thread drops the stale
      // render snapshot rather than blocking the authoritative loop.
      // Log so the operator can see the failure rate.
      console.error(`[snapshot-worker] encode failed for connId=${connId} (taskId=${taskId}):`, e);
    }
  }

  // Post back with the taskId + Transferable ArrayBuffers (zero-copy — the
  // main thread takes ownership of the buffers; the worker no longer references
  // them). The taskId allows the main thread to match this response to the
  // original request even if multiple tasks are pipelined.
  parentPort!.postMessage({ taskId, results } satisfies WorkerResult, transferList);
});

// Unhandled error → log + let the pool's `w.on('error')` in index.ts handle
// the fallout; affected render snapshots are dropped.
parentPort.on('error', (e) => {
  console.error('[snapshot-worker] unhandled error:', e);
});

// Note: we do NOT register an 'exit' handler — the pool in index.ts watches
// for non-zero exits + logs. A crashed worker is NOT respawned (by design —
// the pool is best-effort; a dead worker means that subset falls back to
// sync encode. If you want auto-respawn, add it in initSnapshotWorkerPool).
