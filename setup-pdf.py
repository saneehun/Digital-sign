from pathlib import Path
from urllib.request import urlretrieve
p=Path(__file__).resolve().parent/'vendor'
p.mkdir(exist_ok=True)
for name,url in {'pdf-lib.min.js':'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js','pdf.mjs':'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/pdf.mjs','pdf.worker.mjs':'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/pdf.worker.mjs'}.items():
    urlretrieve(url,p/name)
print('PDF modulok letöltve.')
