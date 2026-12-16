"""Downloads the five public-domain lithographs the page art is printed from (see README.md).

usage: python3 fetch.py SRC_DIR [NAME ...]
Checks each file's licence on Wikimedia Commons before saving a 2000 px rendering as SRC_DIR/<name>.jpg.
"""
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

UA = 'oxarium-art/1.0 (page art rebuild)'
SOURCES = {
    'dieng': 'File:Gezicht op een landschap op het Diengplateau, RP-P-2018-1020.jpg',
    'noordkust': 'File:KITLV - 50G1 - Junghuhn, Franz Wilhelm (1809-1864) - Mieling, C.W. - North Shore near Samarang - Colour lithography - 1853-1854.tif',
    'patenggang': 'File:Gezicht op de Patenggang meer, RP-P-2018-1023.jpg',
    'zuidkust': 'File:Gezicht de zuidkust van Java, RP-P-2018-1025.jpg',
    'merapi': 'File:KITLV - 50H8 - Junghuhn, Franz Wilhelm (1809-1864) - Mieling, C.W. - Mount Merapi (Gunung Merapi) - Colour lithography - 1853-1854.tif',
}


def get(url):
    for wait in (0, 8, 20, 40):
        time.sleep(wait)
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except OSError as e:  # throttled: back off and try again
            err = e
    raise err


out = sys.argv[1]
os.makedirs(out, exist_ok=True)
for name in sys.argv[2:] or SOURCES:
    title = SOURCES[name]
    q = urllib.parse.urlencode({'action': 'query', 'format': 'json', 'titles': title, 'prop': 'imageinfo',
                                'iiprop': 'url|extmetadata', 'iiurlwidth': 2000,
                                'iiextmetadatafilter': 'LicenseShortName'})
    page = next(iter(json.loads(get('https://commons.wikimedia.org/w/api.php?' + q))['query']['pages'].values()))
    info = page['imageinfo'][0]
    licence = info['extmetadata']['LicenseShortName']['value']
    if not re.search(r'(?i)public domain|cc0', licence):
        raise SystemExit(f'{name}: not public domain ({licence})')
    with open(os.path.join(out, name + '.jpg'), 'wb') as f:
        f.write(get(info['thumburl']))
    print(name, licence)
    time.sleep(3)
