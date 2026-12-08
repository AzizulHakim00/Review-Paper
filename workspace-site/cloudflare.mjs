import worker from './dist/server/index.js';
import {createAccessHandler} from './cloudflare-access.mjs';
import {createMediaBucket, ResearchMedia} from './cloudflare-media.mjs';

export {ResearchMedia};

const handle = createAccessHandler(worker.fetch);
export default {
  fetch(request, env, ctx) {
    if (env.MEDIA_STORE && !env.BUCKET) {
      return handle(request, {...env, BUCKET: createMediaBucket(env.MEDIA_STORE, worker.HttpError)}, ctx);
    }
    return handle(request, env, ctx);
  },
};
