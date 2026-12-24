# Publishing the editor, and going back to an earlier build

The editor at <https://oxidane-z.github.io/kabelschau/> is a static site, built from one commit on `main`. This page says how
a build gets there, how to see which one is there, and how to put an earlier one back.

## How a build is published

1. A pull request is merged into `main`. That starts **CI** on the merge commit (`.github/workflows/ci.yml`, about ten minutes).
2. When that run has passed, **Pages** starts (`.github/workflows/pages.yml`, about one minute). It looks for the newest commit
   on `main` whose CI passed, builds `web/` from it and puts it up.

Nobody is asked in between. GitHub itself needs no approval either: `main` has no protection rule, and the environment
`github-pages` no reviewer. The merge is the decision, and it is the owner's.

If CI fails on `main`, nothing is published, and the build before stays.

**Running something again does not bring an old commit back.** Pages takes the newest commit that passed, also when it is
started by hand (`gh workflow run pages.yml`), when an old run of it is run again as a whole, and when CI is run again for an
old commit. To go back, `main` itself has to go back.

(From how the workflow is written, running again only the job *build* of an old run should publish the commit that run had
chosen. This was not tried. It would last only until the next commit on `main` passes CI, so it is no way back to rely on.)

## Which build is live, and which was there before

The version in the top bar does not tell: it stays the same from one release to the next. The runs of Pages do. This lists
the commits they published, newest first:

```bash
for id in $(gh run list --workflow pages.yml --status success --limit 5 --json databaseId --jq '.[].databaseId'); do
  gh run view "$id" --json createdAt --jq .createdAt
  gh run view "$id" --log | grep -m1 -oE 'ref: [0-9a-f]{40}'
done
```

The first one is live. On the web, the summary of a run (Actions > Pages) names its commit as well. Take the commit from
there: the list of deployments shows what was newest on `main` when the run began, which can be another one.

`git log --first-parent --oneline origin/main` shows the pull requests in the order they were merged. The last good build is
the newest one in the list above that comes before the pull request that broke something.

## Putting an earlier build back

1. Look at what changed in the meantime, and whether a design can say more now than it could then:

   ```bash
   git fetch origin
   git log --first-parent --oneline <good>..origin/main
   git diff <good> origin/main -- src/kabelschau/fields.json
   ```

   If the last command prints anything, read [what the older build does with newer designs](#designs-of-the-newer-build) first.

2. Make a branch that takes the change back. **If one pull request is to blame**, take back that one:

   ```bash
   git switch -c take-back origin/main
   git revert -m 1 <merge commit of the pull request>
   ```

   `-m 1` keeps `main` as it was before the merge and undoes all the pull request brought, in one commit. (The button
   *Revert* on the merged pull request does the same.) Later pull requests stay. Where they touch the same lines, git stops
   and asks.

   **If it is not clear which one**, go back to the last good commit as a whole:

   ```bash
   git switch -c take-back origin/main
   git restore --source=<good> --staged --worktree :/
   git commit -m "Go back to <good>"
   git diff <good>          # prints nothing: the files are exactly those
   ```

3. Open a pull request. The owner has to say yes to it, and merges it:

   ```bash
   git push -u origin take-back
   gh pr create --fill
   gh pr merge --merge
   ```

   CI runs on `main` after the merge in any case, and nothing is published unless it passes. So in a hurry there is no need
   to wait for the checks of the pull request first. From the merge on it takes about eleven minutes.

4. Check it with the list above. The first commit in it has to be the merge you just made. Then open the site.

**Bringing the change back later.** Both ways add a commit and remove none. For git the old branch is therefore still merged,
and merging it again does nothing ("Already up to date"). Revert the commit that took it back, and repair on top of that:

```bash
git switch -c again origin/main
git revert <the commit of step 2>
```

## What people see

- **A page that is open** goes on as it is. When it is loaded again, it is the build that is on the site then, be it newer
  or older.
- **Without a network** a browser shows the build it stored last. It stores the one on the site, whole, at the first visit
  with a network, and changes over when no tab of the other build is open any more.
- **Harnesses, the library and the settings** are kept by the browser and not by the site. Publishing touches none of them.

### Designs of the newer build

An older build does not know what came after it. What it does with it depends on how old it is:

| The build that is put back | A file of a format it does not know | A harness a newer build kept in the browser, in such a format |
| --- | --- | --- |
| from 0.3.0 on | refused, with the number it has | not opened, left as it is, and named, with a button to download it |
| 21 December 2026 (`f6c4f43`) up to 0.3.0 | refused, with the number it has | opened **without a word**. Nothing in it is lost, but a file saved from it has a lower format number, and so has the harness once it is changed there |
| before that, 0.2.0 included | opened, or refused from `8cc52f9` on | opened without what it does not know, and **saved without it**. Do not go back that far |

Not every change has a new format number. Coaxial cables and twisted wires came with pull request 23 and share format 5 with
cables bought finished. A build before that opens a file with them and does not say that it knows neither. It asks for the
gauge and colour of a coax, and cuts twisted wires to the length of their run, **which is too short**.

So before going back past such a change, tell who uses the editor to save their harnesses (File > Save all harnesses, a ZIP
that has to be unpacked before its files can be opened), and to make no cut list in the older build of a harness that was
edited in the newer one. When the newer build is up again, it finds the harnesses with all that was in them.

## What was tried, and what was not

Tried: the commands that only read, both ways of going back and the way forward again in a copy of the repository, harnesses
taken through the build of `8579150` and back, and a browser that meets a newer and an older build, played in
`web/tests/offline.test.ts`. Not tried: going back on the site itself, and a build that has no offline copy at all (before
`f6c4f43`), where browsers may go on showing the newer one without a network.
