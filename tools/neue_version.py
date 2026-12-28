"""Raise the app version by one before publishing a change.

    python3 tools/neue_version.py

Updates app/js/version.js (shown on the settings page), app/version.json
(what the app compares with online) and the cache name in app/sw.js
(so iPads load the new files).
"""
import json
import os
import re
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, 'app')


def main():
    path = os.path.join(APP, 'js', 'version.js')
    text = open(path, encoding='utf-8').read()
    version = int(re.search(r'VERSION = (\d+);', text).group(1)) + 1
    date = time.strftime('%d.%m.%Y')
    text = re.sub(r'VERSION = \d+;', f'VERSION = {version};', text)
    text = re.sub(r"VERSION_DATE = '[^']*';", f"VERSION_DATE = '{date}';", text)
    open(path, 'w', encoding='utf-8').write(text)

    json.dump({'version': version, 'date': date}, open(os.path.join(APP, 'version.json'), 'w'), ensure_ascii=False)

    sw = os.path.join(APP, 'sw.js')
    text = open(sw, encoding='utf-8').read()
    text = re.sub(r"const CACHE = 'qna-app-v\d+';", f"const CACHE = 'qna-app-v{version}';", text)
    open(sw, 'w', encoding='utf-8').write(text)
    print(f'Version {version} ({date})')


if __name__ == '__main__':
    main()
