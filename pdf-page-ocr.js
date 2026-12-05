/* Current-page OCR only. Whole-PDF conversion has been removed. */
const PDFPageTools=(()=>{
  const cancelled=()=>new DOMException('当前操作已停止。','AbortError');
  function check(signal){if(signal?.aborted)throw cancelled();}
  function renderScale(width,height,quality='fast'){return Math.min(quality==='clear'?2.8:1.6,(quality==='clear'?2600:1600)/Math.max(width,height));}
  return {cancelled,check,renderScale};
})();
const PDFOCR = (() => {
  const pool=new Map();let idleTimer;
  function withAbort(promise,signal){if(!signal)return promise;PDFPageTools.check(signal);return new Promise((resolve,reject)=>{const abort=()=>reject(PDFPageTools.cancelled());signal.addEventListener('abort',abort,{once:true});Promise.resolve(promise).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));});}
  async function getWorker(language,slot,signal,onProgress){
    clearTimeout(idleTimer);const key=language+':'+slot;let item=pool.get(key);
    if(!item){item={onProgress};pool.set(key,item);item.promise=(async()=>{await EbookFormats.script('vendor/reader/ocr/tesseract.min.js');PDFPageTools.check(signal);const w=await Tesseract.createWorker(language,1,{workerPath:new URL('vendor/reader/ocr/worker.min.js',location.href).href,corePath:new URL('vendor/reader/ocr/core/tesseract-core-lstm.wasm.js',location.href).href,langPath:new URL('vendor/reader/ocr/lang/',location.href).href,logger:m=>item.onProgress?.({status:m.status==='recognizing text'?'识别扫描页':'准备文字识别',progress:m.progress})});if(signal?.aborted||pool.get(key)!==item){await w.terminate();throw PDFPageTools.cancelled();}item.worker=w;return w;})().catch(e=>{if(pool.get(key)===item)pool.delete(key);throw e;});}
    item.onProgress=onProgress;return withAbort(item.promise,signal);
  }
  async function recognize(page,{language='chi_sim',quality='fast',slot=0,signal,onProgress=()=>{}}={}){
    PDFPageTools.check(signal);const base=page.getViewport({scale:1}),viewport=page.getViewport({scale:PDFPageTools.renderScale(base.width,base.height,quality)}),canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    const render=page.render({canvasContext:canvas.getContext('2d',{willReadFrequently:true}),viewport});const abort=()=>render.cancel();signal?.addEventListener('abort',abort,{once:true});
    try{await withAbort(render.promise,signal);PDFPageTools.check(signal);const worker=await getWorker(language,slot,signal,onProgress);return (await withAbort(worker.recognize(canvas),signal)).data.text.trim();}
    finally{signal?.removeEventListener('abort',abort);canvas.width=1;canvas.height=1;}
  }
  function stop(){clearTimeout(idleTimer);const items=[...pool.values()];pool.clear();for(const item of items){if(item.worker)item.worker.terminate().catch(()=>{});else item.promise?.then(w=>w.terminate()).catch(()=>{});}}
  function releaseLater(){clearTimeout(idleTimer);idleTimer=setTimeout(stop,60000);}
  return {recognize,stop,releaseLater};
})();
