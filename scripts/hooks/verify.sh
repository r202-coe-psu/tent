#!/bin/sh
# Unit tests before a push, kept out of the push itself: git opens the SSH connection first and
# GitHub drops it while a slow hook runs.
#
#   pnpm verify        Run the unit tests this branch can affect. On success, record the tested tree.
#   verify.sh --check  The pre-push hook. Runs no test: refuses code that has no such record.
#
# Files come from own-push-files.sh (this branch's own commits since its last push, without
# origin/develop), minus what an earlier `pnpm verify` covered. The record is local to this clone
# and keyed by tree, so rewording a commit keeps it and any change of content loses it.
set -eu
# Git exports GIT_DIR to hooks. In a linked worktree that breaks repo discovery.
unset GIT_DIR GIT_WORK_TREE
cd "$(git rev-parse --show-toplevel)"
record=$(git rev-parse --path-format=absolute --git-common-dir)/verified-trees

tree_of() { git rev-parse "$1^{tree}"; }
is_verified() { [ -f "$record" ] && grep -qxF "$1" "$record"; }

# Newest verified commit in the history of $1, or nothing.
last_verified() {
	[ -s "$record" ] || return 0
	git log --max-count=1000 --format='%T %H' "$1" |
		awk 'NR == FNR { seen[$1] = 1; next } ($1 in seen) && !found { print $2; found = 1 }' "$record" -
}

# Suites that the unverified commits of $1 need, one per line.
suites_for() {
	VERIFY_HEAD=$1
	VERIFY_DONE=$(last_verified "$1")
	export VERIFY_HEAD VERIFY_DONE
	files=$(sh scripts/hooks/own-push-files.sh) || return 1
	has() { printf '%s\n' "$files" | grep -qE "$1"; }
	if has '^worker/.*\.(py|toml|lock)$'; then echo worker; fi
	if has '^backend/.*\.(py|toml|lock)$'; then echo backend; fi
	if has '^frontend/.*\.(ts|js|svelte|json|css|yaml)$'; then echo frontend; fi
}

check_commit() {
	if is_verified "$(tree_of "$1")"; then return 0; fi
	# `|| return 1`: callers use `||`, which turns off `set -e`, and an error must not mean "pass".
	suites=$(suites_for "$1") || return 1
	if [ -z "$suites" ]; then return 0; fi
	echo "push refused: $(git log -1 --format='%h %s' "$1")"
	echo "  not tested yet: $(echo $suites)"
	echo "  run: pnpm verify   (repo root, with that commit checked out), then push again"
	return 1
}

if [ "${1:-}" = "--check" ]; then
	# Git sends one line per pushed ref: <local ref> <local sha> <remote ref> <remote sha>.
	refs=0 refused=0
	while read -r _ local_sha _ remote_sha; do
		refs=1
		case $local_sha in *[!0]*) ;; *) continue ;; esac # all zeros: a branch is being deleted
		commit=$(git rev-parse --verify -q "$local_sha^{commit}") || continue
		unset TEST_CHANGED_BASE
		case $remote_sha in
		*[!0]*) if git cat-file -e "$remote_sha^{commit}" 2>/dev/null; then export TEST_CHANGED_BASE="$remote_sha"; fi ;;
		esac
		check_commit "$commit" || refused=1
	done
	# No list (hook run by hand): check what is checked out, so a lost stdin never means "pass".
	if [ "$refs" = 0 ]; then check_commit HEAD || refused=1; fi
	exit "$refused"
fi

if ! git diff --quiet HEAD --; then
	echo 'verify: commit or stash your changes first; the result is recorded for a commit'
	exit 1
fi
# The tests see these files, the push does not carry them.
untracked=$(git ls-files --others --exclude-standard --directory --no-empty-directory)
if [ -n "$untracked" ]; then
	echo 'verify: WARNING, not in any commit (git add them if the code needs them):'
	printf '%s\n' "$untracked" | sed 's/^/  /'
fi
tree=$(tree_of HEAD)
if is_verified "$tree"; then
	echo 'verify: this code already passed, ready to push'
	exit 0
fi

suites=$(suites_for HEAD)
VERIFY_HEAD=$(git rev-parse HEAD)
VERIFY_DONE=$(last_verified HEAD)
export VERIFY_HEAD VERIFY_DONE
echo "verify: $(git log -1 --format='%h %s')"
echo "verify: suites to run: $(echo ${suites:-none})"

# One after another: vitest and pytest together starve RAM and take longer.
failed=
for suite in $suites; do
	case $suite in
	frontend) (cd frontend && pnpm test:changed) || failed="$failed $suite" ;;
	*) (cd "$suite" && uv run pytest tests) || failed="$failed $suite" ;;
	esac
done

if [ -n "$failed" ]; then
	echo "verify: FAILED:$failed"
	exit 1
fi
if [ "$(tree_of HEAD)" != "$tree" ] || ! git diff --quiet HEAD --; then
	echo 'verify: files changed while the tests ran, nothing recorded; run it again'
	exit 1
fi
echo "$tree" >>"$record"
echo 'verify: passed, ready to push'
