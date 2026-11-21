# Consumer smoke test

Checks the packages the way a user gets them from npm. `run.mjs` packs `@trustjudge/core`, `@trustjudge/playwright` and `@trustjudge/vitest`, copies [`project/`](project) to a fresh folder in the OS temp directory (outside the repo, so nothing from the workspace leaks in), installs the tarballs there with plain npm, and checks:

| Check                    | What it proves                                                                                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tarball contents         | Each tarball has `dist`, both type files, `README.md` and `LICENSE`, ships no `src`, tests or CommonJS CLI, and has no leftover `workspace:` or `catalog:` versions. |
| ESM import / CJS require | Plain Node loads the right build for `import` and for `require()`, the adapters share one copy of core, and the matchers work with a fake judge.                     |
| CLI                      | npm wires up the `trustjudge` command and `trustjudge --help` runs.                                                                                                  |
| Types                    | A strict consumer (`skipLibCheck: false`) type-checks with TypeScript 5, 6 and latest, under `NodeNext` (ESM and CJS files) and `Bundler` resolution.                |
| attw                     | [Are the Types Wrong](https://github.com/arethetypeswrong/arethetypeswrong.github.io) finds no type resolution problems in any mode.                                 |
| Playwright runner        | `expect.extend` with the Playwright adapter passes and fails as it should inside a real `playwright test` run (no browser needed).                                   |
| Vitest runner            | The same inside `vitest run`. Skipped, and listed as skipped, on Node versions the installed Vitest does not support (Vitest 5 needs Node 22.12+).                   |

## Running it

```sh
pnpm smoke:consumer                    # build, pack, then test (needs the repo toolchain)
node scripts/consumer-smoke/run.mjs --tarballs <dir>   # test tarballs packed earlier
node scripts/consumer-smoke/run.mjs --keep             # keep the temp project to poke at
```

It needs network access for `npm install`. `run.mjs` only uses Node built-ins, so with `--tarballs` it runs on every Node version the packages support (22+), even though building the repo needs Node 22.18+. CI uses that split: pack once on Node 22, then smoke test on Node 22 and the latest LTS.
