import { DownloadSoundProfile, OfflineTrackMeta, Track } from '../types/music';

const DB_NAME = 'PulseWaveOfflineDB';
const DB_VERSION = 2;
const STORE_NAME = 'offline_tracks';
const DELETED_STORE_NAME = 'deleted_tracks';

const MAX_LOCAL_AUDIO_BYTES = 150 * 1024 * 1024; // 150 MB per audio file
const MAX_COVER_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB per custom artwork image
const ALLOWED_AUDIO_EXTENSIONS = new Set([
  'mp3',
  'm4a',
  'aac',
  'wav',
  'flac',
  'ogg',
  'oga',
  'opus',
  'webm',
  'mp4',
]);

interface StoredOfflineRecord {
  id: string;
  track: Track;
  audioBlob: Blob | null;
  coverBlob: Blob | null;
  sizeBytes: number;
  savedAt: number;
  mimeType: string;
  qualityLabel?: string;
  dspProfile?: DownloadSoundProfile;
  isFullLocalFile?: boolean;
  fingerprint?: string;
  deletedAt?: number;
}

export interface OfflineStorageStats {
  usageBytes: number;
  quotaBytes: number;
  percentUsed: number;
  isPersisted: boolean;
  lowStorageWarning: boolean;
}

export interface LocalImportResult {
  status: 'imported' | 'duplicate';
  meta: OfflineTrackMeta;
}

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openOfflineDb(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;

  cachedDbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      cachedDbPromise = null;
      reject(new Error('Offline storage (IndexedDB) is not supported in this browser.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(DELETED_STORE_NAME)) {
        db.createObjectStore(DELETED_STORE_NAME, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        cachedDbPromise = null;
      };
      db.onclose = () => {
        cachedDbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      cachedDbPromise = null;
      reject(request.error || new Error('Failed to open offline device storage.'));
    };

    request.onblocked = () => {
      cachedDbPromise = null;
      reject(new Error('Offline storage is busy in another tab. Close other tabs and try again.'));
    };
  });

  return cachedDbPromise;
}

function toMeta(record: StoredOfflineRecord): OfflineTrackMeta {
  return {
    track: record.track,
    sizeBytes: record.sizeBytes,
    savedAt: record.savedAt,
    hasAudioBlob: Boolean(record.audioBlob && record.audioBlob.size > 0),
    hasCoverBlob: Boolean(record.coverBlob && record.coverBlob.size > 0),
    mimeType: record.mimeType,
    isFullLocalFile: record.isFullLocalFile,
    qualityLabel: record.qualityLabel,
    dspProfile: record.dspProfile,
    fingerprint: record.fingerprint,
    deletedAt: record.deletedAt,
  };
}

/**
 * Request persistent browser storage so Android Chrome does not evict user-imported audio
 * under device storage pressure.
 */
export async function requestPersistentOfflineStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      const already = await navigator.storage.persisted?.();
      if (already) return true;
      return await navigator.storage.persist();
    }
  } catch {
    // Not supported on all browsers
  }
  return false;
}

export async function getOfflineStorageStats(): Promise<OfflineStorageStats> {
  let usageBytes = 0;
  let quotaBytes = 0;
  let isPersisted = false;

  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      usageBytes = est.usage || 0;
      quotaBytes = est.quota || 0;
    }
    if (typeof navigator !== 'undefined' && navigator.storage?.persisted) {
      isPersisted = await navigator.storage.persisted();
    }
  } catch {
    // Fallback to zero estimate
  }

  const percentUsed =
    quotaBytes > 0 ? Math.min(100, Math.round((usageBytes / quotaBytes) * 100)) : 0;
  const lowStorageWarning =
    quotaBytes > 0 && (percentUsed >= 85 || quotaBytes - usageBytes < 25 * 1024 * 1024);

  return {
    usageBytes,
    quotaBytes,
    percentUsed,
    isPersisted,
    lowStorageWarning,
  };
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name || '';
  const msg = (err as { message?: string }).message || '';
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    /quota|storage full|space/i.test(msg)
  );
}

export async function listOfflineTracks(): Promise<OfflineTrackMeta[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const records = (req.result as StoredOfflineRecord[]) || [];
        records.sort((a, b) => b.savedAt - a.savedAt);
        resolve(records.map(toMeta));
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function listRecentlyDeletedOfflineTracks(): Promise<OfflineTrackMeta[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(DELETED_STORE_NAME, 'readonly');
      const store = tx.objectStore(DELETED_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const records = (req.result as StoredOfflineRecord[]) || [];
        records.sort((a, b) => (b.deletedAt || b.savedAt) - (a.deletedAt || a.savedAt));
        resolve(records.map(toMeta));
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function getOfflineRecord(trackId: string): Promise<StoredOfflineRecord | null> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(trackId);
      req.onsuccess = () => resolve((req.result as StoredOfflineRecord) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function getOfflinePlaybackUrls(trackId: string): Promise<{
  audioUrl: string | null;
  coverUrl: string | null;
}> {
  const record = await getOfflineRecord(trackId);
  if (!record) return { audioUrl: null, coverUrl: null };
  let safeAudioBlob = record.audioBlob;
  if (safeAudioBlob && safeAudioBlob.type === 'audio/x-m4p') {
    safeAudioBlob = new Blob([safeAudioBlob], { type: 'audio/mp4' });
  }
  return {
    audioUrl: safeAudioBlob ? URL.createObjectURL(safeAudioBlob) : null,
    coverUrl: record.coverBlob ? URL.createObjectURL(record.coverBlob) : null,
  };
}

export async function exportOfflineTrackToDevice(trackId: string): Promise<boolean> {
  const record = await getOfflineRecord(trackId);
  if (!record?.audioBlob) return false;
  const mime = record.mimeType.toLowerCase();
  const ext = mime.includes('flac')
    ? 'flac'
    : mime.includes('wav')
      ? 'wav'
      : mime.includes('ogg') || mime.includes('opus')
        ? 'ogg'
        : mime.includes('mpeg')
          ? 'mp3'
          : 'm4a';
  const safeFileName = `${record.track.title} - ${record.track.artist}`
    .replace(/[<>:"/\\|?*]+/g, '')
    .trim()
    .slice(0, 80);
  const url = URL.createObjectURL(record.audioBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeFileName || 'vishal-wave-track'}.${ext}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return true;
}

/**
 * Safe soft delete: moves the local track into `deleted_tracks` so users can restore it
 * if deleted by mistake.
 */
export async function softDeleteOfflineTrack(trackId: string): Promise<boolean> {
  const db = await openOfflineDb();
  const record = await getOfflineRecord(trackId);
  if (!record) return false;

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_NAME, DELETED_STORE_NAME], 'readwrite');
    tx.objectStore(DELETED_STORE_NAME).put({ ...record, deletedAt: Date.now() });
    tx.objectStore(STORE_NAME).delete(trackId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not move track to Recently Removed.'));
  });
  return true;
}

/**
 * Restore a previously soft-deleted local audio track back into the Offline Vault.
 */
export async function restoreOfflineTrack(trackId: string): Promise<OfflineTrackMeta | null> {
  const db = await openOfflineDb();
  const deletedRecord = await new Promise<StoredOfflineRecord | null>((resolve, reject) => {
    const tx = db.transaction(DELETED_STORE_NAME, 'readonly');
    const req = tx.objectStore(DELETED_STORE_NAME).get(trackId);
    req.onsuccess = () => resolve((req.result as StoredOfflineRecord) || null);
    req.onerror = () => reject(req.error);
  });

  if (!deletedRecord) return null;

  const restored: StoredOfflineRecord = {
    ...deletedRecord,
    deletedAt: undefined,
    savedAt: Date.now(),
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_NAME, DELETED_STORE_NAME], 'readwrite');
    tx.objectStore(STORE_NAME).put(restored);
    tx.objectStore(DELETED_STORE_NAME).delete(trackId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not restore track.'));
  });

  return toMeta(restored);
}

/**
 * Permanently removes a soft-deleted track from device IndexedDB (call ONLY after explicit user confirmation).
 */
export async function permanentlyDeleteOfflineTrack(trackId: string): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_NAME, DELETED_STORE_NAME], 'readwrite');
    tx.objectStore(STORE_NAME).delete(trackId);
    tx.objectStore(DELETED_STORE_NAME).delete(trackId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not permanently delete track.'));
  });
}

export async function deleteOfflineTrack(trackId: string): Promise<void> {
  await softDeleteOfflineTrack(trackId);
}

export async function clearAllOfflineTracks(): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_NAME, DELETED_STORE_NAME], 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.objectStore(DELETED_STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Attach or update custom album artwork for an imported local track.
 */
export async function updateOfflineTrackCover(
  trackId: string,
  imageFile: File
): Promise<OfflineTrackMeta | null> {
  if (!imageFile.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPG, or WebP).');
  }
  if (imageFile.size > MAX_COVER_IMAGE_BYTES) {
    throw new Error('Cover image must be under 5 MB.');
  }

  const record = await getOfflineRecord(trackId);
  if (!record) return null;

  const updated: StoredOfflineRecord = {
    ...record,
    coverBlob: imageFile,
    sizeBytes: (record.audioBlob?.size || 0) + imageFile.size,
  };

  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(
        isQuotaError(tx.error)
          ? new Error('Device storage is full. Free up space before saving cover art.')
          : tx.error || new Error('Unable to save cover artwork.')
      );
  });

  return toMeta(updated);
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

function inferAudioMimeType(file: File): string {
  if (file.type && file.type.startsWith('audio/')) return file.type;
  const ext = getFileExtension(file.name);
  switch (ext) {
    case 'mp3':
      return 'audio/mpeg';
    case 'm4a':
    case 'aac':
    case 'mp4':
      return 'audio/mp4';
    case 'wav':
      return 'audio/wav';
    case 'flac':
      return 'audio/flac';
    case 'ogg':
    case 'oga':
    case 'opus':
      return 'audio/ogg';
    case 'webm':
      return 'audio/webm';
    default:
      return '';
  }
}

function validateLocalAudioFile(file: File): string {
  if (!file || file.size <= 0) {
    throw new Error(`"${file?.name || 'File'}" is empty and cannot be imported.`);
  }
  if (file.size > MAX_LOCAL_AUDIO_BYTES) {
    throw new Error(`"${file.name}" exceeds the 150 MB limit per local audio track.`);
  }
  const ext = getFileExtension(file.name);
  const mime = inferAudioMimeType(file);
  if (!mime && !ALLOWED_AUDIO_EXTENSIONS.has(ext)) {
    throw new Error(
      `"${file.name}" is not a supported audio format. Supported: MP3, M4A, AAC, WAV, FLAC, OGG, OPUS.`
    );
  }
  return mime || 'audio/mpeg';
}

function readAudioDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = 'metadata';

    const timeout = window.setTimeout(() => {
      cleanup();
      resolve(0);
    }, 6000);

    const cleanup = () => {
      window.clearTimeout(timeout);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      URL.revokeObjectURL(url);
    };

    audio.onloadedmetadata = () => {
      const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? Math.round(audio.duration) : 0;
      cleanup();
      resolve(duration);
    };

    audio.onerror = () => {
      cleanup();
      reject(
        new Error(
          `Your device could not decode "${file.name}". Try an MP3, M4A, WAV, FLAC, or OGG file.`
        )
      );
    };

    audio.src = url;
  });
}

function decodeId3Text(bytes: Uint8Array, encoding: number): string {
  try {
    if (encoding === 1 || encoding === 2) {
      // UTF-16 with or without BOM
      const isLittleEndian =
        bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe;
      const offset =
        bytes.length >= 2 &&
        ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))
          ? 2
          : 0;
      const decoder = new TextDecoder(isLittleEndian ? 'utf-16le' : 'utf-16be');
      return decoder.decode(bytes.subarray(offset)).replace(/\0+$/g, '').trim();
    }
    if (encoding === 3) {
      return new TextDecoder('utf-8').decode(bytes).replace(/\0+$/g, '').trim();
    }
    return new TextDecoder('iso-8859-1').decode(bytes).replace(/\0+$/g, '').trim();
  } catch {
    return '';
  }
}

/**
 * Lightweight zero-dependency ID3v2.3 / ID3v2.4 metadata & embedded cover-art (APIC) reader
 * for local MP3 files. Reads only the header chunk (up to 1.5 MB) to keep Android memory low.
 */
async function extractId3v2Metadata(file: File): Promise<{
  title?: string;
  artist?: string;
  album?: string;
  coverBlob?: Blob | null;
}> {
  try {
    const sliceSize = Math.min(file.size, 1_500_000);
    const buf = await file.slice(0, sliceSize).arrayBuffer();
    const view = new Uint8Array(buf);
    if (view.length < 10) return {};
    // Check "ID3" magic header
    if (view[0] !== 0x49 || view[1] !== 0x44 || view[2] !== 0x33) return {};

    const majorVer = view[3];
    if (majorVer !== 3 && majorVer !== 4) return {};

    const tagSize =
      ((view[6] & 0x7f) << 21) |
      ((view[7] & 0x7f) << 14) |
      ((view[8] & 0x7f) << 7) |
      (view[9] & 0x7f);
    const limit = Math.min(view.length, 10 + tagSize);

    let offset = 10;
    const meta: { title?: string; artist?: string; album?: string; coverBlob?: Blob | null } = {};

    while (offset + 10 <= limit) {
      if (view[offset] === 0) break;
      const frameId = String.fromCharCode(
        view[offset],
        view[offset + 1],
        view[offset + 2],
        view[offset + 3]
      );
      if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

      const frameSize =
        majorVer === 4
          ? ((view[offset + 4] & 0x7f) << 21) |
            ((view[offset + 5] & 0x7f) << 14) |
            ((view[offset + 6] & 0x7f) << 7) |
            (view[offset + 7] & 0x7f)
          : (view[offset + 4] << 24) |
            (view[offset + 5] << 16) |
            (view[offset + 6] << 8) |
            view[offset + 7];

      offset += 10;
      if (frameSize <= 0 || offset + frameSize > limit) break;

      const payload = view.subarray(offset, offset + frameSize);
      offset += frameSize;

      if (frameId === 'TIT2' && payload.length > 1) {
        const val = decodeId3Text(payload.subarray(1), payload[0]);
        if (val) meta.title = val.slice(0, 160);
      } else if (frameId === 'TPE1' && payload.length > 1) {
        const val = decodeId3Text(payload.subarray(1), payload[0]);
        if (val) meta.artist = val.slice(0, 160);
      } else if (frameId === 'TALB' && payload.length > 1) {
        const val = decodeId3Text(payload.subarray(1), payload[0]);
        if (val) meta.album = val.slice(0, 160);
      } else if (frameId === 'APIC' && !meta.coverBlob && payload.length > 16) {
        const encoding = payload[0];
        let mimeEnd = 1;
        while (mimeEnd < payload.length && payload[mimeEnd] !== 0) mimeEnd++;
        const mimeStr =
          new TextDecoder('iso-8859-1').decode(payload.subarray(1, mimeEnd)).trim() || 'image/jpeg';
        let pos = mimeEnd + 2; // skip null terminator + picture type byte
        if (encoding === 1 || encoding === 2) {
          while (pos + 1 < payload.length && !(payload[pos] === 0 && payload[pos + 1] === 0)) {
            pos += 2;
          }
          pos += 2;
        } else {
          while (pos < payload.length && payload[pos] !== 0) pos++;
          pos += 1;
        }
        if (pos < payload.length && payload.length - pos > 64) {
          const imgBytes = payload.slice(pos);
          const safeMime = mimeStr.startsWith('image/') ? mimeStr : 'image/jpeg';
          meta.coverBlob = new Blob([imgBytes], { type: safeMime });
        }
      }
    }

    return meta;
  } catch {
    return {};
  }
}

function parseFilenameMetadata(fileName: string): { title: string; artist: string } {
  const stem = fileName.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const dashSplit = stem.split(/\s+-\s+/);
  if (dashSplit.length >= 2) {
    const artist = dashSplit[0].trim();
    const title = dashSplit.slice(1).join(' - ').trim();
    if (artist && title) {
      return { title, artist };
    }
  }
  return {
    title: stem || 'Local Audio Track',
    artist: 'Local Device Audio',
  };
}

function formatSec(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function buildFileFingerprint(file: File): string {
  return `${file.name.trim().toLowerCase()}::${file.size}::${file.lastModified}`;
}

export async function importLocalAudioFile(file: File): Promise<LocalImportResult> {
  const mimeType = validateLocalAudioFile(file);
  const fingerprint = buildFileFingerprint(file);

  // Check for duplicate file before decoding/writing
  const existing = await listOfflineTracks();
  const duplicate = existing.find((item) => item.fingerprint === fingerprint);
  if (duplicate) {
    return { status: 'duplicate', meta: duplicate };
  }

  // Request persistent storage & check available quota before writing large blobs
  void requestPersistentOfflineStorage();
  const stats = await getOfflineStorageStats();
  if (stats.quotaBytes > 0 && stats.usageBytes + file.size > stats.quotaBytes * 0.96) {
    throw new Error(
      `Not enough storage space to import "${file.name}" (${formatBytes(file.size)}). Free up device storage and try again.`
    );
  }

  const [durationSeconds, id3] = await Promise.all([
    readAudioDuration(file),
    extractId3v2Metadata(file),
  ]);

  const parsedName = parseFilenameMetadata(file.name);
  const title = id3.title || parsedName.title;
  const artist = id3.artist || parsedName.artist;
  const id = `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const ext = getFileExtension(file.name).toUpperCase();
  const qualityLabel = ext ? `Local ${ext} Master` : 'Local Device Master';

  const track: Track = {
    id,
    videoId: id,
    title,
    artist,
    album: id3.album,
    thumbnail: '',
    durationSeconds,
    durationLabel: durationSeconds > 0 ? formatSec(durationSeconds) : '--:--',
    source: 'local_file',
    isLocalFile: true,
  };

  const coverBlob = id3.coverBlob || null;
  const record: StoredOfflineRecord = {
    id,
    track,
    audioBlob: file,
    coverBlob,
    sizeBytes: file.size + (coverBlob?.size || 0),
    savedAt: Date.now(),
    mimeType,
    qualityLabel,
    isFullLocalFile: true,
    fingerprint,
  };

  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(
        isQuotaError(tx.error)
          ? new Error(
              `Device storage is full — could not save "${file.name}". Remove unused local tracks and try again.`
            )
          : tx.error || new Error(`Failed to save "${file.name}" into Offline Vault.`)
      );
  });

  return { status: 'imported', meta: toMeta(record) };
}

export async function saveDownloadedOfflineTrack(params: {
  track: Track;
  audioBlob: Blob;
  coverBlob?: Blob | null;
  mimeType: string;
  qualityLabel: string;
  dspProfile: DownloadSoundProfile;
}): Promise<OfflineTrackMeta> {
  const { track, audioBlob, coverBlob = null, mimeType, qualityLabel, dspProfile } = params;
  if (!audioBlob || audioBlob.size <= 0) {
    throw new Error('Downloaded audio stream was empty.');
  }

  void requestPersistentOfflineStorage();
  const stats = await getOfflineStorageStats();
  if (stats.quotaBytes > 0 && stats.usageBytes + audioBlob.size > stats.quotaBytes * 0.96) {
    throw new Error(
      `Not enough device storage for "${track.title}" (${formatBytes(audioBlob.size)}). Free up space and try again.`
    );
  }

  const record: StoredOfflineRecord = {
    id: track.id,
    track: {
      ...track,
      qualityLabel,
    } as Track,
    audioBlob,
    coverBlob,
    sizeBytes: audioBlob.size + (coverBlob?.size || 0),
    savedAt: Date.now(),
    mimeType: mimeType || audioBlob.type || 'audio/mp4',
    qualityLabel,
    dspProfile,
    isFullLocalFile: false,
  };

  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_NAME, DELETED_STORE_NAME], 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.objectStore(DELETED_STORE_NAME).delete(track.id);
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(
        isQuotaError(tx.error)
          ? new Error('Device storage is full. Remove old offline tracks and try again.')
          : tx.error || new Error(`Failed to save "${track.title}" for offline playback.`)
      );
  });

  return toMeta(record);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
