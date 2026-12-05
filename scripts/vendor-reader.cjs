const fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'..'),out=path.join(root,'vendor/reader');fs.mkdirSync(out,{recursive:true});
const copy=(pkg,src,dest)=>fs.cpSync(path.join(root,'node_modules',pkg,src),path.join(out,dest),{recursive:true});
copy('jszip','dist/jszip.min.js','jszip.min.js');copy('jszip','LICENSE.markdown','JSZip-LICENSE.md');
copy('epubjs','dist/epub.min.js','epub.min.js');copy('epubjs','license','EPUB-LICENSE');
copy('mammoth','mammoth.browser.min.js','mammoth.browser.min.js');copy('mammoth','LICENSE','Mammoth-LICENSE');
for(const dir of ['build','cmaps','standard_fonts','wasm'])copy('pdfjs-dist',dir,'pdf/'+dir);copy('pdfjs-dist','LICENSE','PDFjs-LICENSE');
copy('tesseract.js','dist','ocr');copy('tesseract.js','LICENSE.md','Tesseract-LICENSE');
copy('tesseract.js-core','','ocr/core');
console.log('Reader browser dependencies copied locally.');

