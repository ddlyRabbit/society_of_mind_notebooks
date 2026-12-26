#!/usr/bin/env python3
"""Select only stable Android tags; reject downgrade across semantic versions."""
import re,sys
pattern=re.compile(r'notebooks-android-((?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*))')
version=lambda s:tuple(map(int,s.split('.')))
current=version(sys.argv[1])
tags=[]
for line in sys.stdin:
    tag=line.strip()
    if tag.startswith('notebooks-android-'):
        match=pattern.fullmatch(tag)
        if not match: raise ValueError('Malformed stable Android release tag')
        tags.append((version(match[1]),tag))
if tags:
    newest,tag=max(tags)
    if newest>=current: raise ValueError('Android release version must increase')
    print(tag)
