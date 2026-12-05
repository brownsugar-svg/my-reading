const assert=require('assert/strict'),fs=require('fs'),vm=require('vm'),path=require('path');
const root=path.resolve(__dirname,'..'),ctx={console,Date,DOMException,setTimeout,clearTimeout,navigator:{hardwareConcurrency:8,deviceMemory:8},matchMedia:()=>({matches:false})};vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(root,'pdf-converter.js'),'utf8')+'\nglobalThis.engine=PDFConversion;',ctx);const run=ctx.engine.run;
(async()=>{
 const cache={0:'already saved'},persisted=[];let calls=0,running=0,max=0;
 const result=await run({first:0,last:5,concurrency:2,getCached:i=>cache[i],getText:async i=>i===1?'native text':'',recognize:async i=>{calls++;max=Math.max(max,++running);await new Promise(r=>setTimeout(r,15));running--;return 'scan '+i;},setCached:(i,v)=>cache[i]=v.text,persist:async()=>persisted.push({...cache})});
 assert.equal(result.cached,1);assert.equal(result.native,1);assert.equal(result.ocr,4);assert.equal(max,2);assert.equal(result.sections[4].text,'scan 4');assert.ok(persisted.length>=2);
 const next=await run({first:0,last:5,getCached:i=>cache[i],getText:async()=>{throw Error('cached page re-extracted');},recognize:async()=>{throw Error('cached page recognized twice');},setCached:()=>{},persist:async()=>{}});assert.equal(next.cached,6);
 const controller=new AbortController(),resume={};let saved=false;
 await assert.rejects(run({first:0,last:5,signal:controller.signal,concurrency:1,getCached:i=>resume[i],getText:async i=>{if(i===2)controller.abort();return 'page '+i;},setCached:(i,v)=>resume[i]=v.text,persist:async()=>saved=true}),e=>e.name==='AbortError');assert.equal(saved,true);assert.equal(resume[1],'page 1');
 const noOCR=await run({first:0,last:0,getCached:()=>'',getText:async()=>'',setCached:()=>{},persist:async()=>{}});assert.equal(noOCR.missing,1);assert.ok(noOCR.sections[0].text.includes('原页'));
 const fast=ctx.engine.renderScale(612,792,'fast'),clear=ctx.engine.renderScale(612,792,'clear');assert.ok(fast<clear);assert.ok(612*fast*792*fast<612*2.2*792*2.2);
 console.log('PASS: ordered bounded concurrency; native text skips OCR; persistent cache reuse; cancellation saves completed pages; empty pages flagged; fast mode reduces rendered pixel count.');
})().catch(e=>{console.error(e);process.exitCode=1;});
