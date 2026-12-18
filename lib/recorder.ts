import { anchorChunk, type AnchorStatusUpdate } from './anchor-client';
import { chainHash, sha256Hex } from './crypto';
import { captureDevice } from './device';
import {
  createCase,
  finalizeCase,
  getChunksOrdered,
  putChunk,
  updateCaseGps,
} from './storage';
import type { CaseRow, ChunkRow, GpsFix } from './types';

export const MIME_FALLBACK_ORDER = [
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9,opus',
  'video/webm',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
] as const;

export const TIMESLICE_MS = 5000;

const UNSUPPORTED_MESSAGE = 'This browser cannot record. Use Chrome or Safari 14.1+.';
const MICROPHONE_MESSAGE = 'Camera and microphone permission is needed to record. Allow access and try again.';

export interface RecorderCallbacks {
  onCountChange(count: number): void;
  onAnchorStatus(update: AnchorStatusUpdate): void;
  onStream(stream: MediaStream | null): void;
  onError(message: string): void;
  onFinalized(): void;
}

function chooseMimeType(): string {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error(UNSUPPORTED_MESSAGE);
  }
  const mimeType = MIME_FALLBACK_ORDER.find(type => MediaRecorder.isTypeSupported(type));
  if (!mimeType) {
    throw new Error(UNSUPPORTED_MESSAGE);
  }
  return mimeType;
}

function getGpsFix(): Promise<GpsFix | null> {
  return new Promise(resolve => {
    if (!navigator.geolocation) {
      resolve(null);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      position => resolve({
        lat: position.coords.latitude,
        lon: position.coords.longitude,
        accuracy_m: position.coords.accuracy,
        captured_at: new Date().toISOString(),
      }),
      () => resolve(null),
      { timeout: 5000 },
    );
  });
}

function errorMessage(error: unknown): string {
  if (error instanceof DOMException
    && (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError')) {
    return MICROPHONE_MESSAGE;
  }
  return error instanceof Error ? error.message : 'Recording could not be started.';
}

export class Recorder {
  private readonly callbacks: RecorderCallbacks;
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private wakeLock: WakeLockSentinel | null = null;
  private caseId = '';
  private startTimestamp = '';
  private mimeType = '';
  private t0 = 0;
  private lastElapsedEnd = 0;
  private nextIndex = 0;
  private previousChainedHash: string | null = null;
  private queue: Promise<void> = Promise.resolve();
  private caseReady: Promise<void> = Promise.resolve();
  private stopEventPromise: Promise<void> = Promise.resolve();
  private resolveStopEvent: (() => void) | null = null;
  private finalizePromise: Promise<void> | null = null;
  private gpsStart: GpsFix | null = null;
  private active = false;

  constructor(callbacks: RecorderCallbacks) {
    this.callbacks = callbacks;
  }

  get caseIdentifier(): string {
    return this.caseId;
  }

  async start(): Promise<void> {
    if (this.active) {
      throw new Error('A recording is already in progress.');
    }

    try {
      try {
        await navigator.storage?.persist?.();
      } catch {
        // Persistent storage is best-effort.
      }

      this.mimeType = chooseMimeType();
      const gpsPromise = getGpsFix();
      const mediaPromise = navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: true,
      });
      const devicePromise = captureDevice();
      const [stream, makeModel] = await Promise.all([mediaPromise, devicePromise]);
      this.stream = stream;
      this.callbacks.onStream(stream);

      const recorder = new MediaRecorder(stream, { mimeType: this.mimeType });
      this.recorder = recorder;
      this.stopEventPromise = new Promise(resolve => {
        this.resolveStopEvent = resolve;
      });

      const caseId = crypto.randomUUID();
      this.caseId = caseId;
      const userAgent = navigator.userAgent;
      const caseRow: CaseRow = {
        case_id: caseId,
        start_timestamp: '',
        end_timestamp: null,
        duration_ms: 0,
        mime_type: this.mimeType,
        status: 'RECORDING',
        chunk_count: 0,
        final_file_hash: null,
        video_size_bytes: null,
        gps_start: this.gpsStart,
        device: { device_type: 'Mobile/Browser', user_agent: userAgent, make_model: makeModel },
        created_at: Date.now(),
      };

      recorder.ondataavailable = event => {
        if (event.data.size === 0) {
          return;
        }
        const elapsedEnd = Math.round(event.timeStamp - this.t0);
        const elapsedStart = this.lastElapsedEnd;
        this.lastElapsedEnd = elapsedEnd;
        const operation = this.queue.then(async () => {
          await this.caseReady;
          await this.seal(event.data, elapsedStart, elapsedEnd);
        });
        this.queue = operation;
        void operation.catch(error => this.callbacks.onError(errorMessage(error)));
      };
      recorder.onstop = () => {
        this.resolveStopEvent?.();
        this.resolveStopEvent = null;
        if (!this.finalizePromise) {
          void this.finalize(new Error('Recording stopped unexpectedly.')).catch(error => {
            this.callbacks.onError(errorMessage(error));
          });
        }
      };
      recorder.onerror = () => {
        void this.finalize(new Error('Recording failed.')).catch(error => {
          this.callbacks.onError(errorMessage(error));
        });
      };

      this.t0 = performance.now();
      this.startTimestamp = new Date().toISOString();
      caseRow.start_timestamp = this.startTimestamp;
      this.active = true;
      recorder.start(TIMESLICE_MS);
      this.caseReady = createCase(caseRow);
      await this.caseReady;

      void gpsPromise.then(async fix => {
        this.gpsStart = fix;
        await this.caseReady;
        await updateCaseGps(caseId, fix);
      }).catch(error => this.callbacks.onError(errorMessage(error)));

      try {
        this.wakeLock = await navigator.wakeLock?.request('screen') ?? null;
      } catch {
        this.wakeLock = null;
      }
    } catch (error) {
      if (this.recorder && this.recorder.state !== 'inactive') {
        this.finalizePromise = Promise.resolve();
        this.recorder.stop();
        await this.stopEventPromise;
      }
      this.active = false;
      for (const track of this.stream?.getTracks() ?? []) {
        track.stop();
      }
      this.stream = null;
      this.callbacks.onStream(null);
      const message = errorMessage(error);
      this.callbacks.onError(message);
      throw error;
    }
  }

  async stop(): Promise<void> {
    await this.finalize();
  }

  private async seal(blob: Blob, elapsedStart: number, elapsedEnd: number): Promise<void> {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const chunkIndex = this.nextIndex;
    const chunkHash = await sha256Hex(bytes);
    const chainedHash = await chainHash(
      chunkIndex,
      bytes,
      this.caseId,
      this.startTimestamp,
      this.previousChainedHash,
    );
    const row: ChunkRow = {
      case_id: this.caseId,
      chunk_index: chunkIndex,
      blob,
      size_bytes: blob.size,
      elapsed_ms_start: elapsedStart,
      elapsed_ms_end: elapsedEnd,
      sealed_at: new Date().toISOString(),
      chunk_hash: chunkHash,
      chained_hash: chainedHash,
      gps: null,
      anchor_status: 'PENDING',
      server_timestamp_ist: null,
      attempts: 0,
    };

    await putChunk(row);
    this.previousChainedHash = chainedHash;
    this.nextIndex += 1;
    this.callbacks.onCountChange(this.nextIndex);
    this.callbacks.onAnchorStatus({
      caseId: this.caseId,
      chunkIndex,
      status: 'PENDING',
    });
    void anchorChunk(row).catch(() => undefined);
  }

  private finalize(error?: Error): Promise<void> {
    if (this.finalizePromise) {
      return this.finalizePromise;
    }
    this.finalizePromise = this.performFinalize(error);
    return this.finalizePromise;
  }

  private async performFinalize(error?: Error): Promise<void> {
    let finalized = false;
    try {
      const recorder = this.recorder;
      if (recorder && recorder.state !== 'inactive') {
        recorder.stop();
        await this.stopEventPromise;
      }
      await this.caseReady;
      await this.queue;

      if (this.caseId) {
        const chunks = await getChunksOrdered(this.caseId);
        const video = new Blob(chunks.map(chunk => chunk.blob), { type: this.mimeType });
        const finalFileHash = await sha256Hex(await video.arrayBuffer());
        await finalizeCase(this.caseId, {
          end_timestamp: new Date().toISOString(),
          duration_ms: Math.max(0, Math.round(performance.now() - this.t0)),
          status: 'COMPLETE',
          chunk_count: chunks.length,
          final_file_hash: finalFileHash,
          video_size_bytes: video.size,
        });
      }
      finalized = true;
      if (error) {
        this.callbacks.onError(error.message);
      }
    } finally {
      this.active = false;
      for (const track of this.stream?.getTracks() ?? []) {
        track.stop();
      }
      this.stream = null;
      this.callbacks.onStream(null);
      try {
        await this.wakeLock?.release();
      } catch {
        // Releasing the wake lock is best-effort.
      }
      this.wakeLock = null;
    }

    if (finalized) {
      this.callbacks.onFinalized();
    }
  }
}
