"""Build static, bilingual design examples; no application integration."""
from pathlib import Path
import html
import json

ROOT = Path(__file__).resolve().parent.parent / 'mockups'
TEXT = {}
def t(key, en, id):
    TEXT[key]={'en':en,'id':id}
    return f'<span data-i18n="{key}">{html.escape(en)}</span>'
def label(key,en,id): return t(key,en,id)
def card(title,body,extra=''): return f'<section class="card {extra}"><h2>{title}</h2>{body}</section>'
def note(key,en,id): return f'<div class="notice">{t(key,en,id)}</div>'
def field(key,en,id,control): return f'<label class="field">{t(key,en,id)}{control}</label>'
def inp(value,kind='text',extra=''): return f'<input type="{kind}" value="{html.escape(str(value))}" {extra}>'
def select(options): return '<select>'+''.join(f'<option value="{v}">{v}</option>' for v in options)+'</select>'
def action(key,en,id): return f'<button type="button" class="button" disabled>{t(key,en,id)}</button>'

def build():
    ROOT.mkdir(exist_ok=True)
    (ROOT/'js').mkdir(exist_ok=True)
    (ROOT/'locales').mkdir(exist_ok=True)
    (ROOT/'css').mkdir(exist_ok=True)
    pages={}
    summary=[('22',t('ok','Initial OK','OK awal'),'teal'),('5',t('ng','Initial NG','NG awal'),'rose'),('3',t('repair','Instant repair','Perbaikan langsung'),'blue'),('2',t('rows','Part entries','Baris part'),'')]
    kpis='<div class="kpis">'+''.join(f'<section class="kpi {color}"><div>{title}</div><strong>{v}</strong><small>{t("sample","Illustrative data","Data contoh")}</small></section>' for v,title,color in summary)+'</div>'
    pages['dashboard-irq.html']=(t('dashboard','IRQ Dashboard','Dashboard IRQ'), t('dashSub','See the result. Trace the source.','Lihat hasilnya. Telusuri sumbernya.'),
        note('demoFigures','Example dataset: two part entries, not live production data. Filters and business actions are display examples.','Dataset contoh: dua baris part, bukan data produksi langsung. Filter dan tombol bisnis hanya contoh tampilan.')+
        card(t('filters','Report filters','Filter laporan'),'<div class="form-grid">'+field('workingDate','Working date','Tanggal kerja',inp('2026-11-09','date'))+field('shift','Shift','Shift',select(['Day Shift','Night Shift']))+field('area','Working area','Area kerja',select(['KIIC Assembly 1st Floor']))+field('partFilter','Part','Part',select(['Part A + Part B']))+'</div>')+kpis+
        '<div class="two-col">'+card(t('rawChart','Initial quantities by part','Jumlah awal per part'),'<div class="legend"><span class="dot ok"></span>OK <span class="dot ng"></span>NG</div><div class="chart"><div class="chart-item"><div class="bar-wrap"><div class="bar" style="--h:144px">12</div><div class="bar ng-bar" style="--h:24px">2</div></div><b>Part A</b></div><div class="chart-item"><div class="bar-wrap"><div class="bar" style="--h:120px">10</div><div class="bar ng-bar" style="--h:36px">3</div></div><b>Part B</b></div></div>')+
        card(t('pendingMetrics','Final-result metrics','Angka hasil akhir'),'<div class="pending">'+t('notAgreed','Awaiting agreement','Menunggu kesepakatan')+'</div><p>'+t('repairRule','Inspected total, NG rate, and final NG depend on the meaning of repair. See Q05/Q06 before applying formulas.','Total diperiksa, rasio NG, dan NG akhir bergantung pada arti repair. Bahas Q05/Q06 sebelum memakai rumus.')+'</p><a class="text-link" href="../requester-review/prd-sederhana.id.md">'+t('formulaGuide','Open the explanation','Buka penjelasan')+' →</a>')+'</div>'+
        card(t('sourceEntries','Source entries','Baris sumber'),'<div class="table-scroll"><table><thead><tr><th>Part</th><th>OK</th><th>NG</th><th>Repair</th><th>'+t('receipt','Receipt','Bukti kirim')+'</th></tr></thead><tbody><tr><td>Part A · AS1-KIIC</td><td>12</td><td>2</td><td>1</td><td>IRQ-DEMO-001</td></tr><tr><td>Part B · AS1-KIIC</td><td>10</td><td>3</td><td>2</td><td>IRQ-DEMO-001</td></tr></tbody></table></div><div class="actions">'+action('refreshDemo','Refresh · example','Refresh · contoh')+action('exportDemo','Export Excel · example','Ekspor Excel · contoh')+'</div>'))
    form=note('formDemo','Design example: fields can be edited; nothing is submitted or saved. Example inputs reset on navigation/reload.','Contoh desain: kolom dapat diubah; tidak ada pengiriman atau penyimpanan. Isian contoh kembali awal saat navigasi/reload.')
    form+=card(t('step1','01 / Shared inspection information','01 / Informasi umum inspeksi'),'<p>'+t('sharedHelp','Enter this once for all parts in this report.','Diisi sekali untuk semua part dalam laporan ini.')+'</p><div class="form-grid">'+field('workingDate','Working date','Tanggal kerja',inp('2026-11-09','date'))+field('shift','Shift','Shift',select(['Day Shift','Night Shift']))+field('inspector','Inspector · example identity','Inspector · identitas contoh',inp('Sample Operator','text','readonly'))+field('inspectionType','Inspection type','Jenis inspeksi',select(['Initial Check at Internal KIIC']))+field('area','Working area','Area kerja',select(['KIIC Assembly 1st Floor']))+'</div>')
    partcards=''
    for idx,(ok,ng,rp) in enumerate([(12,2,1),(10,3,2)],1):
        partcards+=f'<section class="part-card"><div class="section-row"><h3>Part {idx}</h3><span class="pill">AS1-KIIC</span></div><div class="form-grid">'+field('method','Checking method','Metode pemeriksaan',select(['100% Check','Sampling Check','SME Check']))+field('partChoice','Part · sample selection','Part · pilihan contoh',select([f'Part {"A" if idx==1 else "B"} (AS1-KIIC)']))+'</div><div class="part-meta">'+t('autoMeta','Part information comes from the approved catalog. Real search/barcode lookup is not implemented in this mockup.','Info part berasal dari katalog yang disetujui. Pencarian/scan barcode nyata belum tersedia pada mockup.')+'</div><div class="quantity-grid">'+field('ok','Initial OK','OK awal',inp(ok,'number','min="0" step="1"'))+field('ng','Initial NG','NG awal',inp(ng,'number','min="0" step="1"'))+field('repair','Instant repair','Perbaikan langsung',inp(rp,'number','min="0" step="1"'))+'</div>'+field('remarks','Remarks','Catatan','<textarea rows="2"></textarea>')+'</section>'
    form+=card(t('step2','02 / Part results','02 / Hasil per part'),partcards+'<div class="actions">'+action('addPart','Add part · example','Tambah part · contoh')+'</div>')
    form+=card(t('step3','03 / Review before sending','03 / Periksa sebelum mengirim'),'<p>'+t('reviewHelp','Check working date, selected parts, and quantities. The final product will show a review and receipt after successful storage.','Periksa tanggal kerja, pilihan part, dan jumlah. Produk final akan menampilkan review serta bukti setelah berhasil disimpan.')+'</p>'+note('defectPending','Q16 decision: should operators enter structured defect types and quantities? Q14 decision: should drafts survive page closure? Neither is confirmed.','Keputusan Q16: apakah operator wajib mengisi jenis/jumlah cacat? Keputusan Q14: apakah draft pulih setelah halaman ditutup? Keduanya belum final.')+'<div class="actions">'+action('draftDemo','Save draft · proposed','Simpan draft · usulan')+action('sendDemo','Review & send · example','Review & kirim · contoh')+'</div>')
    pages['form-inspeksi.html']=(t('form','Inspection Input','Input Inspeksi'),t('formSub','One report. Several parts. Clear proof.','Satu laporan. Beberapa part. Bukti yang jelas.'),form)
    history=note('historyDemo','Example of a successful receipt. Correction permissions, timing, and review are still awaiting Q15.','Contoh bukti pengiriman berhasil. Izin, batas waktu, dan review koreksi masih menunggu Q15.')
    history+=kpis+card(t('history','Submission History','Riwayat Pengiriman'),'<div class="table-scroll"><table><thead><tr><th>'+t('receipt','Receipt','Bukti kirim')+'</th><th>'+t('workingDate','Working date','Tanggal kerja')+'</th><th>'+t('inspector','Inspector · example identity','Inspector · identitas contoh')+'</th><th>OK / NG / Repair</th><th>'+t('status','Status','Status')+'</th></tr></thead><tbody><tr><td><a href="#receipt">IRQ-DEMO-001</a></td><td>2026-11-09</td><td>Sample Operator</td><td>22 / 5 / 3</td><td><span class="pill">'+t('savedExample','Saved · example','Tersimpan · contoh')+'</span></td></tr></tbody></table></div><div class="section-row pagination"><span>'+t('pageInfo','Example page 1 · up to 20 rows per page','Contoh halaman 1 · maksimal 20 baris per halaman')+'</span>'+action('previous','Previous','Sebelumnya')+action('next','Next','Berikutnya')+'</div>')
    history+= '<div id="receipt">'+card(t('receiptDetail','Receipt detail · IRQ-DEMO-001','Rincian bukti · IRQ-DEMO-001'),'<div class="receipt"><span class="receipt-mark">✓</span><div><h3>'+t('confirmed','Storage confirmed · illustration','Penyimpanan terkonfirmasi · ilustrasi')+'</h3><p>'+t('confirmedHelp','A receipt appears only after the server confirms success. A missing response must be checked before retrying.','Bukti muncul setelah server mengonfirmasi keberhasilan. Respons hilang harus diperiksa sebelum retry.')+'</p></div></div><div class="table-scroll"><table><thead><tr><th>Part</th><th>OK</th><th>NG</th><th>Repair</th></tr></thead><tbody><tr><td>Part A</td><td>12</td><td>2</td><td>1</td></tr><tr><td>Part B</td><td>10</td><td>3</td><td>2</td></tr></tbody></table></div>')+'</div>'
    history+=card(t('moreStates','Other states in the final product','Status lain pada produk final'),'<div class="two-col"><div class="state-box"><b>'+t('empty','No results','Belum ada hasil')+'</b><p>'+t('emptyHelp','Try another date or send an authorized report.','Coba tanggal lain atau buat laporan sesuai izin.')+'</p></div><div class="state-box"><b>'+t('uncertain','Result uncertain','Hasil belum pasti')+'</b><p>'+t('uncertainHelp','Check submission status; avoid starting another submission of the same intent.','Periksa status kiriman; hindari membuat kiriman baru untuk maksud yang sama.')+'</p></div></div>')
    pages['riwayat-inspeksi.html']=(t('history','Submission History','Riwayat Pengiriman'),t('historySub','Find your receipt and inspect its details.','Temukan bukti kirim dan periksa rinciannya.'),history)
    perms=[('pCreate','Create inspection','Mengisi inspeksi',True),('pOwn','View own history','Melihat riwayat sendiri',True),('pDash','View dashboard','Melihat dashboard',False),('pExport','Export reports','Mengekspor laporan',False),('pRoles','Manage roles','Mengelola role',False)]
    checks=lambda rows: '<div class="checks">'+''.join('<label><input type="checkbox" '+('checked' if checked else '')+'>'+t(key,en,id)+'</label>' for key,en,id,checked in rows)+'</div>'
    roles=note('roleProposal','P01 proposal for Q08/Q22: role names, menu rules, and access changes require agreement. These example checkboxes do not change real access.','Usulan P01 untuk Q08/Q22: nama role, aturan menu, dan perubahan akses perlu disepakati. Checkbox contoh tidak mengubah akses nyata.')
    roles+='<div class="two-col">'+card(t('roleName','Role details','Rincian role'),field('name','Name','Nama',inp('Operator Assembly'))+field('description','Description','Deskripsi','<textarea rows="3">Assembly inspection</textarea>')+field('area','Working area','Area kerja',select(['KIIC Assembly 1st Floor']))+'<p>'+t('scopeHelp','Only explicitly assigned areas should be available. Final empty-scope behavior needs approval.','Hanya area penugasan eksplisit yang semestinya tersedia. Arti scope kosong memerlukan persetujuan.')+'</p>')+card(t('permissions','Allowed actions','Tindakan yang diizinkan'),checks(perms))+'</div>'
    roles+=card(t('visibleMenus','Menus shown for this example role','Menu yang tampil untuk role contoh'),checks([('form','Inspection Input','Input Inspeksi',True),('history','Submission History','Riwayat Pengiriman',True),('dashboard','IRQ Dashboard','Dashboard IRQ',False),('roles','Role Management','Manajemen Role',False)])+note('menuAccess','The final server must check permissions and area even if a user opens a direct URL. Menu visibility alone does not secure data.','Server final harus memeriksa izin dan area meski pengguna membuka URL langsung. Menyembunyikan menu saja tidak mengamankan data.')+'<div class="actions">'+action('saveRole','Save role · example','Simpan role · contoh')+'</div>')
    roles+=card(t('roleSafety','Access safeguards to verify','Pengaman akses yang perlu diuji'),'<ul><li>'+t('lastAdmin','Keep access for the last authorized administrator.','Pertahankan akses admin berwenang terakhir.')+'</li><li>'+t('noEscalation','Administrators cannot grant permissions beyond their authority.','Admin tidak dapat memberikan izin melebihi kewenangannya.')+'</li><li>'+t('activeSessions','Access changes follow an agreed active-session policy and are audited.','Perubahan akses mengikuti kebijakan sesi aktif yang disepakati dan tercatat.')+'</li></ul>')
    pages['manajemen-role.html']=(t('roles','Role Management','Manajemen Role'),t('roleSub','Choose what a team can see and do.','Atur apa yang dapat dilihat dan dilakukan tim.'),roles)
    accounts=note('accountsProposal','P02 proposal: account import is separate from historical inspection import. No accounts or files are created by this example.','Usulan P02: impor akun berbeda dari impor histori inspeksi. Contoh ini tidak membuat akun atau berkas.')
    accounts+='<div class="two-col">'+card(t('newAccount','Account details','Rincian akun'),field('accountName','Display name','Nama tampilan',inp('Sample Operator'))+field('username','Username','Username',inp('operator.demo'))+field('activeRole','Role · example active list','Role · contoh daftar aktif',select(['Operator Assembly','Supervisor']))+'<p>'+t('dynamicRoleHelp','In the proposal, a newly created active role appears here and in the next downloaded account template.','Pada usulan, role aktif yang baru dibuat muncul di sini dan pada template akun yang diunduh berikutnya.')+'</p><div class="actions">'+action('saveAccount','Save account · example','Simpan akun · contoh')+'</div>')+card(t('importSteps','Excel account import','Impor akun Excel'),'<ol class="simple-steps"><li>'+t('downloadStep','Download the latest template with active roles.','Unduh template terbaru dengan role aktif.')+'</li><li>'+t('fillStep','Fill in the account rows and select roles.','Isi baris akun dan pilih role.')+'</li><li>'+t('previewStep','Upload and review valid/error rows.','Upload dan periksa baris valid/error.')+'</li><li>'+t('confirmStep','Confirm only after reviewing the agreed import policy.','Konfirmasi setelah meninjau kebijakan impor yang disepakati.')+'</li></ol><div class="actions">'+action('downloadTemplate','Download template · example','Unduh template · contoh')+'</div>')+'</div>'
    accounts+=card(t('importPreview','Import preview · illustration','Pratinjau impor · ilustrasi'),'<div class="table-scroll"><table><thead><tr><th>'+t('row','Row','Baris')+'</th><th>Username</th><th>Role</th><th>'+t('result','Result','Hasil')+'</th></tr></thead><tbody><tr><td>2</td><td>operator.demo</td><td>Operator Assembly</td><td><span class="pill">'+t('valid','Valid · example','Valid · contoh')+'</span></td></tr><tr><td>3</td><td>operator.demo</td><td>Operator Assembly</td><td><span class="pill error">'+t('duplicate','Duplicate username','Username duplikat')+'</span></td></tr></tbody></table></div><p>'+t('previewPolicy','Preview does not store data. Handling of invalid rows and old templates must follow the approved Q22 policy.','Pratinjau tidak menyimpan data. Penanganan baris tidak valid dan template lama harus mengikuti kebijakan Q22 yang disetujui.')+'</p><div class="actions">'+action('confirmImport','Confirm import · example','Konfirmasi impor · contoh')+'</div>')
    pages['manajemen-user.html']=(t('accounts','Accounts & Import','Akun & Impor'),t('accountsSub','Assign active roles and review imports first.','Tetapkan role aktif dan periksa impor terlebih dahulu.'),accounts)
    links=[('dashboard-irq.html','dashboard','IRQ Dashboard','Dashboard IRQ','01'),('form-inspeksi.html','form','Inspection Input','Input Inspeksi','02'),('riwayat-inspeksi.html','history','Submission History','Riwayat Pengiriman','03'),('manajemen-role.html','roles','Role Management','Manajemen Role','04'),('manajemen-user.html','accounts','Accounts & Import','Akun & Impor','05')]
    home=note('welcomeNote','A design review space, not the running application. Use the menu to explore five proposed screens.','Ruang review desain, belum aplikasi berjalan. Gunakan menu untuk melihat lima layar usulan.')
    home+='<section class="hero"><span class="eyebrow">SYSTEM-QGATE / IRQ</span><h2>'+t('hero','A clearer path from inspection to insight.','Alur yang jelas, dari inspeksi ke ringkasan.')+'</h2><p>'+t('heroSub','Explore the daily work before deciding what should be built. Every figure is illustrative; open business decisions remain visible.','Lihat gambaran pekerjaan harian sebelum memutuskan fitur yang dibangun. Semua angka adalah contoh; keputusan bisnis terbuka tetap ditandai.')+'</p><a class="button primary" href="form-inspeksi.html">'+t('start','Start with the operator flow','Mulai dari alur operator')+' →</a></section><div class="screen-grid">'
    descriptions=[('Overview of initial OK, NG, and repair.','Ringkasan OK awal, NG, dan repair.'),('Shared context and two sample part rows.','Informasi umum dan dua baris contoh part.'),('Submission receipt, details, and recovery states.','Bukti kirim, rincian, dan status pemulihan.'),('Proposed permissions, menu choices, and area scope.','Usulan izin, pilihan menu, dan batas area.'),('Proposed dynamic roles and account import preview.','Usulan role dinamis dan pratinjau impor akun.')]
    for (filename,key,en,id,number),(descEn,descId) in zip(links,descriptions):
        home+=f'<a class="screen-card" href="{filename}"><span class="screen-no">{number}</span><h3>{t(key,en,id)}</h3><p>{t(key+"Desc",descEn,descId)}</p><span class="text-link">'+t('explore','Explore screen','Lihat layar')+' →</span></a>'
    home+='</div>'+card(t('reviewChecklist','What to discuss with the requester','Yang dibahas bersama requester'),'<ul><li>'+t('checkFields','Are the fields and work sequence familiar?','Apakah kolom dan urutan kerja mudah dikenali?')+'</li><li>'+t('checkRights','Who should see, submit, correct, or export each record?','Siapa yang boleh melihat, mengisi, mengoreksi, atau mengekspor data?')+'</li><li>'+t('checkRepair','What exactly does repair mean? Agree Q05 before final formulas.','Apa arti repair? Sepakati Q05 sebelum menentukan rumus akhir.')+'</li><li>'+t('checkDraft','Which conditional features are actually needed? Complete Q01–Q24.','Fitur bersyarat mana yang diperlukan? Isi Q01–Q24.')+'</li></ul>')
    pages={'index.html':(t('guide','Design Review Guide','Panduan Review Desain'),t('guideSub','Draft v0.2 · 9 November 2026','Draft v0.2 · 9 November 2026'),home),**pages}
    for filename,(title,subtitle,body) in pages.items():
        nav='<a href="index.html" '+('aria-current="page"' if filename=='index.html' else '')+'>'+t('guide','Design Review Guide','Panduan Review Desain')+'</a>'
        for dest,key,en,id,no in links:
            nav+=f'<a href="{dest}" '+('aria-current="page"' if dest==filename else '')+f'><span class="nav-num">{no}</span>{t(key,en,id)}</a>'
        content=f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>System-QGate · IRQ design review</title><link rel="stylesheet" href="css/style.css"></head><body>
<a class="skip-link" href="#main">{t('skip','Skip to content','Langsung ke konten')}</a>
<header class="topbar"><a class="brand" href="index.html"><span class="brand-mark">Q</span><span>System-QGate<small>QUALITY INSPECTION & VIDEO GATEWAY</small></span></a><label class="language">{t('language','Language','Bahasa')}<select id="language"><option value="en">English</option><option value="id">Bahasa Indonesia</option></select></label></header>
<div class="shell"><aside class="sidebar"><div class="sidebar-label">{t('reviewSpace','DESIGN REVIEW','REVIEW DESAIN')}</div><nav aria-label="Review pages" data-i18n-aria="reviewNav">{nav}</nav><div class="sidebar-note">{t('scopeNote','IRQ module proposal. Existing scanner and SOP features are outside this prototype.','Usulan modul IRQ. Fitur scanner dan SOP existing berada di luar prototipe ini.')}</div><span class="version">DRAFT v0.2 / 2026-11-09</span></aside><main id="main" tabindex="-1"><div class="breadcrumb">System-QGate <span>/</span> IRQ <span>/</span> {t('sample','Illustrative data','Data contoh')}</div><div class="page-header"><div><h1>{title}</h1><p>{subtitle}</p></div><span class="draft-pill">{t('prototype','DESIGN EXAMPLE','CONTOH DESAIN')}</span></div>{body}<footer>{t('footer','Static HTML/CSS design with a local language selector. No API, database, real authentication, or business action.','Desain HTML/CSS statis dengan pemilih bahasa lokal. Tanpa API, database, login nyata, atau aksi bisnis.')}</footer></main></div><script src="js/locales.js"></script><script src="js/preview.js"></script></body></html>'''
        (ROOT/filename).write_text(content,encoding='utf8')
    TEXT['reviewNav']={'en':'Review pages','id':'Halaman review'}
    for lang in ['en','id']:
        (ROOT/'locales'/f'{lang}.json').write_text(json.dumps({key:val[lang] for key,val in TEXT.items()},ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    resources={lang:{key:val[lang] for key,val in TEXT.items()} for lang in ['en','id']}
    (ROOT/'js/locales.js').write_text('window.IRQ_PREVIEW_LOCALES = '+json.dumps(resources,ensure_ascii=False)+';\n',encoding='utf8')
    (ROOT/'js/preview.js').write_text('''/* Local presentation preference only; never submits or saves business data. */
(() => {
  const selector = document.getElementById('language');
  const storageKey = 'irq-review-language';
  function applyLanguage(locale) {
    const language = locale === 'id' ? 'id' : 'en';
    const strings = window.IRQ_PREVIEW_LOCALES[language];
    document.documentElement.lang = language;
    document.querySelectorAll('[data-i18n]').forEach(element => {
      element.textContent = strings[element.dataset.i18n];
    });
    document.querySelectorAll('[data-i18n-aria]').forEach(element => {
      element.setAttribute('aria-label', strings[element.dataset.i18nAria]);
    });
    document.title = 'System-QGate · ' + strings.guide;
    selector.value = language;
  }
  let saved = 'en';
  try { saved = localStorage.getItem(storageKey) || 'en'; } catch { /* Storage may be unavailable. */ }
  const fromUrl = new URLSearchParams(location.search).get('lang');
  if (fromUrl === 'en' || fromUrl === 'id') saved = fromUrl;
  function updateLinks() {
    // Carry the presentation preference on file:// navigation as well as HTTP.
    document.querySelectorAll('a[href$=".html"], a[href*=".html?lang="]').forEach(link => {
      const target = new URL(link.getAttribute('href'), location.href);
      target.searchParams.set('lang', selector.value);
      link.href = target.href;
    });
  }
  applyLanguage(saved);
  updateLinks();
  selector.addEventListener('change', () => {
    applyLanguage(selector.value);
    updateLinks();
    try { localStorage.setItem(storageKey, selector.value); } catch { /* The page still works. */ }
  });
})();
''',encoding='utf8')

if __name__=='__main__': build()
