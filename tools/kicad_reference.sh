#!/usr/bin/env bash
# Runs real KiCad, from its own Docker image, on KiCad's demo projects and on tests/fixtures/kicad,
# and writes what tests/test_kicad_reference.py compares the KiCad reader with:
#
#   <dir>/<project>.kicad_pcb + .d356   a board, and KiCad's IPC-D-356 list of its pads and their nets
#   <dir>/<project>.net + .xml          KiCad's netlist of the schematic, as S-expression and as XML
#   ours/<name>.upgraded.kicad_pcb      one of our test boards, saved again by KiCad 10 (pcb upgrade)
#   not-opened                          the boards KiCad could not open
#
# The demos are GPL: they are fetched here and never kept in this repository.
#
#   tools/kicad_reference.sh 10.0.9 /tmp/kicad-ref
#   KICAD_REFERENCE=/tmp/kicad-ref pytest tests/test_kicad_reference.py
set -euo pipefail

version="${1:?KiCad version, such as 10.0.9}"
out="$(mkdir -p "${2:?output folder}" && cd "$2" && pwd)"
repo="$(cd "$(dirname "$0")/.." && pwd)"
demos=(pic_programmer complex_hierarchy video kit-dev-coldfire-xilinx_5213)

src="$out/.kicad-$version"
if [ ! -d "$src/demos" ]; then
  git clone --quiet --depth 1 --branch "$version" --filter=blob:none --sparse \
    https://github.com/KiCad/kicad-source-mirror "$src"
  git -C "$src" sparse-checkout set "${demos[@]/#/demos/}"
fi
for d in "${demos[@]}"; do
  mkdir -p "$out/$d"
  cp "$src/demos/$d"/*.kicad_pcb "$src/demos/$d"/*.kicad_sch "$src/demos/$d"/*.kicad_pro "$out/$d/"
done
mkdir -p "$out/ours"
cp "$repo"/tests/fixtures/kicad/*.kicad_pcb "$out/ours/"
echo "$version" > "$out/kicad-version"
: > "$out/not-opened"

docker pull --quiet "kicad/kicad:$version"
cli() { docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$out:/w" -w /w "kicad/kicad:$version" kicad-cli "$@"; }
cli version

cd "$out"
for pcb in */*.kicad_pcb; do
  cli pcb export ipcd356 -o "${pcb%.kicad_pcb}.d356" "$pcb" || echo "$pcb" >> not-opened
done
for d in "${demos[@]}"; do
  cli sch export netlist --format kicadsexpr -o "$d/$d.net" "$d/$d.kicad_sch"
  cli sch export netlist --format kicadxml -o "$d/$d.xml" "$d/$d.kicad_sch"
done
if [ "${version%%.*}" -ge 10 ]; then
  for pcb in ours/*.kicad_pcb; do
    cp "$pcb" "${pcb%.kicad_pcb}.upgraded.kicad_pcb"
    cli pcb upgrade --force "${pcb%.kicad_pcb}.upgraded.kicad_pcb"
  done
fi
find . -path ./.kicad-"$version" -prune -o -type f -print | sort
