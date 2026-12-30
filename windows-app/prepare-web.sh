#!/bin/bash
# Copies the reader into app/web, points it at the built-in fonts instead of Google Fonts, and adds the update button.
set -e; cd "$(dirname "$0")"
rm -rf app/web; mkdir -p app/web; cp ../web/* fonts/*.woff2 fonts/fonts.css page/update.js app/web/
sed -i -e 's|<link rel="stylesheet" href="https://fonts.googleapis.com[^>]*>|<link rel="stylesheet" href="fonts.css">|' -e '/name="claude:search"/d' -e 's|<script src="app.js"></script>|<script src="app.js"></script>\n<script src="update.js"></script>|' app/web/index.html
if grep -n "https\?://" app/web/index.html; then echo "index.html still loads something from the internet"; exit 1; fi
grep -q 'src="update.js"' app/web/index.html
