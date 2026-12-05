/* Qingye local ebook reader: no uploaded book leaves the browser. */
const EbookReader = (() => {
  const $ = s => document.querySelector(s);
  const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const stamp = () => new Date().toLocaleDateString('sv-SE');
  const fail = error => { console.error(error); toast(error.message || '操作未完成，请重试'); };
  let active, notes=[], pdfDoc, epubBook, rendition, selected, renderToken=0, sessionTimer, stateTimer;
  let conversion=false, cancelConversion=false, interaction=Date.now(), lastTick=Date.now(), sessionQueue=Promise.resolve();
  let fontSize=Number(localStorage.getItem('qingye-reader-font')||20), theme=localStorage.getItem('qingye-reader-theme')||'paper';
  let conversionController;
  const supported='.epub,.pdf,.txt,.docx,.fb2,.html,.htm,.md,.zip';
  const linked=e=>books.find(b=>b.id===e.bookId);
  const progress=e=>Math.round(Math.max(0,Math.min(1,e.state?.progress||0))*100);
  const fileTitle=e=>linked(e)?.title||e.title;
  const download=(blob,name)=>{const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name.replace(/[<>:"/\\|?*]/g,'_');a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);};
  function connectRecord(meta, existingId) {
    const existing=books.find(b=>b.id===existingId);
    const b=existing?{...existing,ebookId:meta.id}:{id:crypto.randomUUID(),ebookId:meta.id,title:meta.title,author:meta.author||'',status:'reading',date:stamp(),rating:0,review:'',country:'',translator:'',coverData:meta.coverData||'',url:''};
    const next=existing?books.map(x=>x.id===b.id?b:x):(isDemo?[b]:[...books,b]);
    localStorage.setItem(KEY,JSON.stringify(next));books=next;isDemo=false;return b.id;
  }
  async function saveState(patch={}) {
    if(!active)return;
    active.state={...active.state,...patch};active.lastOpened=new Date().toISOString();
    const snapshot=active;clearTimeout(stateTimer);stateTimer=setTimeout(()=>ReaderDB.put('ebooks',snapshot).catch(fail),250);
    const status=$('#reader-progress');if(status)status.textContent=`${progress(active)}% · ${active.format.toUpperCase()}`;
  }
  async function flushState(){clearTimeout(stateTimer);if(active)await ReaderDB.put('ebooks',active);}
  function tick(){
    const now=Date.now(),seconds=Math.min(20,Math.round((now-lastTick)/1000));lastTick=now;
    if(!active||document.hidden||now-interaction>120000||seconds<1)return;
    const ebookId=active.id,bookId=active.bookId,id=ebookId+':'+stamp(),date=stamp();
    sessionQueue=sessionQueue.then(async()=>{const old=await ReaderDB.get('logs',id);await ReaderDB.put('logs',{id,ebookId,bookId,date,seconds:(old?.seconds||0)+seconds});const days=new Set(readingDays());days.add(date);localStorage.setItem('qingye-reading-days-v1',JSON.stringify([...days]));}).catch(fail);
  }
  async function dispose(){
    if(conversion)cancelConvert();PDFOCR.stop();tick();clearInterval(sessionTimer);clearTimeout(stateTimer);renderToken++;
    if(active)await flushState().catch(fail);
    if(rendition){rendition.destroy();rendition=null;}if(epubBook){epubBook.destroy();epubBook=null;}
    if(pdfDoc){await pdfDoc.destroy().catch(()=>{});pdfDoc=null;}
    active=null;selected=null;notes=[];document.body.classList.remove('ebook-reading');
  }
  async function library(){
    await dispose();$('#app').innerHTML=heading('A QUIET PLACE TO READ','我的电子书','把一本书带进来，读到哪里，就停在哪里。')+`<div class="ebook-library-actions"><button class="primary" id="ebook-import">＋ 导入电子书</button><button id="ebook-backup">备份电子书与笔记</button><input type="search" id="ebook-search" aria-label="搜索电子书" placeholder="搜索书名或作者…"></div><p class="ebook-help">EPUB · PDF · TXT · DOCX · FB2 · HTML · Markdown。PDF 可原版阅读，或提取／识别为 TXT、EPUB。文件和笔记仅保存在当前浏览器，请定期备份。</p><div id="ebook-library-list"><p class="empty">正在打开本地书库…</p></div>`;
    $('#ebook-import').onclick=openImport;$('#ebook-backup').onclick=()=>backup().catch(fail);
    try{const records=await ReaderDB.all('ebooks');const logs=await ReaderDB.all('logs');if(!$('#ebook-library-list'))return;
      const draw=()=>{const q=$('#ebook-search').value.toLowerCase(),list=records.filter(e=>(fileTitle(e)+' '+e.author).toLowerCase().includes(q)).sort((a,b)=>(b.lastOpened||b.importedAt).localeCompare(a.lastOpened||a.importedAt));$('#ebook-library-list').innerHTML=list.length?`<div class="ebook-grid">${list.map((e,i)=>{const b=linked(e)||e,n=logs.filter(l=>l.ebookId===e.id).reduce((s,l)=>s+l.seconds,0);return `<article class="ebook-library-book">${cover(b,i)}<div><span class="tag">${escape(e.format.toUpperCase())}</span><h2>${escape(fileTitle(e))}</h2><p class="muted">${escape(b.author||'作者未填写')}</p><div class="ebook-meter"><i style="width:${progress(e)}%"></i></div><p class="muted">已读 ${progress(e)}% · 阅读 ${Math.floor(n/60)} 分钟</p><div class="ebook-book-actions"><button class="primary" data-ebook-open="${e.id}">${e.state?.progress?'继续阅读':'开始阅读'}</button><button class="quiet" data-ebook-download="${e.id}">原文件 ↗</button><button class="quiet danger" data-ebook-delete="${e.id}">移除</button></div></div></article>`;}).join('')}</div>`:'<div class="panel empty">这里还没有电子书。导入一本，开始阅读吧。</div>';
      document.querySelectorAll('[data-ebook-open]').forEach(el=>el.onclick=()=>location.hash='#reader/'+el.dataset.ebookOpen);
      document.querySelectorAll('[data-ebook-download]').forEach(el=>el.onclick=()=>{const e=records.find(x=>x.id===el.dataset.ebookDownload);download(e.file,e.filename);});
      document.querySelectorAll('[data-ebook-delete]').forEach(el=>el.onclick=async()=>{if(!confirm('移除这本本地电子书、阅读进度和划线笔记？书单与书评仍会保留，请先备份需要的内容。'))return;try{await ReaderDB.erase(el.dataset.ebookDelete);await library();}catch(e){fail(e);}});};
      $('#ebook-search').oninput=draw;draw();
    }catch(e){$('#ebook-library-list').innerHTML=`<div class="panel empty">本地书库未能打开：${escape(e.message)}。请允许浏览器保存网站数据，避免使用无痕窗口。</div>`;}
  }
  function openImport(){
    const dialog=$('#ebook-import-dialog');$('#ebook-associate').innerHTML='<option value="">新建一条在读记录</option>'+(isDemo?[]:books).map(b=>`<option value="${escape(b.id)}">${escape(b.title)} · ${escape(b.author)}</option>`).join('');$('#ebook-import-file').value='';$('#ebook-import-message').textContent='支持多选；已有同一文件会跳过。ZIP 可恢复本书库导出的备份。';dialog.showModal();
  }
  async function importSelected(files){
    const button=$('#ebook-import-start');button.disabled=true;const output=$('#ebook-import-message');let count=0;
    try{for(const file of files){
      if(file.name.toLowerCase().endsWith('.zip')){count+=await restore(file);continue;}
      output.textContent=`正在导入 ${file.name}…`;
      const buffer=await file.arrayBuffer(),hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',buffer))].map(n=>n.toString(16).padStart(2,'0')).join('');
      if((await ReaderDB.all('ebooks')).some(e=>e.hash===hash)){output.textContent=`${file.name} 已在书库中，已跳过。`;continue;}
      const meta=await EbookFormats.importFile(file,text=>output.textContent=text);meta.hash=hash;meta.id=crypto.randomUUID();
      const associate=files.length===1?$('#ebook-associate').value:'';meta.bookId=associate||crypto.randomUUID();
      await ReaderDB.put('ebooks',meta);
      try{meta.bookId=connectRecord(meta,associate);await ReaderDB.put('ebooks',meta);}catch(e){await ReaderDB.erase(meta.id);throw e;}
      count++;
    }$('#ebook-import-dialog').close();location.hash='#library';await library();toast(count?`已导入 ${count} 本电子书`:'这些文件已在书库中');
    }catch(e){output.textContent=(count?`前 ${count} 本已保存。`:'')+e.message;fail(e);}finally{button.disabled=false;}
  }
  function shell(){return `<section class="ebook-reader-shell" data-theme="${theme}"><div class="ebook-top"><button id="reader-back" class="quiet">‹ 青页</button><div class="reader-identity"><h1>${escape(fileTitle(active))}</h1><span id="reader-progress">${progress(active)}% · ${active.format.toUpperCase()}</span></div><div class="reader-top-actions"><button id="reader-focus" class="quiet" aria-pressed="false">专注</button><button id="reader-edit-book" class="quiet">整本书评</button><button id="reader-notes-toggle" aria-expanded="false">边读边记 <span id="reader-note-count">${notes.length}</span></button></div></div><div class="ebook-controls"><button id="reader-prev">← 上一${active.format==='epub'||active.format==='pdf'?'页':'节'}</button><select id="reader-toc" aria-label="目录或页码"></select><button id="reader-next">下一${active.format==='epub'||active.format==='pdf'?'页':'节'} →</button><div class="ebook-type-controls"><button id="reader-smaller" aria-label="减小字号">A−</button><button id="reader-larger" aria-label="增大字号">A＋</button><select id="reader-theme" aria-label="阅读背景"><option value="paper">纸白</option><option value="green">浅绿</option><option value="night">夜读</option></select></div><button id="reader-convert">转换／导出</button></div><div class="ebook-workspace"><div id="ebook-stage" tabindex="0"><div class="empty">正在打开电子书…</div></div><aside class="ebook-notes-panel" id="ebook-notes-panel"><div class="ebook-notes-head"><h2>字里行间</h2><button id="reader-export-notes" class="quiet">导出笔记 ↗</button></div><button id="reader-free-note">＋ 随手记</button><button id="reader-notes-to-review" class="quiet">整理到整本书评 ↗</button><p class="ebook-note-tip">选中原文，写下你自己的理解。点击划线，可以接着聊。</p><div id="ebook-notes-list"></div></aside></div><div class="ebook-bottom"><span id="reader-location-label"></span><button id="reader-highlight" disabled>选中原文 · 写想法</button><button id="reader-mark-read" class="quiet">读完这本书 ✓</button></div></section>`;}
  async function open(id){
    await dispose();const e=await ReaderDB.get('ebooks',id);if(!e){$('#app').innerHTML='<div class="panel empty">本浏览器中没有这本电子书，请回书库重新导入。</div>';return;}
    active=e;notes=await ReaderDB.notes(id);selected=null;document.body.classList.add('ebook-reading');$('#app').innerHTML=shell();
    $('#reader-back').onclick=()=>location.hash='#library';$('#reader-theme').value=theme;
    $('#reader-theme').onchange=async ev=>{theme=ev.target.value;localStorage.setItem('qingye-reader-theme',theme);$('.ebook-reader-shell').dataset.theme=theme;applyEPUBTheme();};
    $('#reader-larger').onclick=()=>setFont(2);$('#reader-smaller').onclick=()=>setFont(-2);
    $('#reader-notes-toggle').onclick=()=>{const closed=$('.ebook-reader-shell').classList.toggle('notes-closed');$('#reader-notes-toggle').setAttribute('aria-expanded',!closed);};
    $('#reader-highlight').onmousedown=ev=>ev.preventDefault();$('#reader-highlight').onclick=()=>openNote(selected);
    $('#reader-free-note').onclick=()=>openNote({type:'free',index:active.state?.index||0,quote:'',location:active.state?.cfi||''});
    $('#reader-export-notes').onclick=exportNotes;$('#reader-mark-read').onclick=markRead;
    $('#reader-notes-to-review').onclick=()=>{const b=linked(active);if(!b||!notes.length){toast('先保存一条划线或笔记吧');return;}openEditor(b.id);const text=notes.map(n=>[n.quote?'「'+n.quote+'」':'',n.note||''].filter(Boolean).join('\n')).join('\n\n');const field=$('#book-form').elements.review;field.value=(field.value?field.value+'\n\n':'')+'阅读摘录与笔记\n\n'+text;toast('已放入书评编辑框，点击保存后生效');};
    $('#reader-edit-book').onclick=()=>{const b=linked(active);if(b)openEditor(b.id);};
    $('#reader-convert').onclick=openConvert;
    $('#ebook-stage').onclick=e=>{if(active?.format!=='pdf'||active.state.textMode||!window.getSelection()?.isCollapsed)return;const page=$('.pdf-page');if(!page)return;const box=page.getBoundingClientRect(),x=(e.clientX-box.left)/box.width,y=(e.clientY-box.top)/box.height;const hit=notes.find(n=>n.type==='pdf'&&n.index===active.state.index&&n.rects?.some(r=>x>=r.x&&x<=r.x+r.w&&y>=r.y&&y<=r.y+r.h));if(hit)openNote(hit);};
    $('#ebook-stage').onmouseup=captureSelection;$('#ebook-stage').ontouchend=()=>setTimeout(captureSelection,30);
    $('#ebook-stage').onscroll=()=>{interaction=Date.now();if(active&&active.format!=='epub')saveState({scroll:$('#ebook-stage').scrollTop});};
    document.onkeydown=ev=>{if(!active||['INPUT','TEXTAREA','SELECT'].includes(ev.target.tagName)||document.querySelector('dialog[open]'))return;if(ev.key==='ArrowRight')$('#reader-next').click();if(ev.key==='ArrowLeft')$('#reader-prev').click();};
    try{
      if(e.format==='epub')await openEPUB();
      else {if(e.format==='pdf')pdfDoc=await EbookFormats.pdfDocument(e.file);fillTOC();await display(e.state?.index||0);}
      if(!active)return;drawNotes();ReadingCompanion.readerReady();if(EbookReader.pendingAnnotation?.ebookId===active.id){const pending=EbookReader.pendingAnnotation;EbookReader.pendingAnnotation=null;await jumpToAnnotation(pending);}interaction=Date.now();lastTick=Date.now();sessionTimer=setInterval(tick,15000);
    }catch(error){if($('#ebook-stage'))$('#ebook-stage').innerHTML=`<div class="empty">未能打开：${escape(error.message)}。请返回书库重新导入，或检查文件是否有密码／DRM。</div>`;fail(error);}
  }
  function setFont(change){fontSize=Math.max(14,Math.min(34,fontSize+change));localStorage.setItem('qingye-reader-font',fontSize);if(rendition)rendition.themes.fontSize(fontSize+'px');else if($('#reader-text'))$('#reader-text').style.fontSize=fontSize+'px';}
  function fillTOC(){const total=active.pageCount||active.sections.length;$('#reader-toc').innerHTML=Array.from({length:total},(_,i)=>`<option value="${i}">${escape(active.format==='pdf'?`第 ${i+1} / ${total} 页`:active.sections[i]?.title||`第 ${i+1} 节`)}</option>`).join('');$('#reader-toc').onchange=e=>display(Number(e.target.value)).catch(fail);$('#reader-prev').onclick=()=>display(Math.max(0,active.state.index-1)).catch(fail);$('#reader-next').onclick=()=>display(Math.min(total-1,active.state.index+1)).catch(fail);}
  function clearSelection(){ReadingCompanion.hideToolbar();selected=null;if($('#reader-highlight'))$('#reader-highlight').disabled=true;}
  async function display(index,{textMode=active?.state?.textMode||false,scroll}={}){
    if(!active)return;const token=++renderToken;index=Math.max(0,Math.min(active.pageCount-1,index));clearSelection();
    const same=active.state.index===index,stage=$('#ebook-stage'),oldScroll=same?active.state.scroll||0:0;
    stage.innerHTML='<div class="empty">正在排版…</div>';await saveState({index,textMode,scroll:scroll??(same?oldScroll:0),progress:active.pageCount?index/(active.pageCount):0});
    $('#reader-toc').value=index;$('#reader-location-label').textContent=`${active.format==='pdf'?'第':'章节 '}${index+1} / ${active.pageCount}${active.format==='pdf'?' 页':''}`;
    $('#reader-prev').disabled=index===0;$('#reader-next').disabled=index===active.pageCount-1;
    if(active.format==='pdf'){
      const page=await pdfDoc.getPage(index+1),content=await page.getTextContent();if(token!==renderToken)return;
      const plain=content.items.map(item=>item.str+(item.hasEOL?'\n':' ')).join('').trim();
      active.pdfText=active.pdfText||{};if(!active.pdfText[index])active.pdfText[index]=plain;
      stage.innerHTML=`<div class="pdf-mode-bar"><button id="pdf-view-original" class="${!textMode?'primary':''}">原版</button><button id="pdf-view-text" class="${textMode?'primary':''}">文字版</button><button id="pdf-page-ocr">识别本页文字</button><span class="muted">${plain?'可选择原文划线':'扫描或图片页：可识别文字后划线'}</span></div><div id="pdf-page-content"></div>`;
      $('#pdf-view-original').onclick=()=>display(index,{textMode:false}).catch(fail);$('#pdf-view-text').onclick=()=>display(index,{textMode:true}).catch(fail);$('#pdf-page-ocr').onclick=()=>ocrPage(index).catch(fail);
      if(textMode)renderText(active.pdfText[index]||'本页未提取到文字。请点击「识别本页文字」进行 OCR。',$('#pdf-page-content'),index,'pdf-text');
      else {
        const lib=await EbookFormats.pdf(),unscaled=page.getViewport({scale:1}),width=Math.max(280,Math.min(stage.clientWidth-48,1100))*(fontSize/20),viewport=page.getViewport({scale:width/unscaled.width}),ratio=Math.min(devicePixelRatio||1,2);
        const wrap=document.createElement('div');wrap.className='pdf-page';wrap.style.width=viewport.width+'px';wrap.style.height=viewport.height+'px';wrap.style.setProperty('--scale-factor',viewport.scale);wrap.style.setProperty('--total-scale-factor',viewport.scale);wrap.innerHTML='<canvas></canvas><div class="pdf-highlights"></div><div class="textLayer"></div>';$('#pdf-page-content').append(wrap);
        const canvas=wrap.querySelector('canvas');canvas.width=Math.ceil(viewport.width*ratio);canvas.height=Math.ceil(viewport.height*ratio);canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px';
        await page.render({canvasContext:canvas.getContext('2d'),viewport,transform:ratio===1?null:[ratio,0,0,ratio,0,0]}).promise;if(token!==renderToken)return;
        const layer=new lib.TextLayer({textContentSource:content,container:wrap.querySelector('.textLayer'),viewport});await layer.render();if(token!==renderToken)return;
        notes.filter(n=>n.type==='pdf'&&n.index===index).forEach(n=>(n.rects||[]).forEach(r=>{const mark=document.createElement('span');mark.style.cssText=`left:${r.x*100}%;top:${r.y*100}%;width:${r.w*100}%;height:${r.h*100}%;`;mark.className='pdf-highlight-rect annotation-pdf-'+(n.style||'underline')+' annotation-pdf-'+(n.color||'green');wrap.querySelector('.pdf-highlights').append(mark);}));
      }
    }else renderText(active.sections[index].text,stage,index,'text');
    if(token!==renderToken)return;stage.scrollTop=scroll??(same?oldScroll:0);await flushState();
  }
  function renderText(text,container,index,type){
    const matches=notes.filter(n=>n.type===type&&n.index===index&&Number.isInteger(n.start)&&n.end<=text.length&&text.slice(n.start,n.end)===n.quote).sort((a,b)=>a.start-b.start);let cursor=0,body='';
    for(const n of matches){if(n.start<cursor)continue;body+=escape(text.slice(cursor,n.start))+`<mark class="annotation-mark annotation-${escape(n.color||'green')} annotation-${escape(n.style||'underline')}" data-replies="${ReadingCompanion.messages(n).length}" data-note-id="${n.id}">${escape(text.slice(n.start,n.end))}</mark>`;cursor=n.end;}body+=escape(text.slice(cursor));
    container.innerHTML=`<article id="reader-text" style="font-size:${fontSize}px">${body}</article>`;
    container.querySelectorAll('mark').forEach(mark=>mark.onclick=()=>openNote(notes.find(n=>n.id===mark.dataset.noteId)));
  }
  function captureSelection(){
    if(!active||rendition)return;const sel=window.getSelection();if(!sel||sel.isCollapsed||!sel.rangeCount)return;const range=sel.getRangeAt(0),quote=sel.toString().trim();if(!quote||quote.length>8000)return;
    const text=$('#reader-text');if(text&&text.contains(range.commonAncestorContainer)){
      const before=range.cloneRange();before.selectNodeContents(text);before.setEnd(range.startContainer,range.startOffset);const start=before.toString().length;
      selected={type:active.format==='pdf'?'pdf-text':'text',index:active.state.index,start,end:start+range.toString().length,quote:range.toString()};
    }else {const page=$('.pdf-page'),layer=$('.pdf-page .textLayer');if(!page||!layer?.contains(range.commonAncestorContainer))return;const box=page.getBoundingClientRect(),rects=[...range.getClientRects()].filter(r=>r.width>0&&r.height>0).map(r=>({x:Math.max(0,(r.left-box.left)/box.width),y:Math.max(0,(r.top-box.top)/box.height),w:Math.min(1,r.width/box.width),h:Math.min(1,r.height/box.height)}));selected={type:'pdf',index:active.state.index,quote,rects};}
    $('#reader-highlight').disabled=false;ReadingCompanion.selection(selected,range.getBoundingClientRect());
  }
  async function openEPUB(){
    await EbookFormats.epub();if(!active)return;const token=renderToken,id=active.id;epubBook=ePub(await active.file.arrayBuffer());await epubBook.ready;if(!active||active.id!==id||token!==renderToken)return;
    $('#ebook-stage').innerHTML='<div id="epub-view"></div>';rendition=epubBook.renderTo('epub-view',{width:'100%',height:'100%',flow:'paginated',spread:'none',allowScriptedContent:false});
    rendition.themes.register('qingye',{'body':{'font-family':'Georgia, "Microsoft YaHei", serif','line-height':'1.95 !important','padding':'0 12px !important'},'img':{'max-width':'100%'}});rendition.themes.select('qingye');applyEPUBTheme();
    rendition.on('selected',(cfi,contents)=>{const range=contents.range(cfi),quote=range?.toString();if(!quote||quote.length>8000)return;selected={type:'epub',cfi,quote,index:active.state.index};$('#reader-highlight').disabled=false;const box=range.getBoundingClientRect(),frame=contents.document.defaultView.frameElement?.getBoundingClientRect();ReadingCompanion.selection(selected,{left:box.left+(frame?.left||0),top:box.top+(frame?.top||0),bottom:box.bottom+(frame?.top||0),width:box.width});});
    rendition.on('relocated',loc=>{if(!active||active.id!==id)return;const index=loc.start.index||0,total=epubBook.spine.spineItems.length;saveState({index,cfi:loc.start.cfi,progress:Math.min(.999,(index+(loc.start.displayed.page-1)/Math.max(1,loc.start.displayed.total))/total)});$('#reader-location-label').textContent=`第 ${index+1} / ${total} 章 · 本章 ${loc.start.displayed.page} / ${loc.start.displayed.total} 页`;clearSelection();});
    rendition.hooks.content.register(contents=>{contents.document.addEventListener('keydown',()=>interaction=Date.now());contents.document.addEventListener('pointerdown',()=>interaction=Date.now());});
    const nav=await epubBook.loaded.navigation;$('#reader-toc').innerHTML='<option value="">目录</option>'+nav.toc.flatMap(function flatten(n){return [{label:n.label,href:n.href},...(n.subitems||[]).flatMap(flatten)];}).map(n=>`<option value="${escape(n.href)}">${escape(n.label)}</option>`).join('');$('#reader-toc').onchange=e=>{if(e.target.value)rendition.display(e.target.value).catch(fail);};
    $('#reader-prev').onclick=()=>rendition.prev().catch(fail);$('#reader-next').onclick=()=>rendition.next().catch(fail);
    await rendition.display(active.state.cfi||undefined);for(const n of notes.filter(n=>n.type==='epub'))addEPUBHighlight(n);
  }
  function applyEPUBTheme(){if(!rendition)return;rendition.themes.fontSize(fontSize+'px');rendition.themes.override('color',theme==='night'?'#dfdfd1':'#334536');rendition.themes.override('background',theme==='night'?'#202820':theme==='green'?'#edf3e2':'#fbfaf5');}
  function addEPUBHighlight(n){try{const color={green:'#9fbe7e',amber:'#d1b36d',blue:'#96b5c9'}[n.color]||'#9fbe7e';const style=n.style==='highlight'?'highlight':'underline';rendition.annotations[style](n.cfi,{id:n.id},()=>openNote(n),'qingye-highlight',style==='highlight'?{'fill':color,'fill-opacity':'.35','mix-blend-mode':'multiply'}:{'stroke':color,'stroke-width':'1.5','stroke-opacity':'.9'});}catch(e){console.warn('Highlight location unavailable',e);}}
  function openNote(note){if(!active||!note)return;selected={...note};ReadingCompanion.openThread(note,readerContext()).catch(fail);}
  async function saveNote(){
    if(!active||!selected)return;const entry={...selected,id:selected.id||crypto.randomUUID(),ebookId:active.id,note:$('#note-content').value.trim(),createdAt:selected.createdAt||new Date().toISOString()};
    if(!entry.quote&&!entry.note){toast('写一点笔记再保存吧');return;}await ReaderDB.put('notes',entry);notes=await ReaderDB.notes(active.id);$('#ebook-note-dialog').close();if(entry.type==='epub'){try{rendition.annotations.remove(entry.cfi,'highlight');}catch{}addEPUBHighlight(entry);}else if(entry.type!=='free')await display(active.state.index);drawNotes();clearSelection();toast('划线和笔记已保存');
  }
  function drawNotes(){if(!active||!$('#ebook-notes-list'))return;$('#reader-note-count').textContent=notes.length;ReadingCompanion.renderNotes(notes);}
  function readerContext(){return active?{ebookId:active.id,title:fileTitle(active),author:linked(active)?.author||active.author||'',format:active.format,index:active.state?.index||0}:null;}
  async function jumpToAnnotation(note){if(!active||note.ebookId!==active.id)return;if(note.type==='epub')await rendition.display(note.cfi);else{await display(note.index,{textMode:note.type==='pdf-text',scroll:0});const mark=document.querySelector('[data-note-id="'+note.id+'"]');mark?.scrollIntoView({block:'center',behavior:'smooth'});}}
  async function refreshAnnotations(note,removed){if(!active||(note&&note.ebookId!==active.id)||(removed&&removed.ebookId!==active.id))return;notes=await ReaderDB.notes(active.id);if(rendition){for(const n of [...notes,...(removed?[removed]:[])]){if(n.type==='epub'){try{rendition.annotations.remove(n.cfi,'highlight');rendition.annotations.remove(n.cfi,'underline');}catch{}}}for(const n of notes.filter(n=>n.type==='epub'))addEPUBHighlight(n);}else await display(active.state.index);drawNotes();}
  function clearPassageSelection(){window.getSelection()?.removeAllRanges();if(rendition)for(const contents of rendition.getContents())contents.window?.getSelection()?.removeAllRanges();}
  function exportNotes(){if(!active)return;const body=`# ${fileTitle(active)} · 阅读笔记\n\n`+notes.map(n=>`## ${n.type==='epub'?'章节':'位置'} ${n.index+1}\n\n${n.quote?'> '+n.quote.replace(/\n/g,'\n> ')+'\n\n':''}${n.note||''}\n\n${n.createdAt.slice(0,10)}\n`).join('\n');download(new Blob([body],{type:'text/markdown;charset=utf-8'}),fileTitle(active)+'-阅读笔记.md');}
  function markRead(){const book=linked(active);if(!book)return;try{const next=books.map(b=>b.id===book.id?{...b,status:'read',date:stamp()}:b);localStorage.setItem(KEY,JSON.stringify(next));books=next;isDemo=false;saveState({progress:1}).then(flushState).catch(fail);toast('已标记读完，完成日期为今天');}catch(e){fail(e);}}
  async function persistPDFCache(source){
    const saved=await ReaderDB.get('ebooks',source.id);if(!saved)return;
    const pdfText={...saved.pdfText,...source.pdfText},pdfOCR={...saved.pdfOCR,...source.pdfOCR};
    await ReaderDB.put('ebooks',{...saved,pdfText,pdfOCR});
  }
  function cancelConvert(){cancelConversion=true;conversionController?.abort();PDFOCR.stop();if($('#convert-message'))$('#convert-message').textContent='正在保存已完成页面…';}
  async function ocrPage(index){
    if(conversion)return;conversion=true;conversionController=new AbortController();const source=active,button=$('#pdf-page-ocr');button.disabled=true;button.textContent='正在识别…';
    try{const text=await PDFOCR.recognize(await pdfDoc.getPage(index+1),{language:'chi_sim',quality:'fast',signal:conversionController.signal,onProgress:p=>button.textContent=p.status+' '+Math.round((p.progress||0)*100)+'%'});if(!text)throw Error('未识别到文字。小字或模糊扫描件可在「转换／导出」选择清晰模式。');source.pdfText=source.pdfText||{};source.pdfOCR=source.pdfOCR||{};source.pdfText[index]=text;source.pdfOCR[index]={language:'chi_sim',quality:'fast',at:new Date().toISOString()};await persistPDFCache(source);if(active?.id===source.id)await display(index,{textMode:true});toast('识别结果已保存，以后无需重复识别');}
    finally{conversion=false;conversionController=null;PDFOCR.releaseLater();if($('#pdf-page-ocr')){$('#pdf-page-ocr').disabled=false;$('#pdf-page-ocr').textContent='识别本页文字';}}
  }
  function openConvert(){
    if(!active||conversion)return;const pdf=active.format==='pdf';
    $('#convert-message').textContent=pdf?'有文字的页面直接提取；扫描页按需识别。已完成的页面自动保存，取消后也能续转。':'导出阅读文字或重新排版为 EPUB，原文件保留。';
    $('#convert-ocr-label').hidden=!pdf;$('#convert-ocr-options').hidden=!pdf;$('#convert-range').hidden=!pdf;
    $('#convert-first').value=1;$('#convert-last').value=active.pageCount;$('#convert-cancel').hidden=true;$('#convert-start').disabled=false;$('#convert-progress').value=0;$('#convert-progress-label').textContent='';$('#ebook-convert-dialog').showModal();
  }
  async function convert(){
    if(!active||conversion)return;const source=active,doc=pdfDoc;conversion=true;cancelConversion=false;conversionController=new AbortController();const signal=conversionController.signal;
    $('#convert-start').disabled=true;$('#convert-cancel').hidden=false;const message=s=>$('#convert-message').textContent=s,output=$('#convert-format').value;
    const inputs=[...$('#ebook-convert-dialog').querySelectorAll('input,select')];inputs.forEach(el=>el.disabled=true);
    let lastPaint=0;
    try{let sections=[],summary='';
      if(source.format==='pdf'){
        const first=Number($('#convert-first').value),last=Number($('#convert-last').value);if(!Number.isInteger(first)||!Number.isInteger(last)||first<1||last>source.pageCount||first>last)throw Error('请输入有效起止页码。');
        const language=$('#convert-language').value,quality=$('#convert-quality').value,allowOCR=$('#convert-ocr').checked;
        source.pdfText=source.pdfText||{};source.pdfOCR=source.pdfOCR||{};
        const result=await PDFConversion.run({first:first-1,last:last-1,signal,concurrency:allowOCR?PDFConversion.concurrency():4,
          getCached:i=>$('#convert-retry').checked?undefined:source.pdfText[i],
          getText:async i=>{const page=await doc.getPage(i+1),content=await page.getTextContent();return content.items.map(x=>x.str+(x.hasEOL?'\n':' ')).join('').trim();},
          recognize:allowOCR?async(i,slot,signal,onProgress)=>PDFOCR.recognize(await doc.getPage(i+1),{language,quality,slot,signal,onProgress}):null,
          setCached:(i,entry)=>{source.pdfText[i]=entry.text;if(entry.kind==='ocr')source.pdfOCR[i]={language,quality,at:new Date().toISOString()};},
          persist:()=>persistPDFCache(source),
          onProgress:p=>{const now=Date.now();if(now-lastPaint<120&&p.completed!==p.total)return;lastPaint=now;$('#convert-progress').value=p.percent;$('#convert-progress-label').textContent='已完成 '+p.completed+' / '+p.total+' 页 · '+p.percent+'%';const eta=p.secondsRemaining===null?'正在准备':p.secondsRemaining<60?'约剩 '+p.secondsRemaining+' 秒':'约剩 '+Math.ceil(p.secondsRemaining/60)+' 分钟';message(p.status+' · 第 '+(p.index+1)+' 页'+(Number.isFinite(p.recognitionProgress)?' '+Math.round(p.recognitionProgress*100)+'%':'')+'\n'+eta+' · 复用 '+p.cached+' 页 · 文字提取 '+p.native+' 页 · 扫描识别 '+p.ocr+' 页');}
        });
        sections=result.sections;summary='（复用 '+result.cached+' 页，直接提取 '+result.native+' 页，识别 '+result.ocr+' 页）'+(result.missing?'\n有 '+result.missing+' 页未识别到文字，已在输出中标记，请核对原页。':'');
      }else if(source.format==='epub')sections=await EbookFormats.extractEPUB(source.file,message);else sections=source.sections;
      PDFConversion.check(signal);message('正在生成下载文件…');const blob=output==='epub'?await EbookFormats.makeEPUB(fileTitle(source),source.author,sections):new Blob([sections.map(s=>s.title+'\n\n'+s.text).join('\n\n')],{type:'text/plain;charset=utf-8'});
      PDFConversion.check(signal);download(blob,fileTitle(source)+'.'+output);$('#convert-progress').value=100;$('#convert-progress-label').textContent='完成 · 100%';message('转换完成，文件已下载。'+summary);
    }catch(e){message(e.name==='AbortError'?'已停止。完成页面已保存；再次转换会自动跳过已完成页面。':e.message);if(e.name!=='AbortError')fail(e);}
    finally{conversion=false;conversionController=null;PDFOCR.releaseLater();inputs.forEach(el=>el.disabled=false);$('#convert-start').disabled=false;$('#convert-cancel').hidden=true;}
  }
  async function backup(){
    const records=await ReaderDB.all('ebooks');if(!records.length){toast('书库还是空的');return;}await EbookFormats.epub();const zip=new JSZip();const manifest={format:'qingye-library',version:1,exportedAt:new Date().toISOString(),ebooks:records.map(e=>{const {file,...rest}=e;return rest;}),books:books.filter(b=>records.some(e=>e.bookId===b.id)),notes:await ReaderDB.all('notes'),logs:await ReaderDB.all('logs')};zip.file('manifest.json',JSON.stringify(manifest));for(const e of records)zip.file('files/'+e.id,e.file);download(await zip.generateAsync({type:'blob',compression:'STORE'}),'青页-电子书与笔记备份-'+stamp()+'.zip');toast('书库、文件、进度和笔记已导出');
  }
  async function restore(file){
    if(file.size>500*1024*1024)throw Error('备份超过 500 MB，请分批备份和恢复。');await EbookFormats.epub();const z=await JSZip.loadAsync(await file.arrayBuffer()),mf=z.file('manifest.json');if(!mf)throw Error('这不是青页电子书备份。');const m=JSON.parse(await mf.async('string'));if(m.format!=='qingye-library'||m.version!==1||!Array.isArray(m.ebooks)||!Array.isArray(m.notes)||!Array.isArray(m.books))throw Error('备份格式不正确。');let count=0;
    for(const old of m.ebooks){if((await ReaderDB.all('ebooks')).some(e=>e.hash===old.hash))continue;const data=z.file('files/'+old.id);if(!data)throw Error('备份缺少电子书原文件。');const id=crypto.randomUUID(),record={...old,id,file:await data.async('blob')};await ReaderDB.put('ebooks',record);try{const b=m.books.find(b=>b.id===old.bookId);record.bookId=connectRecord({...record,title:b?.title||record.title,author:b?.author||record.author},'');const newBook=books.find(b=>b.id===record.bookId);if(b){const updated={...b,id:newBook.id,ebookId:id};const next=books.map(x=>x.id===newBook.id?updated:x);localStorage.setItem(KEY,JSON.stringify(next));books=next;}await ReaderDB.put('ebooks',record);for(const n of m.notes.filter(n=>n.ebookId===old.id))await ReaderDB.put('notes',{...n,ebookId:id,id:crypto.randomUUID()});for(const l of (m.logs||[]).filter(l=>l.ebookId===old.id))await ReaderDB.put('logs',{...l,ebookId:id,bookId:record.bookId,id:id+':'+l.date});count++;}catch(e){await ReaderDB.erase(id);throw e;}}
    return count;
  }
  function install(){
    ReadingCompanion.install();
    const container=document.createElement('div');container.innerHTML=`<dialog id="ebook-import-dialog"><form method="dialog" class="dialog-head"><h2>导入电子书</h2><button class="quiet">关闭 ✕</button></form><label>选择文件<input id="ebook-import-file" type="file" accept="${supported}" multiple></label><label>关联书单记录（单本导入时）<select id="ebook-associate"></select></label><p class="hint">支持 EPUB、PDF、TXT、DOCX、FB2、HTML、MD。MOBI／AZW3 请先用 Calibre 转成 EPUB；有 DRM 或密码的书需要先合法解除保护。</p><p id="ebook-import-message" role="status"></p><button class="primary" id="ebook-import-start">开始导入</button></dialog><dialog id="ebook-note-dialog"><form method="dialog" class="dialog-head"><h2>划线与笔记</h2><button class="quiet">关闭 ✕</button></form><blockquote id="note-quote"></blockquote><label>此刻的想法<textarea id="note-content" rows="5" placeholder="可留空，只保存划线"></textarea></label><div class="dialog-actions"><button id="note-delete" class="quiet danger">删除这条笔记</button><button id="note-save" class="primary">保存</button></div></dialog><dialog id="ebook-convert-dialog"><form method="dialog" class="dialog-head"><h2>转换与导出</h2><button class="quiet" id="convert-close">关闭 ✕</button></form><label>输出格式<select id="convert-format"><option value="txt">TXT 纯文字</option><option value="epub">EPUB 可调字号电子书</option></select></label><div class="form-row" id="convert-range"><label>起始页<input id="convert-first" type="number" min="1"></label><label>结束页<input id="convert-last" type="number" min="1"></label></div><label id="convert-ocr-label"><input id="convert-ocr" type="checkbox" checked> 对扫描页进行中英文 OCR（大文件建议分段转换）</label><div id="convert-ocr-options" class="form-row"><label>识别语言<select id="convert-language"><option value="chi_sim">简体中文</option><option value="eng">英文（更轻量）</option><option value="chi_sim+eng">中英混合</option></select></label><label>扫描识别模式<select id="convert-quality"><option value="fast">快速 · 清晰的普通书页</option><option value="clear">清晰 · 小字／模糊扫描</option></select></label></div><label><input type="checkbox" id="convert-retry" style="width:auto"> 重新处理已有结果（切换清晰模式时可选）</label><progress id="convert-progress" max="100" value="0" aria-label="转换进度"></progress><p id="convert-progress-label" class="muted" aria-live="polite"></p><p id="convert-message" role="status"></p><div class="dialog-actions"><button id="convert-cancel" class="quiet" hidden>取消转换</button><button id="convert-start" class="primary">开始转换并下载</button></div></dialog>`;document.body.append(container);
    $('#ebook-import-start').onclick=()=>{const files=[...$('#ebook-import-file').files];if(!files.length){toast('先选择电子书文件');return;}importSelected(files);};
    $('#note-save').onclick=()=>saveNote().catch(fail);$('#note-delete').onclick=async()=>{if(!selected?.id||!confirm('删除这条划线和笔记？'))return;try{const n=selected;await ReaderDB.remove('notes',n.id);notes=await ReaderDB.notes(active.id);if(n.type==='epub')rendition.annotations.remove(n.cfi,'highlight');else if(n.type!=='free')await display(active.state.index);$('#ebook-note-dialog').close();drawNotes();}catch(e){fail(e);}};
    $('#convert-start').onclick=convert;$('#convert-cancel').onclick=cancelConvert;
    $('#ebook-convert-dialog').addEventListener('cancel',e=>{if(conversion){e.preventDefault();cancelConvert();}});$('#convert-close').onclick=e=>{if(conversion){e.preventDefault();cancelConversion=true;toast('已停止识别，正在保存已完成页面');}};
    document.addEventListener('pointerdown',()=>interaction=Date.now(),{passive:true});document.addEventListener('keydown',()=>interaction=Date.now());document.addEventListener('visibilitychange',tick);window.addEventListener('pagehide',()=>{tick();flushState().catch(()=>{});});
    document.addEventListener('click',async e=>{const target=e.target.closest('[data-ebook-open]');if(target)location.hash='#reader/'+target.dataset.ebookOpen;});
  }
  function bindShelf(){document.querySelectorAll('[data-ebook-open]').forEach(el=>el.onclick=()=>location.hash='#reader/'+el.dataset.ebookOpen);}
  async function mount(route){try{if(route==='library')await library();else await open(decodeURIComponent(route.slice(7)));}catch(e){fail(e);}}
  function readingDays(){try{const days=JSON.parse(localStorage.getItem('qingye-reading-days-v1')||'[]');return Array.isArray(days)?days.filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)):[];}catch{return [];}}
  return {context:readerContext,refreshAnnotations,jumpToAnnotation,clearPassageSelection,install,mount,dispose,bindShelf,backup,importSelected,display,captureSelection,openNote,saveNote,convert,library,readingDays};
})();
