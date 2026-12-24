#!/bin/sh
# Bundles web-src/dice3d.js with three.js and cannon-es into web/vendor/dice3d.js.
#   npm install three cannon-es esbuild   (anywhere), then:  NODE_PATH=<that>/node_modules sh tools/build-dice.sh
cd "$(dirname "$0")/.." || exit 1
"${NODE_PATH:?set NODE_PATH to the node_modules folder}/.bin/esbuild" web-src/dice3d.js --bundle --minify --format=iife --global-name=Dice3D --target=es2020 --legal-comments=none \
  --banner:js="/* Planet X dice, with three.js (MIT, threejs.org) and cannon-es (MIT). Source: web-src/dice3d.js */" --outfile=web/vendor/dice3d.js
