# Changesets

This folder holds [changesets](https://github.com/changesets/changesets): one small Markdown file per change that should be released, saying which packages it touches and how (patch, minor or major).

- Add one with `pnpm changeset` and commit it with your change.
- Each package is versioned on its own. The examples are private and never released.
- The repo is in beta pre-release mode (`pre.json`), so versions come out as `0.1.0-beta.0`, `0.1.0-beta.1` and so on. Leave it with `pnpm changeset pre exit` before the first stable release.
