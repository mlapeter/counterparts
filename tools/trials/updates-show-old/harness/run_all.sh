#!/bin/bash
# run_all.sh : every person's two sides, four lives at a time (lives.py keeps the model runs to four). No new life when
# free memory is under 20% or after $KH_STOP (HHMM), or once $KH_RUNS/HALT is there.
cd "$(dirname "$0")"
one() {
  free=$(memory_pressure | awk '/free percentage/{gsub("%","",$NF);print $NF}')
  [ -e "$KH_RUNS/HALT" ] && { echo "HALT before $1 $2"; return; }
  [ "$free" -ge 20 ] && [ "$(date +%H%M)" -lt "${KH_STOP:-1515}" ] || { echo "STOP before $1 $2: free $free%, $(date +%H:%M)"; return; }
  python3 lives.py "$1" "$2" || echo "FAILED $1 $2"
}
export -f one
for f in ../people/*.json; do p=$(basename "$f" .json); echo "$p p"; echo "$p q"; done | xargs -P 4 -L 1 bash -c 'one "$0" "$1"'
echo ALL DONE
