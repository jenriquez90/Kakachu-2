import { LIMITS, SITE_BASE } from '../core/constants';
import { parseLevel, type Level, type LevelIssue } from '../core/level';
import { MANIFEST_PATH, type Manifest, type ManifestEntry } from '../core/manifest';
import { solveCourse } from '../core/solver';

/** GitHub repo that community maps are submitted to (owner/name). */
export const GITHUB_REPO: string = import.meta.env.VITE_GITHUB_REPO ?? 'jenriquez90/Kakachu-2';

/**
 * The manifest is served with "always revalidate" caching, and `no-cache`
 * makes the browser check for a newer one every time, so maps merged
 * since the page loaded show up without a reload.
 */
export async function fetchManifest(): Promise<Manifest> {
  const res = await fetch(SITE_BASE + MANIFEST_PATH, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load the map list (HTTP ${res.status})`);
  return (await res.json()) as Manifest;
}

/** Map files are content-hashed, so the default (long-lived) cache is correct. */
export async function fetchLevel(entry: ManifestEntry): Promise<Level> {
  const res = await fetch(SITE_BASE + entry.file);
  if (!res.ok) throw new Error(`Could not load "${entry.name}" (HTTP ${res.status})`);
  const parsed = parseLevel(await res.json());
  if (!parsed.ok) throw new Error(`"${entry.name}" is not a valid map`);
  return parsed.level;
}

export interface ReviewLevel {
  pr: number;
  title: string;
  prAuthor: string;
  path: string;
  level: Level | null;
  issues: LevelIssue[];
}

interface PullResponse {
  title: string;
  user: { login: string };
  head: { sha: string; repo: { full_name: string } | null };
}

interface PullFile {
  filename: string;
  status: string;
}

/**
 * Review mode (?review=<PR number>): load the map from an open PR so a
 * maintainer can play it before approving. Uses 2 unauthenticated GitHub API
 * calls; the raw file URL is pinned to the PR's head commit.
 */
export async function fetchReviewLevel(pr: number): Promise<ReviewLevel> {
  const api = `https://api.github.com/repos/${GITHUB_REPO}/pulls/${pr}`;
  const headers = { Accept: 'application/vnd.github+json' };
  const [pullRes, filesRes] = await Promise.all([
    fetch(api, { headers }),
    fetch(`${api}/files?per_page=100`, { headers }),
  ]);
  if (pullRes.status === 403 || pullRes.status === 429) {
    throw new Error('GitHub API rate limit reached (60 requests/hour). Try again later.');
  }
  if (!pullRes.ok || !filesRes.ok) throw new Error(`PR #${pr} not found in ${GITHUB_REPO}`);
  const pull = (await pullRes.json()) as PullResponse;
  const files = (await filesRes.json()) as PullFile[];
  const mapFile = files.find(
    (f) => f.status !== 'removed' && /^levels\/community\/[^/]+\.json$/.test(f.filename),
  );
  if (!mapFile) throw new Error(`PR #${pr} doesn't add a map under levels/community/`);
  if (!pull.head.repo) throw new Error(`PR #${pr}'s fork was deleted`);

  const raw = `https://raw.githubusercontent.com/${pull.head.repo.full_name}/${pull.head.sha}/${mapFile.filename}`;
  const res = await fetch(raw);
  if (!res.ok) throw new Error(`Could not download ${mapFile.filename}`);
  const text = await res.text();

  const base = { pr, title: pull.title, prAuthor: pull.user.login, path: mapFile.filename };
  if (text.length > LIMITS.maxFileBytes) {
    return { ...base, level: null, issues: [{ path: '(file)', message: 'file too large' }] };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ...base, level: null, issues: [{ path: '(file)', message: 'not valid JSON' }] };
  }
  const parsed = parseLevel(json);
  if (!parsed.ok) return { ...base, level: null, issues: parsed.issues };
  const issues: LevelIssue[] = [];
  if (parsed.level.mode === 'course') {
    const solve = solveCourse(parsed.level);
    if (!solve.beatable)
      issues.push({ path: 'entities', message: `impossible past x ≈ ${solve.furthestX}` });
    else if (!solve.fair)
      issues.push({ path: 'entities', message: `too tight near x ≈ ${solve.tightest?.x}` });
  }
  return { ...base, level: parsed.level, issues };
}
