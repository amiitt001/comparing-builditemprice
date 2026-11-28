/**
 * Compatibility shim.
 *
 * The HTTP client now lives in `src/services/api.js` (Axios instance +
 * interceptors). Everything is re-exported here so existing imports such as
 * `import { get } from '../api'` keep working unchanged.
 */
export * from './services/api';
