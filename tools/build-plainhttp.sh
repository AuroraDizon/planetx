#!/bin/sh
# Bundles web-src/plainhttp.js with @noble/hashes and @noble/ciphers into web/vendor/plainhttp.js.
#   npm install @noble/hashes @noble/ciphers esbuild   (anywhere), then:
#   NODE_PATH=<that>/node_modules sh tools/build-plainhttp.sh
cd "$(dirname "$0")/.." || exit 1
"${NODE_PATH:?set NODE_PATH to the node_modules folder}/.bin/esbuild" web-src/plainhttp.js --bundle --minify --format=iife --target=es2020 --legal-comments=none \
  --banner:js="/* Planet X on plain http, with @noble/hashes and @noble/ciphers (MIT, Paul Miller). Source: web-src/plainhttp.js */" --outfile=web/vendor/plainhttp.js
