/* IndexedDB stores ebook files, highlights, reader state and daily sessions locally. */
const ReaderDB=(()=>{
 let connection;
 function open(){if(connection)return connection;connection=new Promise((resolve,reject)=>{const r=indexedDB.open('qingye-ebooks-v1',1);r.onupgradeneeded=()=>{const db=r.result;db.createObjectStore('ebooks',{keyPath:'id'});const n=db.createObjectStore('notes',{keyPath:'id'});n.createIndex('ebookId','ebookId');db.createObjectStore('logs',{keyPath:'id'});};r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();connection=null;};resolve(r.result);};r.onerror=()=>{connection=null;reject(r.error);};r.onblocked=()=>reject(Error('请关闭其他青页标签，再重新打开。'));});return connection;}
 async function operation(store,mode,action){const db=await open();return new Promise((resolve,reject)=>{const tx=db.transaction(store,mode),request=action(tx.objectStore(store));let result;request.onsuccess=()=>result=request.result;tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error||request.error);tx.onabort=()=>reject(tx.error||Error('保存未完成'));});}
 const get=(store,key)=>operation(store,'readonly',s=>s.get(key));
 const all=store=>operation(store,'readonly',s=>s.getAll());
 const put=(store,value)=>operation(store,'readwrite',s=>s.put(value));
 const remove=(store,key)=>operation(store,'readwrite',s=>s.delete(key));
 async function notes(id){return operation('notes','readonly',s=>s.index('ebookId').getAll(id));}
 async function erase(id){const db=await open();return new Promise((resolve,reject)=>{const tx=db.transaction(['ebooks','notes','logs'],'readwrite');tx.objectStore('ebooks').delete(id);for(const store of ['notes','logs']){const cursor=tx.objectStore(store).openCursor();cursor.onsuccess=()=>{const c=cursor.result;if(c){if(c.value.ebookId===id)c.delete();c.continue();}};}tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});}
 return {open,get,all,put,remove,notes,erase};
})();
