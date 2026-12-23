#!/usr/bin/env bash
# Keep the full track dump off disk. Both inputs are PostgreSQL COPY text.
set -euo pipefail
export LC_ALL=C
case "$1" in
    medium)
        [[ -s editions.tsv ]] || exit 0
        awk -F '\t' 'FILENAME==ARGV[1] { ids[$1]=1; next } $2 in ids' \
            editions.tsv mbdump/medium | cut -f 1,2,3,8
        ;;
    track)
        [[ -s media.tsv ]] || exit 0
        if [[ -f mbdump/track ]]; then
            cat mbdump/track
        else
            tar -I 'lbzip2 -n 4' -xOf mbdump.tar.bz2 --occurrence=1 mbdump/track
        fi | awk -F '\t' 'FILENAME==ARGV[1] { ids[$1]=1; next } $4 in ids' \
            media.tsv - | cut -f 4,5,7,9
        ;;
    *) exit 2 ;;
esac
