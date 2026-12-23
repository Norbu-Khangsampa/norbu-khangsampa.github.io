#!/bin/sh
# Checks the code against the Machine Plate rules that can be matched by text.
# Run from the repo root: sh scripts/check-design.sh
fail=0
PAGES="index.html projects/*.html"
CSS="css/style.css css/motion.css css/hero.css css/project.css"

check() {
  # $1 = description, $2 = extended regex, rest = files
  desc=$1; pattern=$2; shift 2
  if grep -nE "$pattern" "$@"; then
    echo "FAIL: $desc"
    fail=1
  fi
}

# Colour: every colour lives in css/tokens.css. The hero drawing in index.html is an
# illustration with its own material colours, so it's left out of this check.
sed '/<svg class="rig-img"/,/<\/svg>/d' index.html > .check-index.html
check "hex colour outside css/tokens.css" '#[0-9A-Fa-f]{3,8}\b' $CSS .check-index.html projects/*.html js/firmware.js js/hero.js js/mount.js js/pid-plot.js js/dither.js js/site.js js/bench.js js/sentinel-sim.js
rm -f .check-index.html
# Type: nothing under 14px
check "font-size below 14px" 'font-size:[[:space:]]*(1[0-3]|[0-9])(\.[0-9]+)?px|font:[^;]*[[:space:]](1[0-3]|[0-9])px' $CSS
# Spacing: margin, padding and gap px values are multiples of 4
# Exceptions: .sr-only's margin:-1px and the range thumb's centring margin-top:-11px
if grep -noE '(margin|padding|gap)[a-z-]*:[^;}]+' $CSS | grep -vE 'margin:-1px|margin-top:-11px' | grep -oE '[0-9.]+px' | awk '{ v = $0 + 0; if (v % 4 != 0) { print "  " $0; bad = 1 } } END { exit !bad }'; then
  echo "FAIL: margin, padding or gap off the 4-point grid"; fail=1
fi
# Radius: 0, var(--radius) or 50% (2px allowed only for the switch thumb inside a 4px track)
check "border-radius other than 0, var(--radius) or 50%" 'border-radius:[[:space:]]*([1-9][0-9]*px|[0-9]+(em|rem)|[1-46-9][0-9]?%)' $CSS
check "Inter or Instrument Serif, italics, glass or keyframes" "font-family:[^;]*(Inter|Instrument)|font-style:[[:space:]]*italic|backdrop-filter|@keyframes" $CSS
# Visible text: no arrows, middle dots, banned words
for f in $PAGES; do
  txt=$(sed -e 's/<script[^>]*>.*<\/script>//g' -e 's/<!--.*-->//g' -e 's/<[^>]*>/ /g' "$f")
  if printf '%s' "$txt" | grep -nE '→|↗|↑|·|[Qq]uiet|\b[Rr]eal\b'; then
    echo "FAIL: arrow, middle dot, 'quiet' or 'real' in visible text of $f"; fail=1
  fi
done
# Emoji
if grep -nP '[\x{1F300}-\x{1FAFF}\x{2600}-\x{27BF}]' $PAGES js/*.js 2>/dev/null; then
  echo "FAIL: emoji"; fail=1
fi

if [ $fail -eq 0 ]; then echo "check-design: all rules pass"; fi
exit $fail
