import { describe, expect, it } from 'vitest';
import { experimental_readRawConfig, unstable_readConfig } from 'wrangler';
import { SITE_BASE } from '../src/core/constants';

/** wrangler.jsonc, read by Wrangler itself so the test and the deploy agree on what it says. */
const raw = experimental_readRawConfig({ config: 'wrangler.jsonc' }).rawConfig as Record<
  string,
  unknown
>;

describe('wrangler.jsonc', () => {
  it('declares no routes, so a deploy never calls the routes API', () => {
    // The route lives in the Cloudflare dashboard. Declaring it here makes every
    // deploy fail after the upload (cloudflare/workers-sdk#15718).
    const config = unstable_readConfig({ config: 'wrangler.jsonc' }) as {
      routes?: unknown[];
      route?: unknown;
    };
    expect(config.routes ?? (config.route ? [config.route] : [])).toEqual([]);
    expect(raw).not.toHaveProperty('routes');
    expect(raw).not.toHaveProperty('route');
    expect(raw).not.toHaveProperty('env');
  });

  it('deploys to the Worker the dashboard route is attached to', () => {
    // A renamed Worker would deploy fine to somewhere nothing routes to.
    expect(raw.name).toBe('kakachu');
  });

  it('serves the build under the same base path as the app', () => {
    expect(raw.workers_dev).toBe(false);
    expect(raw.assets).toMatchObject({
      directory: './dist',
      base_path: SITE_BASE.replace(/\/$/, ''),
      run_worker_first: [`${SITE_BASE}api/*`],
    });
  });
});
