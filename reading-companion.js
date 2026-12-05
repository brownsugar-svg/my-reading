/* Passage-linked private annotations and explicit external discussion links. */
const ReadingCompanion = (() => {
  const $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let draft=null,context=null,collectionMode='annotations',collectionToken=0,filterBook='',filterText='',collectionBook='';
  const tones={green:'青绿',amber:'暖黄',blue:'雾蓝'};
  const messages=n=>Array.isArray(n.replies)?n.replies:(n.note?.trim()?[{id:'legacy-'+n.id,text:n.note,createdAt:n.createdAt||new Date().toISOString(),kind:'thought'}]:[]);
  function buildPrompt({title='',author='',location='',quote='',question='',intent='plot',spoilerFree=true}){
    const intents={plot:'请陪我讨论这一段剧情：人物做了什么、动机可能是什么，以及这段与已知信息的联系。',character:'请分析这一段里人物的心理、关系与行为动机，指出哪些是原文依据、哪些是推测。',writing:'请结合这段原文讨论叙述视角、措辞、意象和表达效果。',background:'请检索并解释理解这段文字需要的时代背景、典故或知识；区分可靠资料与推测，并给出来源。'};
    return ['我正在阅读《'+title+'》'+(author?'，作者是'+author:'')+'。',location?'阅读位置：'+location:'',spoilerFree?'请避免透露后续剧情，只依据我给出的片段讨论。不确定的信息请明确说明，不要编造书中内容。':'我允许讨论全书，但请区分原文信息与推测。','选中的原文：',quote||'（我暂未选择原文）','我的问题：',question.trim()||intents[intent]||intents.plot].filter(Boolean).join('\n\n');
  }
  function chatURL(prompt){const url=new URL('https://chatgpt.com/');url.searchParams.set('q',prompt);return url.href.length<=12000?url.href:'https://chatgpt.com/';}
  function searchURL(text){const url=new URL('https://www.bing.com/search');url.searchParams.set('q',text);return url.href;}
  function currentContext(){return EbookReader.context();}
  function locationLabel(n){return (n.type==='epub'?'第 '+(n.index+1)+' 章':n.type==='free'?'随手记':'第 '+(n.index+1)+' '+(context?.format==='pdf'?'页':'节'));}
  async function resolve(note,ctx){
    if(note.id)return {...note};
    const all=await ReaderDB.notes(ctx.ebookId);
    const existing=all.find(n=>note.quote&&n.type===note.type&&n.index===note.index&&n.quote===note.quote&&(note.type==='epub'?n.cfi===note.cfi:note.type==='pdf'?JSON.stringify(n.rects)===JSON.stringify(note.rects):n.start===note.start&&n.end===note.end));
    return existing?{...existing}:{...note,id:crypto.randomUUID(),ebookId:ctx.ebookId,createdAt:new Date().toISOString(),style:'underline',color:'green',replies:[],note:''};
  }
  function hideToolbar(){const bar=$('#passage-toolbar');if(bar)bar.hidden=true;}
  function selection(note,rect){
    if(!note?.quote?.trim())return;draft={...note};context=currentContext();
    const bar=$('#passage-toolbar');if(!bar||!context?.ebookId)return;bar.hidden=false;
    const width=Math.min(360,innerWidth-24),left=Math.max(12,Math.min(innerWidth-width-12,(rect?.left??innerWidth/2)+(rect?.width||0)/2-width/2));
    const top=rect?.top>135?rect.top-56:Math.min(innerHeight-90,(rect?.bottom||110)+12);
    bar.style.width=width+'px';bar.style.left=left+'px';bar.style.top=Math.max(78,top)+'px';
  }
  async function persist(note){await ReaderDB.put('notes',note);await EbookReader.refreshAnnotations(note);return note;}
  async function quickMark(){
    if(!draft||!context)return;const note=await resolve(draft,context);note.style='underline';await persist(note);draft=note;hideToolbar();EbookReader.clearPassageSelection();toast('已划线，点击原文可写想法');
  }
  async function openThread(note,ctx){
    hideToolbar();context=ctx||currentContext();if(!context?.ebookId)return;
    draft=await resolve(note,context);$('#annotation-book').textContent=context.title;$('#annotation-place').textContent=locationLabel(draft);$('#annotation-quote').textContent=draft.quote||'不依附原文的随手记';$('#annotation-reply').value='';drawThread();$('#annotation-thread').showModal();
  }
  function drawThread(){
    const replies=messages(draft);$('#annotation-count').textContent=replies.length+' 条想法';
    $('#annotation-style').value=draft.style||'underline';$('#annotation-delete').hidden=!draft.id||!draft.createdAt;
    document.querySelectorAll('[data-annotation-color]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.annotationColor===(draft.color||'green')));
    $('#annotation-quote').dataset.color=draft.color||'green';
    $('#annotation-messages').innerHTML=replies.length?replies.map(m=>`<article class="annotation-message"><div class="annotation-message-meta"><span class="annotation-avatar">我</span><strong>${m.kind==='question'?'带去 ChatGPT 的问题':'我的想法'}</strong><time>${esc(new Date(m.createdAt).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}))}</time></div><p>${esc(m.text)}</p><button class="quiet" data-remove-reply="${esc(m.id)}" aria-label="删除这条想法">删除</button></article>`).join(''):'<div class="annotation-empty"><span>“</span><p>这一段，让你想到了什么？</p><small>留下自己的理解、疑问，或一瞬间的共鸣。</small></div>';
    document.querySelectorAll('[data-remove-reply]').forEach(el=>el.onclick=async()=>{if(!confirm('删除这条想法？原文划线会保留。'))return;try{const list=messages(draft).filter(m=>m.id!==el.dataset.removeReply);draft={...draft,replies:list,note:list.map(m=>m.text).join('\n\n')};await persist(draft);drawThread();}catch(e){toast(e.message);}});
  }
  async function saveReply(){
    const text=$('#annotation-reply').value.trim();if(!text){toast('写一点想法再发表吧');return;}
    const list=[...messages(draft),{id:crypto.randomUUID(),text,createdAt:new Date().toISOString(),kind:'thought'}];
    draft={...draft,replies:list,note:list.map(m=>m.text).join('\n\n'),style:$('#annotation-style').value};await persist(draft);$('#annotation-reply').value='';drawThread();toast('想法已留在这段原文旁');
  }
  async function saveMark(){draft={...draft,style:$('#annotation-style').value};await persist(draft);drawThread();toast('划线已保存');}
  function openDiscussion(note=draft,ctx=context){
    if(!ctx?.ebookId||!note?.quote){toast('先选择一段原文，或打开一条划线');return;}
    draft={...note};context=ctx;hideToolbar();$('#discussion-book').textContent='《'+ctx.title+'》 · '+locationLabel(draft);$('#discussion-quote').textContent=note.quote;$('#discussion-question').value='';$('#discussion-intent').value='plot';$('#discussion-no-spoiler').checked=true;updateDiscussion();$('#reading-discussion').showModal();
  }
  function updateDiscussion(){
    const prompt=buildPrompt({...context,location:locationLabel(draft),quote:draft.quote,question:$('#discussion-question').value,intent:$('#discussion-intent').value,spoilerFree:$('#discussion-no-spoiler').checked});
    $('#discussion-prompt').value=prompt;const url=chatURL(prompt);$('#discussion-open').href=url;
    $('#discussion-transfer-tip').textContent=url==='https://chatgpt.com/'?'片段较长：先复制完整问题，打开 ChatGPT 后粘贴。':'会在新标签页打开 ChatGPT；如果没有自动带入，复制下方问题后粘贴即可。';
    const query=($('#discussion-question').value.trim()||draft.quote.slice(0,160))+' '+context.title;$('#discussion-search').href=searchURL(query);
  }
  async function copyPrompt(){const text=$('#discussion-prompt').value;try{await navigator.clipboard.writeText(text);toast('已复制原文和问题，可以粘贴到 ChatGPT');return true;}catch{const field=$('#discussion-prompt');$('#discussion-preview').open=true;field.focus();field.select();toast('请按 Ctrl+C，或长按选中内容复制');return false;}}
  async function rememberQuestion(){
    const text=$('#discussion-question').value.trim()||$('#discussion-intent').selectedOptions[0].textContent;
    const note=await resolve(draft,context),replies=[...messages(note),{id:crypto.randomUUID(),text,createdAt:new Date().toISOString(),kind:'question'}];
    draft={...note,replies,note:replies.map(m=>m.text).join('\n\n')};await persist(draft);
    if($('#annotation-thread').open)drawThread();
  }
  function renderNotes(notes){
    context=currentContext()||context;
    const body=notes.length?[...notes].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).map(n=>`<article class="margin-note" data-color="${esc(n.color||'green')}"><button class="margin-location" data-margin-jump="${esc(n.id)}">${esc(locationLabel(n))} ↗</button>${n.quote?`<button class="margin-quote" data-margin-open="${esc(n.id)}">${esc(n.quote)}</button>`:''}${n.note?`<p>${esc(messages(n).at(-1)?.text||n.note)}</p>`:''}<button class="margin-count" data-margin-open="${esc(n.id)}">${messages(n).length?messages(n).length+' 条想法':'写下想法'} →</button></article>`).join(''):'<div class="annotation-sidebar-empty"><span>“</span><p>划下一句，<br>留住此刻的想法。</p><small>选中文字即可开始。</small></div>';
    const root=$('#ebook-notes-list');if(root){root.innerHTML=body;document.querySelectorAll('[data-margin-open]').forEach(el=>el.onclick=()=>openThread(notes.find(n=>n.id===el.dataset.marginOpen)));document.querySelectorAll('[data-margin-jump]').forEach(el=>el.onclick=()=>EbookReader.jumpToAnnotation(notes.find(n=>n.id===el.dataset.marginJump)));}
  }
  function readerReady(){hideToolbar();const shell=$('.ebook-reader-shell');shell?.classList.add('notes-closed');const toggle=$('#reader-notes-toggle');toggle?.setAttribute('aria-expanded','false');
    const focus=$('#reader-focus');if(focus)focus.onclick=()=>{shell.classList.toggle('reader-focus');focus.setAttribute('aria-pressed',shell.classList.contains('reader-focus'));};
    $('#ebook-stage')?.addEventListener('scroll',hideToolbar,{passive:true});
  }
  function reviewsPage(legacy){
    const tabs=`<div class="review-mode-tabs" role="group" aria-label="书评类型"><button data-review-mode="annotations" class="${collectionMode==='annotations'?'active':''}">划线与想法</button><button data-review-mode="whole" class="${collectionMode==='whole'?'active':''}">整本书评</button></div>`;
    if(collectionMode==='whole'){const html=legacy(),index=html.indexOf('</section>')+10;return html.slice(0,index)+tabs+html.slice(index);}
    return heading('IN THE MARGINS','把想法，留在字里行间。','每一处划线，都是你和一本书的对话。')+tabs+`<div class="annotation-collection-tools"><input id="annotation-search" type="search" aria-label="搜索划线和想法" placeholder="搜索原文、想法、书名…" value="${esc(filterText)}"><select id="annotation-book-filter" aria-label="按书籍筛选"><option value="">全部书籍</option></select></div><div id="annotation-collection-list"><p class="empty">正在翻开你的划线…</p></div>`;
  }
  function groupAnnotations(notes,ebooks){
    const byId=new Map(ebooks.map(e=>[e.id,e])),groups=new Map();
    for(const note of notes){
      const ebook=byId.get(note.ebookId),book=books.find(b=>b.id===ebook?.bookId)||ebook||{title:'未关联书籍',author:''};
      const key=ebook?.bookId?'book:'+ebook.bookId:'ebook:'+note.ebookId;
      if(!groups.has(key))groups.set(key,{key,book,notes:[],latest:''});
      const group=groups.get(key);group.notes.push(note);group.latest=[group.latest,note.updatedAt||note.createdAt||''].sort().at(-1);
    }
    return [...groups.values()].sort((a,b)=>b.latest.localeCompare(a.latest));
  }
  async function bindCollection(){
    document.querySelectorAll('[data-review-mode]').forEach(el=>el.onclick=()=>{collectionMode=el.dataset.reviewMode;render();});
    if(!$('#annotation-collection-list'))return;const token=++collectionToken;
    try{const all=await ReaderDB.all('notes'),ebooks=await ReaderDB.all('ebooks');if(token!==collectionToken||!$('#annotation-collection-list'))return;
      const byId=new Map(ebooks.map(e=>[e.id,e])),groups=groupAnnotations(all,ebooks);
      if(collectionBook&&!groups.some(g=>g.key===collectionBook))collectionBook='';
      if(filterBook&&!groups.some(g=>g.key===filterBook))filterBook='';
      $('#annotation-book-filter').innerHTML='<option value="">全部书籍</option>'+groups.map(g=>`<option value="${esc(g.key)}" ${filterBook===g.key?'selected':''}>${esc(g.book.title)}</option>`).join('');
      const draw=()=>{
        const q=filterText.toLowerCase().trim(),matches=(n,g)=>[n.quote,n.note,...messages(n).map(m=>m.text),g.book.title,g.book.author].join(' ').toLowerCase().includes(q);
        const visible=groups.filter(g=>!filterBook||g.key===filterBook).map(g=>({...g,matched:g.notes.filter(n=>matches(n,g))})).filter(g=>g.matched.length);
        const selected=groups.find(g=>g.key===collectionBook);
        const entries=selected?selected.notes.filter(n=>matches(n,selected)).sort((a,b)=>(b.createdAt||'').localeCompare(a.createdAt||'')):[];
        const empty=all.length?'<p class="empty">没有找到匹配的划线或想法。</p>':'<section class="annotation-collection-empty"><span>“</span><h2>读到心动处，留下一笔。</h2><p>在电子书中选中文字，即可划线、写想法或发起讨论。</p><a class="primary" href="#library">去电子书库 →</a></section>';
        const bookHeader=(g,i)=>`<div class="annotation-card-book">${cover(g.book,i)}<div><h2>${esc(g.book.title)}</h2><p>${esc(g.book.author||'作者未填写')}</p><small>${g.notes.length} 条划线 · ${g.notes.reduce((sum,n)=>sum+messages(n).length,0)} 条想法</small></div></div>`;
        $('#annotation-collection-list').innerHTML=selected?
          `<button class="quiet annotation-back" id="annotation-back">← 返回全部书籍</button><div class="annotation-book-heading">${bookHeader(selected,0)}</div><p class="annotation-result-count">${entries.length} 条记录 · 仅你可见</p><div class="annotation-entry-list">${entries.length?entries.map(n=>`<article class="annotation-collection-card" data-color="${esc(n.color||'green')}"><p class="annotation-result-count">${esc(locationLabel(n))} · ${esc((n.createdAt||'').slice(0,10))}</p>${n.quote?`<button class="annotation-card-quote" data-collection-note="${esc(n.id)}">${esc(n.quote)}</button>`:''}${n.note||messages(n).length?`<p class="annotation-card-thought">${esc(messages(n).at(-1)?.text||n.note)}</p>`:''}<div class="annotation-card-actions"><button class="quiet" data-collection-note="${esc(n.id)}">${messages(n).length?messages(n).length+' 条想法':'写想法'} ↗</button>${byId.has(n.ebookId)?`<button class="quiet" data-collection-source="${esc(n.id)}">回到原文 →</button>`:''}</div></article>`).join(''):empty}</div>`:
          visible.length?`<p class="annotation-result-count">${visible.length} 本书 · 仅你可见</p><div class="annotation-collection-grid">${visible.map((g,i)=>`<button class="annotation-collection-card annotation-book-card" data-collection-book="${esc(g.key)}">${bookHeader(g,i)}<span class="annotation-book-open">查看划线与想法 →</span></button>`).join('')}</div>`:empty;
        $('#annotation-back')?.addEventListener('click',()=>{collectionBook='';draw();});
        document.querySelectorAll('[data-collection-book]').forEach(el=>el.onclick=()=>{collectionBook=el.dataset.collectionBook;draw();});
        document.querySelectorAll('[data-collection-note]').forEach(el=>el.onclick=()=>{const n=all.find(n=>n.id===el.dataset.collectionNote),e=byId.get(n.ebookId),b=groups.find(g=>g.notes.some(note=>note.id===n.id)).book;openThread(n,{ebookId:n.ebookId,title:b.title,author:b.author||'',format:e?.format||'txt'});});
        document.querySelectorAll('[data-collection-source]').forEach(el=>el.onclick=()=>{const n=all.find(n=>n.id===el.dataset.collectionSource);EbookReader.pendingAnnotation=n;location.hash='#reader/'+n.ebookId;});
      };
      $('#annotation-search').oninput=e=>{filterText=e.target.value;draw();};$('#annotation-book-filter').onchange=e=>{filterBook=e.target.value;collectionBook='';draw();};draw();
    }catch(e){if($('#annotation-collection-list'))$('#annotation-collection-list').innerHTML='<div class="empty">本地批注暂时无法打开，请允许网站保存数据后重试。</div>';}
  }
  function install(){
    const root=document.createElement('div');root.innerHTML=`<div id="passage-toolbar" role="toolbar" aria-label="选中文字操作" hidden><button id="passage-underline"><span>〰</span> 划线</button><button id="passage-thought"><span>✎</span> 想法</button><button id="passage-gpt"><span>✧</span> 问 GPT</button><a id="passage-search" href="https://www.bing.com/" target="_blank" rel="noopener noreferrer"><span>⌕</span> 搜索</a></div><dialog id="annotation-thread" class="annotation-drawer" aria-labelledby="annotation-heading"><form method="dialog" class="annotation-drawer-top"><div><span class="eyebrow">IN THE MARGINS</span><h2 id="annotation-heading">这一段，我想说</h2></div><button class="quiet" aria-label="关闭段落想法">✕</button></form><div class="annotation-source"><strong id="annotation-book"></strong><span id="annotation-place"></span></div><blockquote id="annotation-quote"></blockquote><div class="annotation-mark-options"><div aria-label="划线颜色">${Object.entries(tones).map(([v,t])=>`<button data-annotation-color="${v}" aria-label="${t}" aria-pressed="false" style="--swatch:${v==='green'?'#9ebf80':v==='amber'?'#d6bb79':'#91afc2'}"></button>`).join('')}</div><select id="annotation-style" aria-label="划线样式"><option value="underline">下划线</option><option value="highlight">荧光高亮</option></select><button class="quiet" id="annotation-save-mark">保存划线</button></div><div class="annotation-thread-label"><h3>想法</h3><span id="annotation-count"></span></div><div id="annotation-messages"></div><div class="annotation-compose"><label class="sr-only" for="annotation-reply">我的段落想法</label><textarea id="annotation-reply" rows="3" placeholder="关于这一段，我的理解是…"></textarea><div><button class="quiet" id="annotation-discuss">✧ 和 ChatGPT 聊聊</button><button class="primary" id="annotation-post">发表想法</button></div></div><div class="annotation-drawer-bottom"><button class="quiet" id="annotation-source-jump">回到原文 ↗</button><button class="quiet danger" id="annotation-delete">删除整条划线</button></div></dialog><dialog id="reading-discussion" aria-labelledby="discussion-heading"><form method="dialog" class="discussion-top"><div><span class="eyebrow">A READING COMPANION</span><h2 id="discussion-heading">聊聊刚读到的这一段</h2></div><button class="quiet" aria-label="关闭阅读讨论">✕</button></form><p id="discussion-book" class="muted"></p><blockquote id="discussion-quote"></blockquote><div class="discussion-controls"><label>想聊什么<select id="discussion-intent"><option value="plot">剧情与伏笔</option><option value="character">人物与动机</option><option value="writing">写法与意象</option><option value="background">搜索背景与典故</option></select></label><label class="spoiler-toggle"><input type="checkbox" id="discussion-no-spoiler" checked> 避免后续剧透</label></div><label for="discussion-question">你的问题（选填）</label><textarea id="discussion-question" rows="3" placeholder="比如：他为什么在这里突然沉默？"></textarea><details id="discussion-preview"><summary>查看将带入的原文和问题</summary><textarea id="discussion-prompt" readonly rows="8" aria-label="完整讨论问题"></textarea></details><p id="discussion-transfer-tip" class="discussion-tip"></p><div class="discussion-actions"><button id="discussion-copy">复制原文和问题</button><a id="discussion-open" class="primary" target="_blank" rel="noopener noreferrer" href="https://chatgpt.com/">去 ChatGPT 讨论 ↗</a><a id="discussion-search" target="_blank" rel="noopener noreferrer" href="https://www.bing.com/">搜索背景 ↗</a></div><p class="discussion-footnote">这里只带入当前片段和问题，不上传整本电子书。ChatGPT 的回复在新标签页中查看。</p></dialog>`;document.body.append(root);
    $('#passage-toolbar').onmousedown=e=>e.preventDefault();$('#passage-underline').onclick=()=>quickMark().catch(e=>toast(e.message));$('#passage-thought').onclick=()=>openThread(draft,context);$('#passage-gpt').onclick=()=>openDiscussion();
    $('#passage-search').onclick=e=>{if(!draft?.quote){e.preventDefault();return;}e.currentTarget.href=searchURL((draft.quote.length>180?draft.quote.slice(0,180):draft.quote)+' '+context.title);hideToolbar();};
    $('#annotation-post').onclick=()=>saveReply().catch(e=>toast(e.message));$('#annotation-save-mark').onclick=()=>saveMark().catch(e=>toast(e.message));$('#annotation-style').onchange=e=>draft.style=e.target.value;
    document.querySelectorAll('[data-annotation-color]').forEach(el=>el.onclick=()=>{draft.color=el.dataset.annotationColor;drawThread();});
    $('#annotation-discuss').onclick=()=>openDiscussion();$('#annotation-source-jump').onclick=()=>{const note=draft;$('#annotation-thread').close();if(EbookReader.context()?.ebookId===note.ebookId)EbookReader.jumpToAnnotation(note);else{EbookReader.pendingAnnotation=note;location.hash='#reader/'+note.ebookId;}};
    $('#annotation-delete').onclick=async()=>{if(!confirm('删除这条划线及其全部想法？'))return;try{await ReaderDB.remove('notes',draft.id);await EbookReader.refreshAnnotations(null,draft);$('#annotation-thread').close();if((location.hash||'')==='#reviews')render();}catch(e){toast(e.message);}};
    $('#discussion-question').oninput=updateDiscussion;$('#discussion-intent').onchange=updateDiscussion;$('#discussion-no-spoiler').onchange=updateDiscussion;$('#discussion-copy').onclick=copyPrompt;
    $('#discussion-open').onclick=()=>{copyPrompt();rememberQuestion().catch(()=>{});};
    $('#annotation-thread').addEventListener('close',()=>{if(location.hash==='#reviews')render();});
    window.addEventListener('resize',hideToolbar);window.addEventListener('hashchange',hideToolbar);
  }
  return {install,selection,hideToolbar,openThread,renderNotes,readerReady,reviewsPage,bindCollection,groupAnnotations,buildPrompt,chatURL,searchURL,messages};
})();
