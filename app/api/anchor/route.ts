import { isHex64 } from '../../../lib/crypto';
import { getAnchors, insertAnchor } from '../../../lib/anchor-store';
import { toIstIso } from '../../../lib/time';
import type {
  AnchorError,
  AnchorRequest,
  AnchorResponse,
  AnchorLookupResponse,
} from '../../../lib/types';

export const runtime = 'nodejs';

const CASE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const REQUEST_KEYS = new Set([
  'case_id',
  'chunk_index',
  'chunk_hash',
  'chained_hash',
  'timestamp',
]);
const rateWindows = new Map<string, { startedAt: number; count: number }>();
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 60;

function errorResponse(
  status: number,
  code: AnchorError['code'],
  message: string,
): Response {
  const body: AnchorError = { ok: false, code, message };
  return Response.json(body, { status });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object'
    && value !== null
    && !Array.isArray(value)
    && Object.getPrototypeOf(value) === Object.prototype;
}

function isValidTimestamp(value: string): boolean {
  if (!TIMESTAMP_PATTERN.test(value)) {
    return false;
  }
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) && new Date(milliseconds).toISOString() === value;
}

function requestIp(request: Request): string {
  const forwardedFor = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwardedFor || request.headers.get('x-real-ip') || 'unknown';
}

function isRateLimited(request: Request): boolean {
  const now = Date.now();
  for (const [ip, window] of rateWindows) {
    if (now - window.startedAt >= RATE_WINDOW_MS) {
      rateWindows.delete(ip);
    }
  }

  const ip = requestIp(request);
  const current = rateWindows.get(ip);
  if (!current || now - current.startedAt >= RATE_WINDOW_MS) {
    rateWindows.set(ip, { startedAt: now, count: 1 });
    return false;
  }
  if (current.count >= RATE_LIMIT) {
    return true;
  }
  current.count += 1;
  return false;
}

type ParsedAnchorRequest =
  | { ok: true; request: AnchorRequest }
  | { ok: false; error: AnchorError };

function parseAnchorRequest(value: unknown): ParsedAnchorRequest {
  if (!isPlainObject(value)) {
    return {
      ok: false,
      error: { ok: false, code: 'BAD_REQUEST', message: 'Request body must be a JSON object.' },
    };
  }

  const unknownKey = Object.keys(value).find(key => !REQUEST_KEYS.has(key));
  if (unknownKey) {
    return {
      ok: false,
      error: { ok: false, code: 'UNKNOWN_FIELD', message: 'Request contains an unknown field.' },
    };
  }

  const { case_id, chunk_index, chunk_hash, chained_hash, timestamp } = value;
  if (typeof case_id !== 'string' || !CASE_ID_PATTERN.test(case_id)
    || typeof chunk_index !== 'number' || !Number.isInteger(chunk_index)
    || chunk_index < 0 || chunk_index > 100000
    || typeof chunk_hash !== 'string' || !isHex64(chunk_hash)
    || typeof chained_hash !== 'string' || !isHex64(chained_hash)
    || typeof timestamp !== 'string' || !isValidTimestamp(timestamp)) {
    return {
      ok: false,
      error: { ok: false, code: 'BAD_REQUEST', message: 'Request fields are invalid.' },
    };
  }

  return { ok: true, request: { case_id, chunk_index, chunk_hash, chained_hash, timestamp } };
}

export async function POST(request: Request): Promise<Response> {
  if (isRateLimited(request)) {
    return errorResponse(429, 'RATE_LIMITED', 'Too many requests. Retry shortly.');
  }

  let text: string;
  try {
    text = await request.text();
  } catch {
    return errorResponse(400, 'BAD_REQUEST', 'Request body could not be read.');
  }

  if (Buffer.byteLength(text, 'utf8') > 1024) {
    return errorResponse(413, 'BAD_REQUEST', 'Request body exceeds 1024 bytes.');
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return errorResponse(400, 'BAD_REQUEST', 'Content-Type must be application/json.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return errorResponse(400, 'BAD_REQUEST', 'Request body must be valid JSON.');
  }

  const parsedAnchorRequest = parseAnchorRequest(parsed);
  if (!parsedAnchorRequest.ok) {
    return Response.json(parsedAnchorRequest.error, { status: 400 });
  }

  try {
    const result = await insertAnchor(parsedAnchorRequest.request, toIstIso(Date.now()));
    if (result.status === 'CONFLICT') {
      return errorResponse(409, 'CONFLICT', 'An anchor already exists for this chunk with different data.');
    }

    const body: AnchorResponse = {
      ok: true,
      status: result.status,
      case_id: result.record.case_id,
      chunk_index: result.record.chunk_index,
      server_timestamp_ist: result.record.server_timestamp_ist,
    };
    return Response.json(body, { status: result.status === 'ANCHORED' ? 201 : 200 });
  } catch {
    return errorResponse(500, 'SERVER_ERROR', 'The anchor could not be stored.');
  }
}

export async function GET(request: Request): Promise<Response> {
  if (isRateLimited(request)) {
    return errorResponse(429, 'RATE_LIMITED', 'Too many requests. Retry shortly.');
  }

  const caseId = new URL(request.url).searchParams.get('case_id');
  if (!caseId || !CASE_ID_PATTERN.test(caseId)) {
    return errorResponse(400, 'BAD_REQUEST', 'case_id must be a lowercase UUID.');
  }

  try {
    const body: AnchorLookupResponse = {
      ok: true,
      case_id: caseId,
      records: await getAnchors(caseId),
    };
    return Response.json(body);
  } catch {
    return errorResponse(500, 'SERVER_ERROR', 'Anchors could not be retrieved.');
  }
}
