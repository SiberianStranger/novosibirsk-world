import { createSessionLog } from '../../../packages/diagnostics/session-log';
import { createSessionJournal, indexedSessionStorage } from '../../../packages/diagnostics/session-journal';

const errorTypes = new Set(['Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'URIError',
  'AggregateError', 'AbortError', 'TimeoutError', 'OperationError', 'NotSupportedError', 'QuotaExceededError']);

export function diagnosticError(error: unknown) {
  const type = error instanceof Error || error instanceof DOMException ? error.name : '';
  return errorTypes.has(type) ? type : 'Unknown';
}

export function errorDetails(error: unknown, entry?: string) {
  const type = diagnosticError(error);
  if (!(error instanceof Error)) return { type, message: null, positions: null };
  const scrubbed = error.message.slice(0, 2048)
    .replace(/\b(?:https?|wss?|file|blob|data):[^\s)"'<>]*/gi, '[URL]')
    .replace(/\b(?:Bearer|Basic)\s+\S+/gi, '[authorization]')
    .replace(/\b(token|secret|password|cookie|api[_-]?key|authorization|session[_-]?id)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]')
    .replace(/(?:\b[A-Za-z]:[\\/]|\/(?:home|Users|tmp|var)\/)[^\s)"'<>]+/g, '[path]')
    .replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, '[email]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[IP]')
    .replace(/[A-Za-z0-9_=-]{32,}/g, '[opaque]').replace(/[\r\n\t]+/g, ' ').slice(0, 320);
  // Keep known browser and game failure text. Arbitrary Error payloads can
  // contain saved data or other user-provided text even after redaction.
  const message = scrubbed.match(/^(?:(?:World|Regional|North corridor) HTTP \d{3}|WebGL context lost|Failed to fetch|Load failed|Cannot read properties of (?:undefined|null)|Cannot convert undefined or null to object|Maximum call stack size exceeded|Regional save tile unavailable|Regional save preparation superseded|Regional asset checksum|Regional asset size|Out of memory|ResizeObserver loop limit exceeded)/i)?.[0] ?? null;
  const positions = (error.stack ?? '').split('\n').slice(1, 8).flatMap(row => {
    const match = row.match(/\/([\w-]+\.(?:js|ts))(?::(\d+))(?::(\d+))?/);
    return match && match[1] === entry ? [`${match[1]}:${match[2]}:${match[3] ?? '0'}`] : [];
  }).join(' ');
  return { type, message, positions: positions || null };
}

export function createBrowserDiagnosticSession(version: string, world: string) {
  const ua = navigator.userAgent;
  // Keep stable technical fields and exclude raw user agent strings, paths, and error messages.
  const browser = ua.match(/(?:Edg|Chrome|Chromium|Firefox|Version)\/[0-9.]+/g)?.at(-1) ?? 'Unknown';
  const platform = ua.match(/Windows NT|Android|iPhone|iPad|Macintosh|Linux|CrOS/)?.[0] ?? 'Unknown';
  const entry = new URL(import.meta.url).pathname.match(/\/([\w-]+\.(?:js|ts))$/)?.[1] ?? 'unknown';
  const session = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  let storage;
  try { if (typeof indexedDB !== 'undefined') storage = indexedSessionStorage(session, indexedDB); } catch {}
  const log = createSessionLog({ version, world, entry, buildMode: import.meta.env.MODE }, {
    browser, platform, threads: navigator.hardwareConcurrency || null,
    memoryGiB: (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null,
    touchPoints: navigator.maxTouchPoints,
  }, () => performance.now(), createSessionJournal(session, storage));
  window.addEventListener('error', event => {
    const script = event.filename?.match(/\/([\w-]+\.(?:js|ts))$/)?.[1];
    log.event('error', { ...errorDetails(event.error, entry), line: event.lineno ?? null, column: event.colno ?? null,
      script: script === entry ? script : null });
  }, true);
  window.addEventListener('unhandledrejection', event => log.event('unhandled-rejection', errorDetails(event.reason, entry)));
  return log;
}

export function rendererDetails(gl: WebGL2RenderingContext) {
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const label = (value: unknown) => typeof value === 'string' ? value.slice(0, 180) : null;
  return {
    renderer: label(gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
    vendor: label(gl.getParameter(debug ? debug.UNMASKED_VENDOR_WEBGL : gl.VENDOR)),
    api: label(gl.getParameter(gl.VERSION)),
    gpuTimer: Boolean(gl.getExtension('EXT_disjoint_timer_query_webgl2')),
  };
}
