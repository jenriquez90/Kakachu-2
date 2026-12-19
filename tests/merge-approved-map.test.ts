import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const run = require('../.github/scripts/merge-approved-map.cjs') as (args: unknown) => Promise<{
  merged: boolean;
  reason?: string;
}>;

interface State {
  prs: Record<string, unknown>[];
  files: { filename: string; status: string }[];
  reviews: { user: { login: string }; state: string; commit_id: string }[];
  roles: Record<string, string>;
  checks: { id: number; name: string; status: string; conclusion: string | null }[];
  mergeError?: string;
  /** MERGE_TOKEN secret not configured. */
  noMergeToken?: boolean;
}

function setup(change: (s: State) => void = () => {}) {
  const state: State = {
    prs: [
      {
        number: 7,
        state: 'open',
        draft: false,
        base: { ref: 'main' },
        head: { sha: 'abc', ref: 'patch-1', repo: { full_name: 'octocat/Kakachu-2' } },
        user: { login: 'octocat' },
      },
    ],
    files: [{ filename: 'levels/community/my-map.json', status: 'added' }],
    reviews: [{ user: { login: 'jenriquez90' }, state: 'APPROVED', commit_id: 'abc' }],
    roles: { jenriquez90: 'admin' },
    checks: [
      { id: 1, name: 'check', status: 'completed', conclusion: 'success' },
      { id: 2, name: 'level-pr', status: 'completed', conclusion: 'success' },
    ],
  };
  change(state);
  const calls = {
    merged: [] as Record<string, unknown>[],
    /** Merges attempted with the workflow token (must never happen: they don't trigger the deploy). */
    workflowTokenMerges: 0,
    comments: [] as Record<string, unknown>[],
    failed: null as string | null,
  };
  const data = <T>(d: T) => Promise.resolve({ data: d });
  const github = {
    paginate: async (fn: (p: unknown) => Promise<{ data: unknown[] }>, params: unknown) =>
      (await fn(params)).data,
    rest: {
      pulls: {
        get: ({ pull_number }: { pull_number: number }) =>
          data(state.prs.find((p) => p.number === pull_number)),
        list: () => data(state.prs.filter((p) => p.state === 'open')),
        listFiles: () => data(state.files),
        listReviews: () => data(state.reviews),
        merge: async () => void calls.workflowTokenMerges++,
      },
      repos: {
        getCollaboratorPermissionLevel: ({ username }: { username: string }) =>
          data({
            role_name: state.roles[username] ?? 'read',
            permission: state.roles[username] ?? 'read',
          }),
      },
      checks: { listForRef: () => data(state.checks) },
      issues: { createComment: async (a: Record<string, unknown>) => void calls.comments.push(a) },
    },
  };
  const context = {
    repo: { owner: 'jenriquez90', repo: 'Kakachu-2' },
    payload: {
      // A fork PR: GitHub leaves pull_requests empty, so the PR is found by its head.
      workflow_run: {
        pull_requests: [],
        head_sha: 'abc',
        head_branch: 'patch-1',
        head_repository: { full_name: 'octocat/Kakachu-2' },
      },
      repository: { default_branch: 'main' },
    },
  };
  // The MERGE_TOKEN client: its merge is a real push, so it triggers Deploy.
  const merger = state.noMergeToken
    ? null
    : {
        rest: {
          pulls: {
            merge: async (args: Record<string, unknown>) => {
              if (state.mergeError) throw new Error(state.mergeError);
              calls.merged.push(args);
              return { data: { merged: true } };
            },
          },
        },
      };
  const core = {
    info: () => {},
    notice: () => {},
    setFailed: (m: string) => void (calls.failed = m),
  };
  return { go: () => run({ github, merger, context, core }), calls };
}

describe('map auto-merge', () => {
  it('merges an approved, green map PR at the approved commit, with the merge token', async () => {
    const { go, calls } = setup();
    expect((await go()).merged).toBe(true);
    expect(calls.merged).toEqual([
      expect.objectContaining({
        pull_number: 7,
        sha: 'abc',
        merge_method: 'squash',
        commit_title: 'Add community map my-map (#7)',
      }),
    ]);
    expect(calls.workflowTokenMerges).toBe(0);
    expect(calls.comments).toHaveLength(1);
  });

  it('calls an edit of an existing map an update', async () => {
    const { go, calls } = setup((s) => (s.files[0]!.status = 'modified'));
    await go();
    expect(calls.merged[0]!.commit_title).toBe('Update community map my-map (#7)');
  });

  const refused: [string, (s: State) => void, RegExp][] = [
    [
      'the author approving their own PR',
      (s) => (s.reviews = [{ user: { login: 'octocat' }, state: 'APPROVED', commit_id: 'abc' }]),
      /no maintainer approval/,
    ],
    [
      'an approval from someone without write access',
      (s) => (s.reviews = [{ user: { login: 'rando' }, state: 'APPROVED', commit_id: 'abc' }]),
      /no maintainer approval/,
    ],
    [
      'an approval of an older commit (pushed to after approval)',
      (s) => (s.reviews[0]!.commit_id = 'old'),
      /no maintainer approval/,
    ],
    [
      'a maintainer requesting changes',
      (s) => {
        s.roles.alice = 'maintain';
        s.reviews.push({ user: { login: 'alice' }, state: 'CHANGES_REQUESTED', commit_id: 'abc' });
      },
      /alice requested changes/,
    ],
    [
      'an approval later dismissed',
      (s) =>
        s.reviews.push({ user: { login: 'jenriquez90' }, state: 'DISMISSED', commit_id: 'abc' }),
      /no maintainer approval/,
    ],
    [
      'a PR that also changes code',
      (s) => s.files.push({ filename: '.github/workflows/level-pr.yml', status: 'modified' }),
      /changes 2 files/,
    ],
    [
      'a file outside levels/community',
      (s) => (s.files[0]!.filename = 'levels/official/my-map.json'),
      /not a community map file/,
    ],
    ['a deleted map', (s) => (s.files[0]!.status = 'removed'), /was removed/],
    ['a failing map check', (s) => (s.checks[1]!.conclusion = 'failure'), /"level-pr" failure/],
    [
      'a check still running',
      (s) => {
        s.checks[0]!.status = 'in_progress';
        s.checks[0]!.conclusion = null;
      },
      /"check" is still running/,
    ],
    ['a check that never ran', (s) => s.checks.splice(0, 1), /"check" has not run/],
    ['a draft PR', (s) => (s.prs[0]!.draft = true), /draft/],
    ['a PR into another branch', (s) => (s.prs[0]!.base = { ref: 'dev' }), /targets dev/],
  ];
  for (const [name, change, reason] of refused) {
    it(`does not merge ${name}`, async () => {
      const { go, calls } = setup(change);
      const result = await go();
      expect(result.merged).toBe(false);
      expect(result.reason).toMatch(reason);
      expect(calls.merged).toEqual([]);
      expect(calls.workflowTokenMerges).toBe(0);
    });
  }

  it('leaves the merge to a maintainer when MERGE_TOKEN is not set', async () => {
    const { go, calls } = setup((s) => (s.noMergeToken = true));
    const result = await go();
    expect(result).toEqual({ merged: false, reason: 'no MERGE_TOKEN' });
    expect(calls.workflowTokenMerges).toBe(0);
    expect(calls.comments).toEqual([]);
  });

  it('uses the latest run of a re-run check', async () => {
    const { go, calls } = setup((s) =>
      s.checks.unshift({ id: 0, name: 'level-pr', status: 'completed', conclusion: 'failure' }),
    );
    expect((await go()).merged).toBe(true);
    expect(calls.merged).toHaveLength(1);
  });

  it('does nothing when the run matches no single open PR', async () => {
    const { go, calls } = setup((s) => s.prs.push({ ...s.prs[0]!, number: 8 }));
    expect((await go()).merged).toBe(false);
    expect(calls.merged).toEqual([]);
  });

  it('reports a failed merge (e.g. pushed to after approval)', async () => {
    const { go, calls } = setup((s) => (s.mergeError = 'Head branch was modified'));
    expect((await go()).merged).toBe(false);
    expect(calls.failed).toMatch(/Head branch was modified/);
    expect(calls.comments).toEqual([]);
  });
});
