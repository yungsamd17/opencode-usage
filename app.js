'use strict';
const LS = { key:'oc.key', marks:'oc.marks', snap:'oc.snapshot' };
const $app = document.getElementById('app');
let state = { days:[], fetchedAt:null, selected:null, refreshing:false, error:'' };

const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = n => Math.round(n).toLocaleString('en-US');
const fmtK = n => n >= 1000 ? (n/1000).toFixed(n>=10000?0:1).replace(/\.0$/,'') + 'K' : String(Math.round(n));
function fmtCost(c){
  if (!c) return '$0.00';
  if (c >= 0.01) return '$' + c.toFixed(2);
  let s = c.toFixed(8).replace(/0+$/,'').replace(/\.$/,'');
  const dec = (s.split('.')[1]||'').length;
  if (dec < 4) s = c.toFixed(4);
  return '$' + s;
}
const todayUTC = () => new Date().toISOString().slice(0,10);
function last7(){
  const out=[]; const now=new Date();
  for(let i=6;i>=0;i--){ const d=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()-i)); out.push(d.toISOString().slice(0,10)); }
  return out;
}
function parseCSV(text){
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (!lines.length) return [];
  const head = splitRow(lines[0]);
  const idx = {}; head.forEach((h,i)=>idx[h.trim()]=i);
  const byDay = new Map();
  for (const line of lines.slice(1)){
    const c = splitRow(line);
    const get = n => c[idx[n]] ?? '';
    const day = get('day'); if (!day) continue;
    const req = +get('requests')||0, inp=+get('input_tokens')||0, out=+get('output_tokens')||0;
    const cache=(+get('cache_read_tokens')||0), cw=(+get('cache_write_5m_tokens')||0)+(+get('cache_write_1h_tokens')||0);
    const cost=+get('cost_usd')||0;
    if (!byDay.has(day)) byDay.set(day,{day,requests:0,input:0,output:0,cache:0,cacheWrite:0,cost:0,freeRequests:0,freeInput:0,freeOutput:0,paidRequests:0,paidCost:0,models:new Map()});
    const d=byDay.get(day);
    d.requests+=req; d.input+=inp; d.output+=out; d.cache+=cache; d.cacheWrite+=cw; d.cost+=cost;
    if (cost===0){ d.freeRequests+=req; d.freeInput+=inp; d.freeOutput+=out; }
    else { d.paidRequests+=req; d.paidCost+=cost; }
    const mk=get('provider')+'|'+get('model');
    if(!d.models.has(mk)) d.models.set(mk,{model:get('model'),provider:get('provider'),requests:0,input:0,output:0,cache:0,cost:0});
    const m=d.models.get(mk); m.requests+=req; m.input+=inp; m.output+=out; m.cache+=cache; m.cost+=cost;
  }
  return [...byDay.values()].map(d=>({...d,models:[...d.models.values()].sort((a,b)=>b.requests-a.requests)}))
    .sort((a,b)=>b.day.localeCompare(a.day));
}
function splitRow(line){
  const out=[]; let cur='',q=false;
  for(let i=0;i<line.length;i++){ const ch=line[i];
    if(q){ if(ch==='"'){ if(line[i+1]==='"'){cur+='"';i++;} else q=false; } else cur+=ch; }
    else if(ch==='"') q=true;
    else if(ch===','){ out.push(cur); cur=''; }
    else cur+=ch;
  }
  out.push(cur); return out;
}
function marks(){ try{ return JSON.parse(localStorage.getItem(LS.marks)||'[]'); }catch{ return []; } }
function estimatedCap(){
  const ms=marks(); if(!ms.length) return null;
  const now=Date.now(); let wsum=0,total=0;
  for(const m of ms){ const age=(now-new Date(m.at).getTime())/86400000; const w=Math.pow(0.5,Math.max(0,age)/7); wsum+=w; total+=w*m.freeRequests; }
  return Math.round(total/wsum);
}
function dayData(day){ return state.days.find(d=>d.day===day) || {day,requests:0,input:0,output:0,cache:0,cost:0,freeRequests:0,freeInput:0,freeOutput:0,paidRequests:0,paidCost:0,models:[]}; }
function resetInfo(){
  const now=new Date(); const reset=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1));
  const ms=reset-now; const h=Math.floor(ms/3600000), m=Math.floor(ms%3600000/60000);
  const local=reset.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
  return `Resets ${local} · in ${h}h ${String(m).padStart(2,'0')}m`;
}
function updatedLabel(){
  if(!state.fetchedAt) return '';
  const d=new Date(state.fetchedAt); const same=d.toDateString()===new Date().toDateString();
  return 'Updated ' + (same ? d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})
    : d.toLocaleDateString([], {day:'numeric',month:'short'}) + ' ' + d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}));
}
function render(){
  const key=localStorage.getItem(LS.key);
  if(!key) return renderSetup();
  const today=dayData(todayUTC());
  const cap=estimatedCap();
  const sel=state.selected||todayUTC();
  const selDay=dayData(sel);
  const days=last7();
  const maxV=Math.max(cap||0,...days.map(d=>dayData(d).freeRequests),1);
  const pct=cap?Math.min(100,Math.round(today.freeRequests/cap*100)):null;
  const dateLabel=new Date().toLocaleDateString([], {weekday:'short',day:'numeric',month:'short'});
  $app.innerHTML=`
  <div class="head">
    <div><h1>[0] Today</h1><div class="muted small">${esc(dateLabel)} · UTC day</div></div>
    <div class="refresh-cluster">
      <button id="refresh" ${state.refreshing?'disabled':''}>${state.refreshing?'Refreshing…':'Refresh'}</button>
      <div class="updated" title="${state.fetchedAt?esc(new Date(state.fetchedAt).toLocaleString()):''}">${esc(state.refreshing?'Refreshing…':updatedLabel())}</div>
    </div>
  </div>
  ${state.error?`<p class="error">${esc(state.error)}</p>`:''}
  <div class="muted small" style="margin-top:24px">Free requests today</div>
  <div class="hero num">${fmt(today.freeRequests)}${cap?` <span class="cap">/ ~${fmt(cap)}</span>`:''}</div>
  ${cap?`<div class="meter"><i style="width:${pct}%"></i></div>
  <div class="row"><span>~${fmt(Math.max(0,cap-today.freeRequests))} left</span><span class="muted">${pct}% used</span></div>`
  :`<div class="row"><span class="muted">Estimated daily limit</span><span>Not calibrated yet</span></div>`}
  ${today.paidRequests>0?`<div class="paid"><span>+ ${fmt(today.paidRequests)} paid requests · ${fmtCost(today.paidCost)}</span><span>${fmt(today.requests)} all</span></div>`:''}
  <div class="row" style="margin-top:12px"><span class="muted">Free tokens</span><span class="num">${fmtK(today.freeInput+today.freeOutput)}</span></div>
  <div class="row"><span class="muted">Reset</span><span>${esc(resetInfo())}</span></div>

  <section><h2>[1] Last 7 days</h2>
    <div class="chart">
      ${cap?`<div class="capline" style="bottom:${cap/maxV*100}%"><span>~${fmt(cap)}</span></div>`:''}
      ${days.map(d=>{const v=dayData(d).freeRequests;return `<button class="col ${v?'':'zero'} ${d===sel?'sel':''}" data-day="${d}" aria-label="${d}: ${v} free requests"><span class="v">${v||''}</span><span class="b" style="height:${Math.max(2,v/maxV*100)}%"></span></button>`;}).join('')}
    </div>
    <div class="days">${days.map(d=>`<span class="${d===sel?'sel':''}">${'SMTWTFS'[new Date(d+'T00:00:00Z').getUTCDay()]}</span>`).join('')}</div>
    <p class="muted small">Tap a day for its numbers.</p>
    <div class="panel">${dayPanel(selDay, sel===todayUTC())}</div>
  </section>

  <section><h2>[2] Models today</h2>
    ${today.models.length?today.models.map(m=>modelRow(m,today.requests)).join(''):'<p class="muted">No usage recorded today.</p>'}
  </section>

  <section><h2>[3] Estimated cap</h2>
    ${cap?`<div class="hero num" style="font-size:40px">~${fmt(cap)} <span class="cap" style="font-size:18px">requests/day</span></div>
    <p class="muted small">Based on ${marks().length} limit mark${marks().length===1?'':'s'} · latest ${esc(new Date(marks()[marks().length-1].at).toLocaleDateString([], {day:'numeric',month:'short'}))} at ${fmt(marks()[marks().length-1].freeRequests)}. Recent marks count most.</p>`
    :`<p class="muted">OpenCode doesn't publish the free cap. When it cuts you off, mark it here and today becomes the estimate.</p>`}
    <div class="actions">
      <button id="mark">Mark limit reached</button>
      ${cap?'<button id="clear" class="secondary">Clear calibration</button>':''}
    </div>
  </section>
  ${keyNotice()}
  <footer>Fan-made project. Not affiliated with OpenCode or Anomaly.<br>Key and calibration stay in this browser. <button class="linkbtn" id="settings">Replace or remove API key</button> · ${githubLink()}</footer>`;
  document.getElementById('refresh').onclick=()=>refresh(true);
  document.querySelectorAll('.col').forEach(el=>el.onclick=()=>{state.selected=el.dataset.day;render();});
  document.getElementById('mark').onclick=markLimit;
  const clear=document.getElementById('clear'); if(clear) clear.onclick=()=>{localStorage.removeItem(LS.marks);render();};
  document.getElementById('settings').onclick=()=>renderSetup(true);
}
function dayPanel(d,isToday){
  const label=new Date(d.day+'T00:00:00Z').toLocaleDateString([], {weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
  if(!d.requests) return `<strong>${esc(label)}${isToday?' · today':''}</strong><p class="muted">No usage recorded this day.</p>`;
  return `<strong>${esc(label)}${isToday?' · today':''} — ${fmt(d.freeRequests)} free requests</strong>
  <div class="row"><span class="muted">Input</span><span class="num">${fmt(d.input)}</span></div>
  <div class="row"><span class="muted">Output</span><span class="num">${fmt(d.output)}</span></div>
  <div class="row"><span class="muted">Cache read</span><span class="num">${fmt(d.cache)}</span></div>
  ${d.models.map(m=>`<div class="row"><span class="mono small">${esc(m.model)}</span><span>${fmt(m.requests)} req · ${m.cost>0?'Paid':'Free'} · ${esc(m.provider)}${m.cost>0?' · '+fmtCost(m.cost):''}</span></div>`).join('')}`;
}
function modelRow(m,total){
  const share=total?Math.round(m.requests/total*100):0;
  return `<div class="model"><div class="row" style="padding:0"><span class="name">${esc(m.model)}</span><span class="num">${fmt(m.requests)} req</span></div>
  <div class="row muted small" style="padding:0"><span>${m.cost>0?'Paid':'Free'} · ${esc(m.provider)}${m.cost>0?' · '+fmtCost(m.cost):''}</span><span>${fmtK(m.input+m.output)} tokens</span></div>
  ${total&&m.requests<total?`<div class="share"><i style="width:${share}%"></i></div>`:''}</div>`;
}
function markLimit(){
  const today=dayData(todayUTC());
  if(!today.freeRequests){ state.error='No free usage recorded today yet.'; render(); return; }
  if(!confirm(`Mark limit reached at ${today.freeRequests} free requests?`)) return;
  const ms=marks(); ms.push({at:new Date().toISOString(),day:todayUTC(),freeRequests:today.freeRequests,
    models:today.models.filter(m=>m.cost===0).map(m=>({model:m.model,requests:m.requests}))});
  localStorage.setItem(LS.marks,JSON.stringify(ms)); state.error=''; render();
}
const REPO_URL='https://github.com/yungsamd17/opencode-usage';
const WARNING_ICON='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4.5" stroke-width="2.4"/><circle cx="12" cy="17" r="1.3" fill="currentColor" stroke="none"/></svg>';
const GITHUB_ICON='<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>';
function githubLink(){
  return `<a class="gh-link" href="${REPO_URL}" target="_blank" rel="noopener">${GITHUB_ICON}Source code on GitHub</a>`;
}
function keyNotice(){
  return `<div class="notice" role="note">
    <div class="notice-title">${WARNING_ICON}Warning</div>
    <p>Your API key is stored only in this browser's localStorage. On refresh it is sent through this site's stateless Vercel proxy function to OpenCode. The proxy stores nothing and logs nothing. <a href="${REPO_URL}" target="_blank" rel="noopener">Audit the source code on GitHub</a>, including the proxy in <span class="mono">api/usage.js</span>.</p>
  </div>`;
}
function renderSetup(replace){
  $app.innerHTML=`<div class="setup">
    <h1>OpenCode Usage</h1>
    <p>Track free OpenCode requests against your estimated daily limit.</p>
    <p class="muted">Create a Custom API key in the <a href="https://opencode.ai/console" target="_blank" rel="noopener">OpenCode Console</a> with only <strong>Usage: Read</strong> (workspace owner/admin), then paste it here.</p>
    ${keyNotice()}
    ${state.error?`<p class="error">${esc(state.error)}</p>`:''}
    <input type="password" id="key" placeholder="API key" autocomplete="off" aria-label="OpenCode API key">
    <div class="actions"><button id="save">${replace?'Replace key':'Save and load usage'}</button>
    ${replace?'<button id="remove" class="secondary">Remove key</button><button id="back" class="secondary">Back</button>':''}</div>
    <footer>Fan-made project. Not affiliated with OpenCode or Anomaly. · ${githubLink()}</footer>
  </div>`;
  document.getElementById('save').onclick=async()=>{
    const v=document.getElementById('key').value.trim();
    if(!v){ state.error='Paste an API key first.'; renderSetup(replace); return; }
    localStorage.setItem(LS.key,v); state.error=''; render(); await refresh(true);
  };
  const rm=document.getElementById('remove');
  if(rm) rm.onclick=()=>{localStorage.removeItem(LS.key);localStorage.removeItem(LS.snap);state.days=[];state.fetchedAt=null;render();};
  const back=document.getElementById('back'); if(back) back.onclick=render;
}
async function refresh(force){
  const key=localStorage.getItem(LS.key); if(!key||state.refreshing) return;
  if(!force && state.fetchedAt && Date.now()-new Date(state.fetchedAt).getTime()<180000) return;
  state.refreshing=true; state.error=''; render();
  try{
    const r=await fetch('/api/usage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key})});
    const data=await r.json().catch(()=>({}));
    if(!r.ok) throw new Error(data.error||'Refresh failed.');
    state.days=parseCSV(data.csv||''); state.fetchedAt=data.fetchedAt||new Date().toISOString();
    localStorage.setItem(LS.snap,JSON.stringify({days:state.days,fetchedAt:state.fetchedAt}));
  }catch(e){ state.error=e.message||'Refresh failed.'; }
  state.refreshing=false; render();
}
function loadSnapshot(){
  try{ const s=JSON.parse(localStorage.getItem(LS.snap)||'null');
    if(s){ state.days=s.days||[]; state.fetchedAt=s.fetchedAt||null; } }catch{}
}
loadSnapshot(); render(); refresh(false);
document.addEventListener('visibilitychange',()=>{ if(!document.hidden) refresh(false); });
setInterval(()=>{ if(localStorage.getItem(LS.key)) render(); },60000);
if('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{});
