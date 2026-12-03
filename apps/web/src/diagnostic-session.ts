import { createSessionLog } from '../../../packages/diagnostics/session-log';

const errorTypes = new Set(['Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'URIError',
  'AggregateError', 'AbortError', 'TimeoutError', 'OperationError', 'NotSupportedError', 'QuotaExceededError']);

export function diagnosticError(error: unknown) {
  const type = error instanceof Error || error instanceof DOMException ? error.name : '';
  return errorTypes.has(type) ? type : 'Unknown';
}

export function createBrowserDiagnosticSession(version: string, world: string) {
  const ua = navigator.userAgent;
  // Keep stable technical fields and exclude raw user agent strings, paths, and error messages.
  const browser = ua.match(/(?:Edg|Chrome|Chromium|Firefox|Version)\/[0-9.]+/g)?.at(-1) ?? 'Unknown';
  const platform = ua.match(/Windows NT|Android|iPhone|iPad|Macintosh|Linux|CrOS/)?.[0] ?? 'Unknown';
  const entry = new URL(import.meta.url).pathname.match(/\/([\w-]+\.(?:js|ts))$/)?.[1] ?? 'unknown';
  const log = createSessionLog({ version, world, entry, buildMode: import.meta.env.MODE }, {
    browser, platform, threads: navigator.hardwareConcurrency || null,
    memoryGiB: (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null,
    touchPoints: navigator.maxTouchPoints,
  });
  window.addEventListener('error', event => {
    const script = event.filename?.match(/\/([\w-]+\.(?:js|ts))$/)?.[1];
    log.event('error', { type: diagnosticError(event.error), line: event.lineno ?? null, column: event.colno ?? null,
      script: script === entry ? script : null });
  }, true);
  window.addEventListener('unhandledrejection', event => log.event('unhandled-rejection', {
    type: diagnosticError(event.reason),
  }));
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
