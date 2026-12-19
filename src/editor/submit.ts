import { SITE_BASE } from '../core/constants';
import type { CourseLevel, LevelIssue, Submission } from '../core/level';

/**
 * Submitting a map:
 *  1. The player solves a Cloudflare Turnstile challenge.
 *  2. POST /api/submission checks the challenge, re-validates the map and
 *     returns an Ed25519 signature over it.
 *  3. The signed JSON goes to GitHub's "new file" page, which forks the repo
 *     for the contributor and lets them open a pull request.
 */

/** Cloudflare's documented always-pass test key, used only in local development. */
const TEST_SITE_KEY = '1x00000000000000000000AA';

export const TURNSTILE_SITE_KEY: string | null =
  import.meta.env.VITE_TURNSTILE_SITE_KEY ?? (import.meta.env.DEV ? TEST_SITE_KEY : null);

/** GitHub starts failing somewhere above ~6 KB of URL; stay well under. */
const MAX_PREFILL_URL = 5000;

interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: 'light' | 'dark' | 'auto';
      action?: string;
      callback: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    },
  ): string;
  reset(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let turnstileLoading: Promise<TurnstileApi> | null = null;

export function loadTurnstile(): Promise<TurnstileApi> {
  turnstileLoading ??= new Promise((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.onload = () =>
      window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile failed to start'));
    script.onerror = () => reject(new Error('Could not load the human check (Turnstile)'));
    document.head.append(script);
  });
  return turnstileLoading;
}

export class SubmissionError extends Error {
  constructor(
    message: string,
    readonly issues: LevelIssue[] = [],
  ) {
    super(message);
  }
}

export interface SignatureResult {
  submission: Submission;
  /** The id is already published by this author: the PR edits the existing file. */
  update: boolean;
}

export async function requestSignature(
  level: CourseLevel,
  turnstileToken: string,
): Promise<SignatureResult> {
  let res: Response;
  try {
    res = await fetch(`${SITE_BASE}api/submission`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ level, turnstileToken }),
    });
  } catch {
    throw new SubmissionError('Could not reach the submission service. Check your connection.');
  }
  const body = (await res.json().catch(() => ({}))) as {
    submission?: Submission;
    update?: boolean;
    error?: string;
    issues?: LevelIssue[];
  };
  if (!res.ok || !body.submission) {
    throw new SubmissionError(
      body.error ?? `Submission failed (HTTP ${res.status})`,
      body.issues ?? [],
    );
  }
  return { submission: body.submission, update: body.update === true };
}

export interface GitHubHandoff {
  url: string;
  /** True when the file content is already filled in on GitHub's page. */
  prefilled: boolean;
}

export function githubNewFileUrl(
  repo: string,
  id: string,
  json: string,
  branch = 'main',
): GitHubHandoff {
  // `id` is already restricted to [a-z0-9-], so the path needs no escaping.
  const base = `https://github.com/${repo}/new/${branch}?filename=levels/community/${id}.json`;
  const full = `${base}&value=${encodeURIComponent(json)}`;
  return full.length <= MAX_PREFILL_URL
    ? { url: full, prefilled: true }
    : { url: base, prefilled: false };
}

/** GitHub's "edit file" page for updating an already published map (it can't be pre-filled). */
export function githubEditFileUrl(repo: string, id: string, branch = 'main'): GitHubHandoff {
  return {
    url: `https://github.com/${repo}/edit/${branch}/levels/community/${id}.json`,
    prefilled: false,
  };
}
