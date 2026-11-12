"""Verify document IDs, PDF fields, bounds, and render visual review sheets."""
from pathlib import Path
import json
import re
import hashlib
import pymupdf as fitz
from PIL import Image, ImageDraw
from pypdf import PdfReader, PdfWriter
from build_review_pack import BASE, COPY, QUESTION_PAIRS

TMP=BASE.parents[3]/'tmp'/'irq-requester-review'
TMP.mkdir(parents=True,exist_ok=True)
expected={f'Q{i:02d}' for i in range(1,25)}|{'reviewer','reviewed_version','decision','approved_scope'}
result={'date':'2026-11-09','pdfs':{},'parity':{}}
for stem,pattern in [('prd-sederhana',r'\b(?:FR\d\d|AC\d\d|P0[123]|RU0[1-7])\b'),('flow-sederhana',r'\b(?:F0[1-4]|Q\d\d)\b'),('questionnaire',r'(?m)^## (Q\d\d)\.')]:
    a=(BASE/f'{stem}.id.md').read_text(encoding='utf8');b=(BASE/f'{stem}.en.md').read_text(encoding='utf8')
    assert set(re.findall(pattern,a))==set(re.findall(pattern,b)),stem+' ID parity'
    assert '\ufffd' not in a+b,'Replacement character'
    result['parity'][stem]=True
for pdf in sorted((BASE/'pdf').glob('*.pdf')):
    reader=PdfReader(str(pdf));doc=fitz.open(pdf)
    text='\n'.join(page.get_text() for page in doc)
    bounds=[]
    for n,page in enumerate(doc):
        for word in page.get_text('words'):
            if word[0]<0 or word[1]<0 or word[2]>page.rect.width+1 or word[3]>page.rect.height+1: bounds.append([n+1,word[:5]])
    assert not bounds,(pdf.name,bounds[:3])
    assert '\ufffd' not in text,pdf.name+' damaged text'
    fields=reader.get_fields() or {}
    if 'questionnaire' in pdf.name:
        assert set(fields)==expected,(pdf.name,set(fields)^expected)
        widgets=[]
        for page in reader.pages:
            for ref in page.get('/Annots',[]):
                widget=ref.get_object()
                if widget.get('/Subtype')=='/Widget':
                    assert widget.get('/AP',{}).get('/N'), 'Missing normal appearance'
                    widgets.append(widget.get('/T'))
        assert set(widgets)==expected and len(widgets)==28
        assert all(not field.get('/V') for field in fields.values()),'Deliverable must be blank'
        writer=PdfWriter();writer.clone_document_from_reader(reader)
        values={key:'TEST '+key for key in fields}
        writer.update_page_form_field_values(None,values,auto_regenerate=False)
        filled=TMP/(pdf.stem+'-filled.pdf')
        with filled.open('wb') as stream:writer.write(stream)
        check=PdfReader(str(filled));assert all(check.get_fields()[key].get('/V')==value for key,value in values.items())
        widget_values={}
        for page in check.pages:
            for ref in page.get('/Annots',[]):
                w=ref.get_object()
                if w.get('/Subtype')=='/Widget':
                    parent=w.get('/Parent');effective=parent.get_object() if parent else w
                    widget_values[effective.get('/T')]=effective.get('/V')
                    assert w.get('/AP',{}).get('/N')
        assert widget_values==values,'Widget values differ from field values'
        filled_doc=fitz.open(filled)
        for pageindex in [1,len(filled_doc)-1]:filled_doc[pageindex].get_pixmap(matrix=fitz.Matrix(1,1)).save(TMP/f'{pdf.stem}-filled-{pageindex+1}.png')
    else:
        for prefix,maximum in [('FR',14),('AC',12),('RU',7)]:
            for i in range(1,maximum+1):assert f'{prefix}{i:02d}' in text,(pdf.name,prefix,i)
    # Render every final page. Contact sheets make pagination and visual anomalies inspectable.
    thumbs=[]
    for index,page in enumerate(doc):
        pix=page.get_pixmap(matrix=fitz.Matrix(1.1,1.1),alpha=False)
        image=Image.frombytes('RGB',[pix.width,pix.height],pix.samples)
        image.save(TMP/f'{pdf.stem}-page-{index+1}.png')
        image.thumbnail((285,404))
        thumb=Image.new('RGB',(305,432),'#e5e7eb');thumb.paste(image,((305-image.width)//2,18));ImageDraw.Draw(thumb).text((12,414),f'{pdf.name} / {index+1}',fill='black');thumbs.append(thumb)
    for offset in range(0,len(thumbs),8):
        subset=thumbs[offset:offset+8];sheet=Image.new('RGB',(305*4,432*((len(subset)+3)//4)),'#d1d5db')
        for i,im in enumerate(subset):sheet.paste(im,((i%4)*305,(i//4)*432))
        sheet.save(TMP/f'{pdf.stem}-contact-{offset//8+1}.jpg')
    result['pdfs'][pdf.name]={'pages':len(doc),'fields':len(fields),'outOfPageWords':len(bounds),'allPagesRendered':True,'fillSaveReadback':bool(fields),'sha256':hashlib.sha256(pdf.read_bytes()).hexdigest()}
# Preserve a concise proof, not filled test answers or all disposable rendered images.
(BASE/'document-verification.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps(result))
