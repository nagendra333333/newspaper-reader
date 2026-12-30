#!/bin/bash
# Copies the reader into app/web, points it at the built-in fonts, and adds the phone's own layout and buttons.
set -e; cd "$(dirname "$0")"
rm -rf app; mkdir -p app/web; cp ../web/* ../windows-app/fonts/*.woff2 ../windows-app/fonts/fonts.css ../windows-app/licences/Licences.txt page/* app/web/
sed -i -e 's|<link rel="stylesheet" href="https://fonts.googleapis.com[^>]*>|<link rel="stylesheet" href="fonts.css">|' -e '/name="claude:search"/d' \
  -e 's|<meta name="viewport"[^>]*>|<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">|' \
  -e 's|<script src="pdf.min.js"></script>|<link rel="stylesheet" href="phone.css">\n<script src="phone-info.js"></script>\n<script src="bridge.js"></script>\n<script src="pdf.min.js"></script>|' \
  -e 's|<script src="panels.js"></script>|<script src="panels.js"></script>\n<script src="phone.js"></script>\n<script src="phone-update.js"></script>|' app/web/index.html
if grep -n "https\?://" app/web/index.html; then echo "index.html still loads something from the internet"; exit 1; fi
for f in phone.css phone-info.js bridge.js phone.js phone-update.js; do grep -q "\"$f\"" app/web/index.html || { echo "$f is not in the page"; exit 1; }; done
