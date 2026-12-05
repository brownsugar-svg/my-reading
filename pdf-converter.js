/* Bounded parallel conversion, durable page caching and local OCR. */
const PDFConversion = (() => {
  const cancelled=()=>new DOMException('转换已停止，完成的页面已保留，下次会接着处理。','AbortError');
  function check(signal){if(signal?.aborted)throw cancelled();}
  async function run({first,last,signal,concurrency=2,getCached,getText,recognize,setCached,persist,onProgress=()=>{}}){
    const total=last-first+1,sections=new Array(total),start=Date.now();let next=first,completed=0,cached=0,ocr=0,native=0,missing=0,lastSaved=0;
    let saveQueue=Promise.resolve(),failure;
    const save=()=>saveQueue=saveQueue.then(()=>persist?.());
    const report=(index,status,recognitionProgress)=>onProgress({index,status,completed,total,cached,ocr,native,missing,percent:Math.round(completed/total*100),secondsRemaining:completed?Math.round((Date.now()-start)/1000/completed*(total-completed)):null,recognitionProgress});
    async function task(slot){while(!failure){check(signal);const index=next++;if(index>last)return;try{
      let entry=getCached(index),text=typeof entry==='string'?entry:entry?.text;
      if(typeof text==='string'&&text.trim()){cached++;report(index,'使用已保存结果');}
      else {report(index,'提取原文');text=await getText(index,signal);check(signal);
        if(text.trim()){native++;setCached(index,{text,kind:'native'});}
        else if(recognize){report(index,'识别扫描页');text=await recognize(index,slot,signal,p=>report(index,p.status||'识别中',p.progress));check(signal);ocr++;if(text.trim())setCached(index,{text,kind:'ocr'});else missing++;}
        else {missing++;text='';}
      }
      check(signal);sections[index-first]={title:`第 ${index+1} 页`,text:text.trim()||'［本页未提取或识别到文字，请查看 PDF 原页。］'};completed++;report(index,'页面完成');
      if(completed-lastSaved>=3){lastSaved=completed;await save();}
    }catch(e){failure=e;throw e;}}}
    try{const results=await Promise.allSettled(Array.from({length:Math.max(1,Math.min(concurrency,total,4))},(_,i)=>task(i)));const rejected=results.find(r=>r.status==='rejected');if(rejected)throw rejected.reason;check(signal);return {sections,completed,total,cached,ocr,native,missing,elapsedMs:Date.now()-start};}
    finally{await saveQueue;await persist?.();}
  }
  function renderScale(width,height,quality='fast'){const target=quality==='clear'?2600:1600,limit=quality==='clear'?2.8:1.6;return Math.min(limit,target/Math.max(width,height));}
  function concurrency(){return (navigator.hardwareConcurrency||2)>=6&&(navigator.deviceMemory||4)>=4&&!matchMedia('(max-width: 700px)').matches?2:1;}
  return {run,check,cancelled,renderScale,concurrency};
})();

const PDFOCR = (() => {
  const pool=new Map();let idleTimer;
  function withAbort(promise,signal){if(!signal)return promise;PDFConversion.check(signal);return new Promise((resolve,reject)=>{const abort=()=>reject(PDFConversion.cancelled());signal.addEventListener('abort',abort,{once:true});Promise.resolve(promise).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));});}
  async function getWorker(language,slot,signal,onProgress){
    clearTimeout(idleTimer);const key=language+':'+slot;let item=pool.get(key);
    if(!item){item={onProgress};pool.set(key,item);item.promise=(async()=>{await EbookFormats.script('vendor/reader/ocr/tesseract.min.js');PDFConversion.check(signal);const w=await Tesseract.createWorker(language,1,{workerPath:new URL('vendor/reader/ocr/worker.min.js',location.href).href,corePath:new URL('vendor/reader/ocr/core/tesseract-core-lstm.wasm.js',location.href).href,langPath:new URL('vendor/reader/ocr/lang/',location.href).href,logger:m=>item.onProgress?.({status:m.status==='recognizing text'?'识别扫描页':'准备文字识别',progress:m.progress})});if(signal?.aborted||pool.get(key)!==item){await w.terminate();throw PDFConversion.cancelled();}item.worker=w;return w;})().catch(e=>{if(pool.get(key)===item)pool.delete(key);throw e;});}
    item.onProgress=onProgress;return withAbort(item.promise,signal);
  }
  async function recognize(page,{language='chi_sim',quality='fast',slot=0,signal,onProgress=()=>{}}={}){
    PDFConversion.check(signal);const base=page.getViewport({scale:1}),viewport=page.getViewport({scale:PDFConversion.renderScale(base.width,base.height,quality)}),canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    const render=page.render({canvasContext:canvas.getContext('2d',{willReadFrequently:true}),viewport});const abort=()=>render.cancel();signal?.addEventListener('abort',abort,{once:true});
    try{await withAbort(render.promise,signal);PDFConversion.check(signal);const worker=await getWorker(language,slot,signal,onProgress);return (await withAbort(worker.recognize(canvas),signal)).data.text.trim();}
    finally{signal?.removeEventListener('abort',abort);canvas.width=1;canvas.height=1;}
  }
  function stop(){clearTimeout(idleTimer);const items=[...pool.values()];pool.clear();for(const item of items){if(item.worker)item.worker.terminate().catch(()=>{});else item.promise?.then(w=>w.terminate()).catch(()=>{});}}
  function releaseLater(){clearTimeout(idleTimer);idleTimer=setTimeout(stop,60000);}
  return {recognize,stop,releaseLater};
})();
