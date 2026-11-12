"""Render the bilingual requester pack and fillable questionnaires with ReportLab."""
from pathlib import Path
import html
import json
import re
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_LEFT
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, Image, KeepTogether
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from pypdf import PdfReader
from build_review_pack import COPY, QUESTION_PAIRS, BASE, VERSION, DATE

OUT=BASE/'pdf'
OUT.mkdir(exist_ok=True)
FONT=Path('C:/Windows/Fonts')
pdfmetrics.registerFont(TTFont('Review',str(FONT/'segoeui.ttf')))
pdfmetrics.registerFont(TTFont('ReviewBold',str(FONT/'segoeuib.ttf')))
pdfmetrics.registerFontFamily('Review',normal='Review',bold='ReviewBold',italic='Review',boldItalic='ReviewBold')
W,H=A4
TEAL=colors.HexColor('#0f766e')
NAVY=colors.HexColor('#132b42')
MUTED=colors.HexColor('#475569')
styles=getSampleStyleSheet()
styles.add(ParagraphStyle(name='ReviewBody',fontName='Review',fontSize=10,leading=15,textColor=NAVY,spaceAfter=9))
styles.add(ParagraphStyle(name='ReviewSmall',parent=styles['ReviewBody'],fontSize=8.5,leading=12,spaceAfter=6))
styles.add(ParagraphStyle(name='ReviewH1',fontName='ReviewBold',fontSize=23,leading=29,textColor=NAVY,spaceAfter=16))
styles.add(ParagraphStyle(name='ReviewH2',fontName='ReviewBold',fontSize=14,leading=19,textColor=TEAL,spaceAfter=12,spaceBefore=8))
styles.add(ParagraphStyle(name='ReviewH3',fontName='ReviewBold',fontSize=11,leading=15,textColor=NAVY,spaceAfter=7,spaceBefore=7))

def p(text,style='ReviewBody'):
    return Paragraph(html.escape(text).replace('\n','<br/>'),styles[style])
def h(text): return p(text,'ReviewH2')
def rows(items,width=483):
    table=Table([[p(a,'ReviewSmall'),p(b)] for a,b in items],colWidths=[112,width-112],hAlign='LEFT')
    table.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),9),('RIGHTPADDING',(0,0),(-1,-1),9),('TOPPADDING',(0,0),(-1,-1),7),('BOTTOMPADDING',(0,0),(-1,-1),7),('ROWBACKGROUNDS',(0,0),(-1,-1),[colors.HexColor('#f0f7f6'),colors.white]),('LINEBELOW',(0,0),(-1,-1),.4,colors.HexColor('#d8e6e5'))]))
    return table
def footer(c,doc):
    c.saveState(); c.setStrokeColor(TEAL);c.setLineWidth(.6);c.line(48,42,W-48,42)
    c.setFont('Review',8);c.setFillColor(MUTED)
    c.drawString(48,29,f'System-QGate · IRQ | {VERSION} | {DATE} | {doc.lang.upper()} | DRAFT')
    c.drawRightString(W-48,29,str(doc.page));c.restoreState()
def section_flow(title,steps):
    return [h(title),rows([(n+' · '+name,desc) for n,name,desc in steps])]

def pack(lang):
    c=COPY[lang]; story=[]
    story += [p('SYSTEM-QGATE / '+('REVIEW REQUESTER' if lang=='id' else 'REQUESTER REVIEW'),'ReviewSmall'),p(c['title'],'ReviewH1'),p(c['subtitle']),p(c['status'],'ReviewH3'),p(f'{"Versi" if lang=="id" else "Version"} {VERSION} · {DATE} · {lang.upper()}','ReviewSmall'),p(c['intro']),h(c['glossary_title']),rows(c['glossary']),Spacer(1,18),p(c['source'],'ReviewSmall'),PageBreak()]
    story += [h(c['problem_title']),p(c['problem'])]+[p('• '+x) for x in c['goals']]+[h(c['scope_title']),rows(c['scope']),PageBreak()]
    story += [h(c['roles_title']),p(c['roles_note']),rows(c['roles']),h(c['extra_title']),rows(c['extra']),PageBreak()]
    story += [h(c['requirements_title']),rows(c['requirements'][:7]),PageBreak(),h(c['requirements_title']+' · 2/2'),rows(c['requirements'][7:]),PageBreak()]
    story += [h(c['metrics_title']),p(c['metrics_intro'])]
    metric=Table([[p(x,'ReviewSmall') for x in row] for row in [('Part','OK','NG','Repair')]+c['metrics_rows']],colWidths=[210,91,91,91]);metric.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#d6eee9')),('GRID',(0,0),(-1,-1),.4,colors.HexColor('#cbd5e1')),('TOPPADDING',(0,0),(-1,-1),10),('VALIGN',(0,0),(-1,-1),'TOP')]))
    story += [metric,Spacer(1,16),p(c['metrics_note']),h(c['performance_title']),p(c['performance']),PageBreak()]
    story += [h(c['flow_title'])]+section_flow(*c['flows'][0])+section_flow(*c['flows'][1])+[PageBreak()]
    story += [h(c['flow_title'])]+section_flow(*c['flows'][2])+section_flow(*c['flows'][3])+[PageBreak()]
    story += [h(c['states_title']),rows(c['states']),h(c['ui_title']),p(c['ui'])]+[p(str(i)+'. '+x,'ReviewSmall') for i,x in enumerate(c['ui_steps'],1)]+[PageBreak()]
    story += [h(c['accept_title']),rows(c['accept']),PageBreak()]
    story += [h(c['uat_title']),rows([(i+' · '+actor,desc) for i,actor,desc in c['uat']]),h(c['decision_title']),p(c['decision']),p(c['approval']),PageBreak()]
    files=['dashboard','form','riwayat','role','accounts']
    descriptions=[c['flows'][1][0],c['flows'][0][0],'FR09 / Q15','P01 / Q08 / Q22','P02 / Q22']
    for idx,(name,desc) in enumerate(zip(files,descriptions)):
        story += [h(f'{idx+1:02d} / '+c['screen_names'][idx]),p(desc,'ReviewSmall')]
        screenshot=OUT/'assets'/f'mockup-{name}{".en" if lang=="en" else ""}.png'
        im=Image(str(screenshot));ratio=min(483/im.imageWidth,570/im.imageHeight)
        im.drawWidth=im.imageWidth*ratio;im.drawHeight=im.imageHeight*ratio
        story += [im,Spacer(1,14),p('Contoh data dan desain; buka HTML untuk membaca dan mencoba kedua bahasa. Tombol bisnis dinonaktifkan. Tampilan bukan bukti fitur aplikasi sudah tersedia.' if lang=='id' else 'Illustrative data and design; open the HTML to read and explore both languages. Business controls are disabled. This screen does not demonstrate an implemented application feature.','ReviewSmall')]
        if idx<len(files)-1: story.append(PageBreak())
    target=OUT/('paket-penjelasan-irq.id.pdf' if lang=='id' else 'irq-explanation-pack.en.pdf')
    doc=SimpleDocTemplate(str(target),pagesize=A4,rightMargin=56,leftMargin=56,topMargin=44,bottomMargin=58,title=c['title'],author='System-QGate',pageCompression=1)
    doc.lang=lang
    doc.build(story,onFirstPage=footer,onLaterPages=footer)
    # Editable print source stays aligned with the PDF, replacing the outdated explanation HTML.
    sections=[]
    for stem in ['prd-sederhana','flow-sederhana']:
        markdown=(BASE/f'{stem}.{lang}.md').read_text(encoding='utf8')
        sections.append('<pre>'+html.escape(markdown)+'</pre>')
    editable=target.with_suffix('.html')
    editable.write_text(f'<!doctype html><html lang="{lang}"><meta charset="utf-8"><title>{html.escape(c["title"])}</title><style>body{{font:16px/1.6 "Segoe UI",sans-serif;max-width:900px;margin:40px auto;padding:20px;color:#132b42}}pre{{white-space:pre-wrap;font:inherit}}@page{{size:A4;margin:18mm}}</style>'+''.join(sections)+'</html>',encoding='utf8')
    return target

def questionnaire(lang):
    target=OUT/f'questionnaire.{lang}.pdf';c=canvas.Canvas(str(target),pagesize=A4)
    c.setTitle('IRQ · '+('Kuesioner requester' if lang=='id' else 'Requester questionnaire'))
    fieldnames=[]
    def drawpara(text,x,y,width,fontSize=9):
        para=p(text,'ReviewSmall');_,height=para.wrap(width,999);para.drawOn(c,x,y-height);return height
    def page_header(number):
        c.setFillColor(TEAL);c.rect(0,H-8,W,8,fill=1,stroke=0)
        drawpara('SYSTEM-QGATE / IRQ · '+('KUESIONER' if lang=='id' else 'QUESTIONNAIRE'),48,H-35,W-96)
        drawpara(f'{VERSION} | {DATE} | {lang.upper()} | '+('Klarifikasi, bukan izin implementasi' if lang=='id' else 'Clarification, not implementation approval'),48,H-55,W-96)
        c.setFont('Review',8);c.setFillColor(MUTED);c.drawString(48,30,'Q01–Q24 · '+('Simpan PDF setelah diisi; jawaban panjang boleh dilampirkan dengan ID.' if lang=='id' else 'Save after filling; attach longer answers using question IDs.'));c.drawRightString(W-48,30,str(number))
    def textfield(name,x,y,width,height,tip):
        c.acroForm.textfield(name=name,tooltip=tip,x=x,y=y,width=width,height=height,borderWidth=.7,borderColor=colors.HexColor('#7c9ca7'),fillColor=colors.HexColor('#f4faf9'),textColor=NAVY,fontName='Helvetica',fontSize=10,fieldFlags='multiline',forceBorder=True,maxlen=10000)
        fieldnames.append(name)
    page_header(1)
    y=H-100
    y-=drawpara('Cara mengisi: jawab sesuai ID pertanyaan, tulis pilihan/aturan yang disetujui dan siapa penanggung jawabnya. Jika belum tahu, tulis “belum diputuskan”. Jawaban panjang atau gambar boleh dilampirkan dengan ID yang sama. Simpan PDF, lalu kembalikan salah satu bahasa.' if lang=='id' else 'How to answer: use the question IDs, state the agreed choice/rule and its owner. If unknown, write “undecided”. Attach longer answers or images using the same ID. Save the PDF and return either language.',48,y,W-96)+15
    y-=drawpara('Penghambat inti sebelum implementasi: arti repair/inspeksi ulang Q05–Q06; izin dan identitas Q08–Q09; perilaku kirim Q13. Lingkup/perangkat/form Q01–Q04/Q07/Q10–Q12 dan persetujuan Q23–Q24 juga harus diputuskan sesuai rilis. Q14–Q22 menghambat fitur terkait jika dimasukkan ke lingkup: draft, koreksi, detail NG, impor, dashboard, ekspor, performa, metadata, dan akun/role.' if lang=='id' else 'Core blockers before implementation: repair/recheck meaning Q05–Q06; authorization/identity Q08–Q09; submission policy Q13. Scope/devices/form Q01–Q04/Q07/Q10–Q12 and approval Q23–Q24 also require release-appropriate decisions. Q14–Q22 block their related features if included: drafts, corrections, defects, import, dashboard, export, performance, metadata, and accounts/roles.',48,y,W-96)+15
    metadata=json.loads((BASE.parent/f'questionnaire.{lang}.json').read_text(encoding='utf8'))['questions']
    drawpara('Acuan kebutuhan terdampak / gunakan bersama PRD' if lang=='id' else 'Affected requirements / read with the PRD',48,y,W-96);y-=25
    for item in metadata:
        req=item['requirements']
        if item['id']=='Q22': req+='; P01–P02'
        c.setFont('Review',8);c.setFillColor(NAVY);c.drawString(48,y,item['id']);c.drawString(90,y,req);y-=16
    c.showPage()
    # Three questions per page allow readable context and sufficient writing space.
    for start in range(0,24,3):
        page_header(start//3+2)
        for slot,index in enumerate(range(start,min(start+3,24))):
            q=QUESTION_PAIRS[index];topic,question=(q[0],q[2]) if lang=='id' else (q[1],q[3])
            y=H-94-slot*230
            c.setFillColor(TEAL);c.setFont('ReviewBold',11);c.drawString(48,y,f'Q{index+1:02d} · {topic}')
            drawpara(question,48,y-12,W-96)
            drawpara(('Jawaban / pilihan / penanggung jawab:' if lang=='id' else 'Answer / choice / owner:'),48,y-87,W-96)
            textfield(f'Q{index+1:02d}',48,y-204,W-96,101,topic)
        c.showPage()
    page_header(10)
    drawpara(COPY[lang]['approval'],48,H-100,W-96)
    y=H-220
    sign=[('reviewer','Nama, jabatan, dan kewenangan','Name, position, and authority',50),('reviewed_version','Versi dan dokumen yang direview','Version and documents reviewed',45),('decision','Keputusan: klarifikasi saja / revisi / persetujuan eksplisit dengan lingkup','Decision: clarification only / revise / explicit approval with scope',60),('approved_scope','Lingkup, pengecualian, syarat, keputusan terbuka, dan kata persetujuan sebenarnya (jika ada)','Scope, exclusions, conditions, open decisions, and actual approval wording (if any)',120)]
    for name,id,en,height in sign:
        drawpara(id if lang=='id' else en,48,y,W-96)
        textfield(name,48,y-22-height,W-96,height,id if lang=='id' else en)
        y-=height+52
    c.showPage();c.save()
    reader=PdfReader(str(target));assert set(reader.get_fields())==set(fieldnames)
    return target

if __name__=='__main__':
    results={}
    for lang in ['id','en']:
        for path in [pack(lang),questionnaire(lang)]:
            reader=PdfReader(str(path));results[path.name]={'pages':len(reader.pages),'fields':len(reader.get_fields() or {})}
    (BASE/'pdf-verification.json').write_text(json.dumps(results,indent=2)+'\n',encoding='utf8')
    print(json.dumps(results))
