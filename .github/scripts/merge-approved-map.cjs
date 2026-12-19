// @ts-check
'use strict';

/**
 * Merges an approved community map pull request and starts the deploy.
 *
 * Runs from the "Map auto-merge" workflow (workflow_run), always with the
 * default branch's copy of this file. It trusts nothing from the triggering
 * run: every condition is re-read from the GitHub API, and the merge is pinned
 * to the exact commit that was approved and checked.
 *
 * Merges only when ALL of these hold:
 * - the PR is open, not a draft, and targets the default branch;
 * - it changes exactly one file, levels/community/<id>.json (so it cannot
 *   have changed the workflows that checked it);
 * - someone with write access, other than the author, approved the PR's
 *   current head commit, and no maintainer's latest review requests changes;
 * - the required checks ("check" and "level-pr") passed on that commit.
 *
 * Deploys happen only on push to main. A merge made with the workflow's own
 * token would not fire push workflows, so the merge uses `merger`: a client
 * for the MERGE_TOKEN secret (a fine-grained token for this repo with
 * Contents and Pull requests: read and write). Without it, nothing is merged
 * and a maintainer merges by hand; that push deploys as usual.
 */

const MAP_FILE = /^levels\/community\/([a-z0-9][a-z0-9-]{1,38}[a-z0-9])\.json$/;
const REQUIRED_CHECKS = ['check', 'level-pr'];
const WRITE_ROLES = new Set(['admin', 'maintain', 'write']);

/** Finds the one open PR a workflow run belongs to (fork PRs aren't listed in the payload). */
async function findPullRequest(github, repo, run) {
  const listed = (run.pull_requests || []).map((p) => p.number);
  if (listed.length === 1) {
    const { data } = await github.rest.pulls.get({ ...repo, pull_number: listed[0] });
    return data.state === 'open' ? data : null;
  }
  const open = await github.paginate(github.rest.pulls.list, {
    ...repo,
    state: 'open',
    per_page: 100,
  });
  const headRepo = run.head_repository && run.head_repository.full_name;
  const matches = open.filter(
    (p) =>
      p.head.sha === run.head_sha ||
      (p.head.ref === run.head_branch && p.head.repo && p.head.repo.full_name === headRepo),
  );
  return matches.length === 1 ? matches[0] : null;
}

async function hasWriteAccess(github, repo, username) {
  try {
    const { data } = await github.rest.repos.getCollaboratorPermissionLevel({ ...repo, username });
    return WRITE_ROLES.has(data.role_name) || WRITE_ROLES.has(data.permission);
  } catch {
    return false;
  }
}

/**
 * Decides whether `pr` may be merged now.
 * @returns {Promise<{ ok: true, id: string, added: boolean } | { ok: false, reason: string }>}
 */
async function evaluate(github, repo, pr, defaultBranch) {
  const no = (reason) => ({ ok: false, reason });
  if (pr.state !== 'open') return no('not open');
  if (pr.draft) return no('draft');
  if (pr.base.ref !== defaultBranch) return no(`targets ${pr.base.ref}, not ${defaultBranch}`);

  const files = await github.paginate(github.rest.pulls.listFiles, {
    ...repo,
    pull_number: pr.number,
    per_page: 100,
  });
  if (files.length !== 1) return no(`changes ${files.length} files; a map PR changes exactly one`);
  const file = files[0];
  const match = MAP_FILE.exec(file.filename);
  if (!match) return no(`${file.filename} is not a community map file`);
  if (file.status !== 'added' && file.status !== 'modified')
    return no(`map file was ${file.status}`);

  const head = pr.head.sha;
  const reviews = await github.paginate(github.rest.pulls.listReviews, {
    ...repo,
    pull_number: pr.number,
    per_page: 100,
  });
  // Each reviewer's latest decision (comments don't change it).
  const latest = new Map();
  for (const r of reviews) {
    if (!r.user || !['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state)) continue;
    latest.set(r.user.login, r);
  }
  let approvedBy = null;
  for (const [login, r] of latest) {
    if (login === pr.user.login) continue;
    if (!(await hasWriteAccess(github, repo, login))) continue;
    if (r.state === 'CHANGES_REQUESTED') return no(`${login} requested changes`);
    if (r.state === 'APPROVED' && r.commit_id === head) approvedBy = login;
  }
  if (!approvedBy) return no('no maintainer approval of the current commit');

  const runs = await github.paginate(github.rest.checks.listForRef, {
    ...repo,
    ref: head,
    per_page: 100,
  });
  for (const name of REQUIRED_CHECKS) {
    const named = runs.filter((c) => c.name === name);
    if (named.length === 0) return no(`check "${name}" has not run yet`);
    const last = named.reduce((a, b) => (b.id > a.id ? b : a));
    if (last.status !== 'completed') return no(`check "${name}" is still running`);
    if (last.conclusion !== 'success') return no(`check "${name}" ${last.conclusion}`);
  }
  return { ok: true, id: match[1], added: file.status === 'added', approvedBy };
}

module.exports = async function run({ github, merger, context, core }) {
  const repo = context.repo;
  const runInfo = context.payload.workflow_run;
  const defaultBranch = context.payload.repository.default_branch;
  const pr = await findPullRequest(github, repo, runInfo);
  if (!pr) {
    core.info('No single open pull request for this run; nothing to do.');
    return { merged: false };
  }
  const result = await evaluate(github, repo, pr, defaultBranch);
  if (!result.ok) {
    core.info(`PR #${pr.number} not merged: ${result.reason}.`);
    return { merged: false, reason: result.reason };
  }

  if (!merger) {
    core.notice(
      `PR #${pr.number} is approved and green, but MERGE_TOKEN is not set: merge it by hand.`,
    );
    return { merged: false, reason: 'no MERGE_TOKEN' };
  }
  const verb = result.added ? 'Add' : 'Update';
  try {
    await merger.rest.pulls.merge({
      ...repo,
      pull_number: pr.number,
      sha: pr.head.sha, // refuse if anything was pushed after the approval
      merge_method: 'squash',
      commit_title: `${verb} community map ${result.id} (#${pr.number})`,
    });
  } catch (e) {
    core.setFailed(`Could not merge PR #${pr.number}: ${e.message}`);
    return { merged: false, reason: e.message };
  }
  await github.rest.issues.createComment({
    ...repo,
    issue_number: pr.number,
    body: `Approved by ${result.approvedBy} and merged. Deploying now; this PR gets a link once the map is live.`,
  });
  core.info(`Merged PR #${pr.number} (${result.id}); the push to ${defaultBranch} deploys it.`);
  return { merged: true, id: result.id };
};

module.exports.evaluate = evaluate;
module.exports.findPullRequest = findPullRequest;
