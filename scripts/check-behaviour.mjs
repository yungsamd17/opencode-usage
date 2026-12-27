#!/usr/bin/env node
/* Behaviour gate: mark refresh/dedupe, key validation, focus restore.
 * Zero deps, headless Chrome like check-overflow.mjs. Fetch is stubbed
 * in-page, no network, no real keys. */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFileSync, existsSync, readdirSync, mkdtempSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MIME = {'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};
const server = createServer((req,res)=>{
  const path=decodeURIComponent(new URL(req.url,'http://x').pathname);
  const file=join(ROOT,path==='/'?'index.html':path);
  if(!file.startsWith(ROOT)||!existsSync(file)){res.writeHead(404);return res.end();}
  res.writeHead(200,{'Content-Type':MIME[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
  res.end(readFileSync(file));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const BASE=`http://127.0.0.1:${server.address().port}`;
function findChrome(){
  if(process.env.CHROME_BIN&&existsSync(process.env.CHROME_BIN))return process.env.CHROME_BIN;
  const cache=join(homedir(),'.cache','ms-playwright');
  if(existsSync(cache))for(const d of readdirSync(cache))
    for(const rel of['chrome-headless-shell-linux64/chrome-headless-shell','chrome-linux/chrome','chrome-linux64/chrome']){
      const p=join(cache,d,rel); if(existsSync(p))return p;}
  for(const p of['/opt/meta-chromium/chrome','/usr/bin/chromium','/usr/bin/google-chrome'])if(existsSync(p))return p;
  return null;
}
const bin=findChrome();
if(!bin){console.error('check-behaviour: no Chrome found');server.close();process.exit(2);}
const profile=mkdtempSync(join(tmpdir(),'oc-behaviour-'));
const chrome=spawn(bin,['--headless','--disable-gpu','--no-sandbox','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{stdio:['ignore','ignore','pipe']});
const wsUrl=await new Promise((resolve,reject)=>{let b='';chrome.stderr.on('data',d=>{b+=d;const m=b.match(/DevTools listening on (ws:\/\/\S+)/);if(m)resolve(m[1]);});chrome.on('exit',()=>reject(new Error(b.slice(-300))));setTimeout(()=>reject(new Error('timeout')),15000);});
const ws=new WebSocket(wsUrl); await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
let seq=0;const pending=new Map();
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}};
const send=(method,params={},sessionId)=>new Promise(r=>{const id=++seq;pending.set(id,r);ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));});
const {result:{targetId}}=await send('Target.createTarget',{url:'about:blank'});
const {result:{sessionId}}=await send('Target.attachToTarget',{targetId,flatten:true});
const cdp=(m,p)=>send(m,p,sessionId);
await cdp('Page.enable');await cdp('Runtime.enable');
async function ev(expr){const{result,exceptionDetails}=(await cdp('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true})).result;
  if(exceptionDetails)throw new Error(exceptionDetails.text+' '+(exceptionDetails.exception?.description||''));return result.value;}
const today=new Date().toISOString().slice(0,10);
const csv=`day,provider,model,requests,input_tokens,output_tokens,cache_read_tokens,cache_write_5m_tokens,cache_write_1h_tokens,cost_usd\n${today},opencode,deepseek-v4.1-flash-free,270,900000,300000,1000,0,0,0`;
const seed=`
localStorage.clear();
localStorage.setItem('oc.key','old-key');
localStorage.setItem('oc.marks',JSON.stringify([
 {at:new Date().toISOString(),day:'${today}',freeRequests:264,models:[]},
 {at:'bad',day:'2999-01-01',freeRequests:999,models:[]},
 {at:new Date().toISOString(),day:'not-a-date',freeRequests:50,models:[]},
 {at:new Date().toISOString(),day:'${today}',freeRequests:-5,models:[]}
]));
localStorage.setItem('oc.snapshot',JSON.stringify({fetchedAt:new Date().toISOString(),days:[{day:'${today}',requests:264,input:1,output:1,cache:0,cost:0,freeRequests:264,freeInput:1,freeOutput:1,freeCache:0,paidRequests:0,paidCost:0,models:[{model:'deepseek-v4.1-flash-free',provider:'opencode',requests:264,input:1,output:1,cache:0,cost:0}]}]}));
window.__fetches=0;
window.fetch=async(url,opts)=>{
  window.__fetches++;
  const body=JSON.parse(opts.body);
  if(body.key==='bad-key')return{ok:false,json:async()=>({error:'Key rejected.'})};
  return{ok:true,json:async()=>({csv:${JSON.stringify(csv)},fetchedAt:new Date().toISOString()})};
};`;
let failures=0;const check=(name,cond)=>{console.log((cond?'ok   ':'FAIL ')+name);if(!cond)failures++;};
try{
  const{result:{identifier}}=await cdp('Page.addScriptToEvaluateOnNewDocument',{source:seed});
  await cdp('Page.navigate',{url:BASE+'/'});
  for(let i=0;i<50;i++){if(await ev(`document.readyState==='complete'&&!!document.getElementById('mark')`))break;await new Promise(r=>setTimeout(r,100));}
  await cdp('Page.removeScriptToEvaluateOnNewDocument',{identifier});
  check('invalid/future marks dropped, cap from valid mark only',
    await ev(`document.body.textContent.includes('~264/day')`));
  // focus restore across render: focus a graph day, click another, focus stays on a day button
  await ev(`document.querySelector('.col').focus();document.querySelectorAll('.col')[5].click();true`);
  check('focus restored after rerender', await ev(`document.activeElement.classList.contains('col')`));
  // mark flow refreshes first: snapshot 264, fetch says 270
  await ev(`document.getElementById('mark').click();true`);
  await new Promise(r=>setTimeout(r,300));
  check('confirm shows refreshed count 270', await ev(`document.getElementById('mark').textContent.includes('270')`));
  await ev(`document.getElementById('mark').click();true`);
  await new Promise(r=>setTimeout(r,300));
  const marks=await ev(`JSON.parse(localStorage.getItem('oc.marks'))`);
  check('same-day mark replaced, not stacked', marks.length===1&&marks[0].freeRequests===270);
  check('mark refreshed before confirm and record', await ev(`window.__fetches>=2`));
  // replacement key rejected keeps old
  await ev(`document.getElementById('settings').click();document.getElementById('key').value='bad-key';document.getElementById('save').click();true`);
  await new Promise(r=>setTimeout(r,300));
  check('rejected replacement keeps old key', await ev(`localStorage.getItem('oc.key')==='old-key'`));
  check('rejected replacement error says previous kept',
    await ev(`document.body.textContent.includes('Previous key kept')`));
  // valid replacement stored only after validation
  await ev(`document.getElementById('key').value='new-key';document.getElementById('save').click();true`);
  await new Promise(r=>setTimeout(r,300));
  check('valid replacement stored', await ev(`localStorage.getItem('oc.key')==='new-key'`));
}finally{ws.close();chrome.kill();server.close();}
console.log(failures?`check-behaviour: ${failures} failures`:'check-behaviour: OK');
process.exit(failures?1:0);
