import sseModule from 'express-sse-ts';

// a CommonJS package that sets exports.default: from ESM its default import is the whole module, so the class is .default
const {default: SSE} = sseModule;
const sse = new SSE();

export default sse;
