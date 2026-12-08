import worker from './dist/server/index.js';
import {createAccessHandler} from './cloudflare-access.mjs';
export default {fetch:createAccessHandler(worker.fetch)};
