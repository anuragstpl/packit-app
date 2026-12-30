#!/usr/bin/env bash
# Smoke test on an emulator: the title (a box packing itself), level 1 packed, level 2 half
# packed with a hint, back to the title.
PKG=com.anuragstpl.packit
source "$(dirname "$0")/${SMOKE_HEAD:-head.sh}"
shot 01-title
connect
js "JSON.stringify({banner: getComputedStyle(document.documentElement).getPropertyValue('--banner'), top: getComputedStyle(document.documentElement).getPropertyValue('--top'), text: __g.text().slice(0,60), gl: !!document.createElement('canvas').getContext('webgl2')})"
js "__g.pack(1, 0, 400)"
shot 02-level1-packed
js "__g.pack(2, 2, 400)"
shot 03-level2-half
js "(async()=>{document.querySelector('#btn-hint').click(); await new Promise(r=>setTimeout(r,1500)); return __g.text().slice(0,160)})()"
shot 04-hint
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,3000)); return __g.core('state',{})})()"
shot 05-title
finish
