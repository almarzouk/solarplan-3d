"""Print the paragraphs of the adopted EEG 2027 that set the feed-in payment for roofs (official printed paper)."""

import io
import re

import httpx
from pypdf import PdfReader

r = httpx.get("https://dserver.bundestag.de/brd/2026/0735-26.pdf", timeout=60, follow_redirects=True)
print("LAW", r.status_code, r.headers.get("content-type"), len(r.content))
pages = [p.extract_text() for p in PdfReader(io.BytesIO(r.content)).pages]
print("LAW pages", len(pages))
hits = [i for i, t in enumerate(pages) if re.search(r"§\s*4[89]\b|§\s*49a|§\s*53\b|§\s*100\b|§\s*104\b|§\s*51a?\b|§\s*25\b", t)]
print("LAW hits", [i + 1 for i in hits])
for i in hits:
    print(f"LAWPAGE {i + 1}\n{pages[i]}\nLAWEND")
