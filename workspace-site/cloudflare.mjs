import worker from './dist/server/index.js';
import {createAccessHandler} from './cloudflare-access.mjs';
import {createGithubHandler} from './cloudflare-github.mjs';
import {createMediaBucket, ResearchMedia} from './cloudflare-media.mjs';

export {ResearchMedia};

const access = createAccessHandler(worker.fetch);
const github = createGithubHandler(worker.fetch);
export default {
  fetch(request, env, ctx) {
    const handle = env.WORKSPACE_AUTH_MODE === 'github' ? github : access;
    if (env.MEDIA_STORE && !env.BUCKET) {
      return handle(request, {...env, BUCKET: createMediaBucket(env.MEDIA_STORE, worker.HttpError)}, ctx);
    }
    return handle(request, env, ctx);
  },
};
