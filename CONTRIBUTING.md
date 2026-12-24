# Contributing to this demo

This repository is Wisdom Dosoo's application demo for TensorPass, built on the published
`@tensorpass/aiconnect` packages. Upstream issues and pull requests belong to
[tensorpass/aiconnect](https://github.com/tensorpass/aiconnect); follow that repository's
`CONTRIBUTING.md` there.

## How a fix is reported

Every fix — on an issue, on a pull request, in either repository — is reported with one comment
in letter format:

1. **Salutation** addressing the reviewer by name.
2. **Thanks** for the specific finding, naming the case they reproduced.
3. **What has changed** — the commit, and the behaviour now.
4. **Evidence** — what the new test printed on the previous commit, and what passes now, with
   the commands run and their counts.
5. **One small request** if the reviewer owes an action (for example, a review where the check
   reads it), stated plainly with where and how.
6. **Sign-off** — "Kind regards, Wisdom Dosoo, @wisdom-dosoo".

No bare status lines: a fix comment a maintainer or reviewer can act on without opening the diff.

## Checks

Run what CI runs, in this order, before pushing:

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e   # after a build; needs Playwright's Chromium installed once
```

Needs Node.js 26 or later. The MCP server's tests run as part of `npm test`.
