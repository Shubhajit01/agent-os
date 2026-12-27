#!/bin/sh
# Which commit the checks ran on. The merge command merges only a commit that is recorded here.
#   checked-commit.sh read             prints HEAD if the checkout is clean
#   checked-commit.sh record <commit>  records it if HEAD is still that commit and the checkout is clean
clean_head() {
  [ -z "$(git status --porcelain)" ] && git rev-parse HEAD
}

case $1 in
  read) clean_head || true ;;
  record)
    if [ -n "$2" ] && [ "$(clean_head)" = "$2" ]; then
      echo "$2" >>"$(git rev-parse --git-common-dir)/agent-os-checked-commits"
    else
      echo "Not recorded as checked: the checkout had uncommitted files or changed during the checks."
    fi
    ;;
esac
