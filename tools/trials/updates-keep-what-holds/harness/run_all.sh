#!/bin/bash
# run_all.sh person... : each person's two builds side by side (never more than two model runs), person by person.
# Stops before a person when free memory is under 25% or either life of the last person failed.
cd "$(dirname "$0")"
for p in "$@"; do
  free=$(memory_pressure | awk '/free percentage/{gsub("%","",$NF);print $NF}')
  [ "$free" -ge 25 ] || { echo "STOP before $p: free memory $free%"; exit 3; }
  python3 lives.py one "$p" & a=$!
  python3 lives.py two "$p" & b=$!
  wait $a; ra=$?; wait $b; rb=$?
  [ $ra = 0 ] && [ $rb = 0 ] || { echo "STOP at $p: exits $ra $rb"; exit 4; }
done
echo ALL DONE
