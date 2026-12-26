#!/usr/bin/env bash
# Makes history.bundle, the small repository that the history tests clone. Run it only to change that history:
#
#   tests/fixtures/make-history.sh <new empty folder>
#
# The commits are signed with your own key, under a neutral name. The tests never commit, so they need no key.
# Every commit has the same date, and it is earlier than the `verified` dates, because the rules must not depend on clocks.
#
#   main:   base -- code -- typo -- same          one line of work
#   merged: base -- code-b --------- merge -- later   code changed beside a stamp, then after the merge
#               \-- stamp ----------/
set -euo pipefail
folder=${1:?name a new folder}
target=$(cd "$(dirname "$0")" && pwd)/history.bundle
git init -q -b main "$folder"
cd "$folder"
git config user.name 'Closeout tests'
git config user.email 'tests@example.invalid'
git config core.autocrlf false
git config core.excludesFile ''
export GIT_AUTHOR_DATE='2026-01-01T00:00:00Z' GIT_COMMITTER_DATE='2026-01-01T00:00:00Z'

FIRST=2026-02-01T10:00:00Z
SECOND=2026-03-01T10:00:00Z

# spec <name> <status> <verified> <code entry, or nothing>
spec() {
  local code='code: []'
  if [ -n "$4" ]; then code=$'code:\n  - '$4; fi
  printf -- '---\nstatus: %s\nverified: %s\n%s\n---\n\n# %s\n\n## Outcome\n\nBuilt as designed.\n' "$2" "$3" "$code" "$1" > "specs/$1.md"
}
save() { git add -A; git commit -q -m "$1"; }

mkdir -p specs a b c 'd é' sub
echo 1 | tee a/x.txt b/x.txt c/x.txt 'd é/x.txt' sub/file.txt sub/file.txt2 > a/y.txt
spec drift implemented $FIRST a/
spec approved approved $FIRST a
spec built built $FIRST a/
spec draft draft $FIRST a/
spec none implemented $FIRST ''
spec same implemented $FIRST b/
spec quiet implemented $FIRST c/
spec moved-1 implemented $FIRST a/
spec moved-2 implemented $FIRST a/
spec accent implemented $FIRST 'd é/'
spec file implemented $FIRST sub/file.txt
spec example implemented $FIRST a/
printf '\n```yaml\nverified: 2020-01-01T00:00:00Z\n```\n' >> specs/example.md
save base
git branch merged

echo 2 | tee a/x.txt 'd é/x.txt' > sub/file.txt2
save code

mkdir -p docs/specs
echo typo >> specs/drift.md
sed -i 's/2020-01-01/2020-01-02/' specs/example.md
git mv specs/moved-1.md docs/specs/moved-1.md
git mv specs/moved-2.md specs/renamed.md
echo 'also edited' >> specs/renamed.md
save typo

echo 2 > b/x.txt
sed -i "s/$FIRST/$SECOND/" specs/same.md
save same

git checkout -q merged
echo 2 > a/x.txt
save code-b
git checkout -q -b side HEAD~1
sed -i "s/$FIRST/$SECOND/" specs/drift.md
save stamp
git checkout -q merged
git merge -q --no-ff -m merge side
git tag merge
echo 3 > a/x.txt
save later

git bundle create -q "$target" main merged merge
