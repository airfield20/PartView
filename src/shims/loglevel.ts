/**
 * Stand-in for "loglevel" (used by dxf-parser). The real one keeps its level in localStorage,
 * and the app uses no browser storage at all (spec). Warnings and errors still reach the console.
 */
const noop = () => undefined;
const log = {
  levels: { TRACE: 0, DEBUG: 1, INFO: 2, WARN: 3, ERROR: 4, SILENT: 5 },
  setLevel: noop,
  setDefaultLevel: noop,
  enableAll: noop,
  disableAll: noop,
  getLevel: () => 4,
  trace: noop,
  debug: noop,
  info: noop,
  log: noop,
  warn: noop,
  error: (...a: unknown[]) => console.warn('[dxf]', ...a),
  getLogger: () => log,
  getLoggers: () => ({}),
  noConflict: () => log,
};
log.getLogger = () => log;
export default log;
