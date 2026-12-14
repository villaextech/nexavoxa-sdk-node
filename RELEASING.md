# Releasing

The library publishes to npm from GitHub Actions when a tag `vX.Y.Z` is pushed: the tag runs
`publish.yml`. No token is stored: npm trusts this repository's workflow through OpenID Connect
("trusted publishing"), and each release carries a provenance record that links it to the run.

The publish workflow refuses a tag whose commit is not on `main`, and a tag that does not match
the package version. It runs every check, packs once, and publishes exactly that tarball from a
second job that never installs the code's dependencies.

## One-time setup

### 1. The GitHub repository

- Create it public, with `main` as the default branch, and push this folder to it.
- Protect `main`: pull requests only, with the checks from `ci.yml` required.
- Settings → Environments: create `npm`. In it:
  - Required reviewers: at least one maintainer, so every publish waits for a click.
  - Deployment branches and tags → Selected: add a tag rule, `v*`.
- Optional: a tag ruleset so only maintainers can create `v*` tags.

### 2. npm (the package must exist before npm can trust a workflow)

npm cannot attach a trusted publisher to a package name that has never been published, so the
first version is published once by hand. Use a pre-release so it never becomes the version
people get by default:

```sh
# On a clean checkout of main, logged in to npm (npm login) with two-factor authentication on.
npm ci --ignore-scripts
npm version 0.0.1-bootstrap.0 --no-git-tag-version
npm run build
npm publish --access public --tag bootstrap
git checkout -- package.json package-lock.json
```

Then, on npmjs.com → the `nexavoxa` package → Settings:

1. Trusted publishing → GitHub Actions:
   - Organisation or user, and repository: the GitHub organisation or user that owns the
     repository, and the repository's name
   - Workflow filename: `publish.yml`
   - Environment name: `npm`
2. **Push the first real tag (`v0.1.0`) within 2 days.** A new trusted-publisher setting that has
   not published within 2 days expires and has to be created again.
3. After that release works: Publishing access → "Require two-factor authentication and disallow
   tokens", and deprecate the bootstrap version:
   `npm deprecate nexavoxa@0.0.1-bootstrap.0 "Bootstrap release; install the latest version."`

## Each release

1. On a branch, set the new version: `npm version X.Y.Z --no-git-tag-version`.
2. Add the release to `CHANGELOG.md`.
3. Open a pull request to `main`. Merge it once the checks pass.
4. Tag the merge commit on `main` and push the tag:

   ```sh
   git switch main && git pull
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

5. In the Actions tab, open the publish run. The `build` job runs every check. Approve the
   `publish` job when it asks (that is the environment's reviewer step).
6. Check the package page: the new version, and its provenance (npm shows "Provenance").

A published version can never be replaced on npm. If a release is wrong, fix it and release the
next patch version.

## When the API changes

`spec/openapi.json` is a copy of the API's public OpenAPI document. It is the same file as
`docs-site/openapi.public.json` in the API repository, and the API serves it at
`/v1/openapi.public.json`. The contract test (`tests/unit/contract.test.ts`) fails when the
document has an operation the library does not cover, so a new API operation cannot ship without
a library update.

1. Replace `spec/openapi.json` with the current document.
2. Run `npm run gen:types`, and commit the regenerated `src/generated/openapi.ts` (the checks fail
   when it is out of date).
3. Run the tests. When the contract test fails, add the missing operation to the library, with
   tests, before releasing.
4. The Python library ([`nexavoxa` on PyPI](https://pypi.org/project/nexavoxa/)) and the .NET
   library ([`NexaVoxa` on NuGet](https://www.nuget.org/packages/NexaVoxa)) keep their own copies
   of the document: update them there too.

Every day, `.github/workflows/spec-drift.yml` compares `spec/openapi.json` with the document the
live API serves. When they differ, it opens one issue, "The live API's spec differs from
spec/openapi.json", that lists the operations and schemas that changed. It updates that issue
each day, and closes it when the copies match again. GitHub switches scheduled workflows off after
60 days without activity in a public repository; if that happens, switch it back on in the Actions
tab. Run it by hand there too ("Run workflow") after an API release.
