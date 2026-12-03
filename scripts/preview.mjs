import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';

const root=resolve(import.meta.dirname,'../dist');
const base='/VLS/';
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.mp4':'video/mp4','.webm':'video/webm','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async (request,response)=>{
  try {
    const url=new URL(request.url,'http://preview.test');
    if(url.pathname==='/VLS') { response.writeHead(308,{Location:base}).end(); return; }
    if(!url.pathname.startsWith(base)) {response.writeHead(404).end();return;}
    const name=decodeURIComponent(url.pathname.slice(base.length));
    const file=resolve(root,name.endsWith('/') || !name ? join(name,'index.html') : name);
    if(!file.startsWith(root+sep)){response.writeHead(404).end();return;}
    const content=await readFile(file);
    const type=types[extname(file)]??'application/octet-stream';
    const range=/^bytes=(\d+)-(\d*)$/.exec(request.headers.range??'');
    if(range){
      const start=Number(range[1]),end=range[2]?Math.min(Number(range[2]),content.length-1):content.length-1;
      if(start>end){response.writeHead(416,{'Content-Range':'bytes */'+content.length}).end();return;}
      response.writeHead(206,{'Content-Type':type,'Content-Range':'bytes '+start+'-'+end+'/'+content.length,'Content-Length':end-start+1,'Accept-Ranges':'bytes'}).end(content.subarray(start,end+1));
      return;
    }
    response.writeHead(200,{'Content-Type':type,'Content-Length':content.length,'Accept-Ranges':'bytes'});
    response.end(request.method==='HEAD'?undefined:content);
  } catch { response.writeHead(404).end(); }
});
const port=Number(process.env.VLS_PREVIEW_PORT??'8798');
server.listen(port,'127.0.0.1',()=>console.log('VLS preview '+base+' on port '+port));
