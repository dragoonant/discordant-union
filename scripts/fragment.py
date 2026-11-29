"""Turns dist/index.html into a body-only fragment for hosts that supply their own page skeleton."""
import re, sys
src = open('dist/index.html', encoding='utf-8').read()
title = re.search(r'<title>.*?</title>', src, re.S).group(0)
styles = ''.join(re.findall(r'<style.*?</style>', src, re.S))
scripts = ''.join(re.findall(r'<script.*?</script>', src, re.S))
body = re.search(r'<body>(.*)</body>', src, re.S).group(1)
body = re.sub(r'<script.*?</script>', '', body, flags=re.S)
open(sys.argv[1], 'w', encoding='utf-8').write(f'{title}\n{styles}\n{body}\n{scripts}\n')
