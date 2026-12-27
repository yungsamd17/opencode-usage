'use strict';
/*
 * Architecture: the home/data UI (hero meter, 7-day graph, day panel,
 * models, estimated cap) mirrors the Muse OpenCode Usage Space
 * (React/TypeScript) as the base: same layout values, copy, and states.
 * PWA-only additions are layered on top and marked "PWA addition":
 * API key setup screen, orange API/proxy warning notice, GitHub source
 * links/icon, fan-made non-affiliation note, and the
 * localStorage + stateless proxy data layer below.
 * When the Space UI changes, copy its values into render()/dayPanel()/
 * modelRow() and styles.css, then re-check the marked additions.
 */
const LS = { key:'oc.key', marks:'oc.marks', snap:'oc.snapshot' };
const $app = document.getElementById('app');
let state = { days:[], fetchedAt:null, selected:null, refreshing:false, error:'' };

const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = n => Math.round(n).toLocaleString('en-US');
const fmtK = n => n >= 1000000 ? (n/1000000).toFixed(1).replace(/\.0$/,'') + 'M'
  : n >= 1000 ? (n/1000).toFixed(1).replace(/\.0$/,'') + 'K' : String(Math.round(n));
function fmtCost(c){
  if (!c) return '$0.00';
  let s = c.toFixed(4).replace(/0+$/,'').replace(/\.$/,'');
  const dec = (s.split('.')[1]||'').length;
  if (dec < 2) s = c.toFixed(2);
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
    if (!byDay.has(day)) byDay.set(day,{day,requests:0,input:0,output:0,cache:0,cacheWrite:0,cost:0,freeRequests:0,freeInput:0,freeOutput:0,freeCache:0,paidRequests:0,paidCost:0,models:new Map()});
    const d=byDay.get(day);
    d.requests+=req; d.input+=inp; d.output+=out; d.cache+=cache; d.cacheWrite+=cw; d.cost+=cost;
    if (cost===0){ d.freeRequests+=req; d.freeInput+=inp; d.freeOutput+=out; d.freeCache+=cache; }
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
function dayData(day){ return state.days.find(d=>d.day===day) || {day,requests:0,input:0,output:0,cache:0,cost:0,freeRequests:0,freeInput:0,freeOutput:0,freeCache:0,paidRequests:0,paidCost:0,models:[]}; }
function resetInfo(){
  const now=new Date(); const reset=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1));
  const ms=reset-now; const h=Math.floor(ms/3600000), m=Math.floor(ms%3600000/60000);
  const local=reset.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',hour12:false});
  return {at:`Resets ${local}`, in:`in ${h}h ${String(m).padStart(2,'0')}m`};
}
const dateLabelUTC = day => new Date(day+'T00:00:00Z')
  .toLocaleDateString('en-GB', {weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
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
  const reset=resetInfo();
  const ms=marks();
  const latest=[...ms].sort((a,b)=>String(a.at||a.day).localeCompare(String(b.at||b.day)))[ms.length-1];
  const limitReachedToday=!!latest && (latest.day||'')===todayUTC();
  const capBarH=cap?Math.max(4,Math.round(cap/maxV*48)):0;
  $app.innerHTML=`
  <div class="layout">
  <nav class="rail" aria-label="Sections">
    <a href="#today"><span class="marker">[0]</span> Today</a>
    <a href="#week"><span class="marker">[1]</span> Last 7 days</a>
    <a href="#models"><span class="marker">[2]</span> Models today</a>
    <a href="#cap"><span class="marker">[3]</span> Estimated cap</a>
  </nav>
  <div>
  <div class="today" id="today">
  <div class="head">
    <div class="head-left"><h1><span class="marker">[0]</span> Today</h1>
      <div class="date-label">${esc(dateLabelUTC(todayUTC()))} · UTC day</div></div>
    <div class="refresh-cluster">
      <button id="refresh" ${state.refreshing?'disabled':''}>${REFRESH_ICON}${state.refreshing?'Refreshing…':'Refresh'}</button>
      <div class="updated" title="${state.fetchedAt?esc(new Date(state.fetchedAt).toLocaleString()):''}">${esc(state.refreshing?'Refreshing…':updatedLabel())}</div>
    </div>
  </div>
  ${state.error?`<p class="error">${esc(state.error)}</p>`:''}
  <div class="hero-label">Free requests</div>
  <div class="hero-row">
    <div class="hero num">${fmt(today.freeRequests)}${cap?`<span class="cap"> / ~${fmt(cap)}</span>`:''}</div>
    <div class="reset-block"><span class="r1">${esc(reset.at)}</span><span class="r2">${esc(reset.in)}</span></div>
  </div>
  ${cap?`<div class="limit-row"><span class="muted">Estimated daily limit</span><span class="tabular">~${fmt(cap)} requests/day</span></div>
  <div class="meter"><i style="width:${pct}%"></i></div>
  <div class="left-row">${limitReachedToday?'<span class="limit-reached"><i aria-hidden="true"></i>Limit reached today</span>':`<span class="left">~${fmt(Math.max(0,cap-today.freeRequests))} left</span>`}<span class="muted">${pct}% used</span></div>`:''}
  ${today.paidRequests>0?`<div class="paid"><span class="muted">+ <b>${fmt(today.paidRequests)}</b> paid requests · ${fmtCost(today.paidCost)}</span><span>${fmt(today.requests)} all</span></div>`:''}
  <dl class="spec">
    ${cap?'':`<div class="spec-row"><dt>Estimated cap</dt><dd>Not calibrated yet<button class="calibrate-link" id="calibrate">Calibrate</button></dd></div>`}
    <div class="spec-row"><dt>Free tokens</dt><dd>${fmtK(today.freeInput+today.freeOutput)}</dd></div>
  </dl>
  </div>

  <section id="week"><div class="section-head"><h2><span class="marker">[1]</span> Last 7 days</h2><span class="section-note">UTC days</span></div>
    <div class="chart-wrap">
      ${cap?`<div class="capline" style="top:${34+48-capBarH}px"></div>`:''}
      <div class="chart">
      ${days.map(d=>{const v=dayData(d).freeRequests;const h=v?Math.max(4,Math.round(v/maxV*48)):2;
        return `<button class="col ${v?'':'zero'} ${d===sel?'sel':''} ${d===todayUTC()?'today-col':''}" data-day="${d}" aria-label="${d}: ${v} free requests"><span class="v">${v||''}</span><span class="track"><span class="b" style="height:${h}px"></span></span><span class="dow">${'SMTWTFS'[new Date(d+'T00:00:00Z').getUTCDay()]}</span></button>`;}).join('')}
      </div>
    </div>
    <p class="hint">Tap a day for its numbers.${cap?` Dashed line: estimated cap, ~${fmt(cap)}/day.`:''}</p>
    <div class="panel">${dayPanel(selDay, sel===todayUTC())}</div>
  </section>

  <section id="models"><h2><span class="marker">[2]</span> Models today</h2>
    ${today.models.length?`<ul class="models">${today.models.map(m=>modelRow(m,today.requests,today.models.length)).join('')}</ul>`
      :'<p class="muted" style="margin-top:12px;font-size:14px">No models used today yet.</p>'}
  </section>

  <section id="cap"><h2><span class="marker">[3]</span> Estimated cap</h2>
    ${cap?`<dl class="spec cap-spec">
      <div class="spec-row"><dt>Estimated cap</dt><dd>~${fmt(cap)} requests/day</dd></div>
      <div class="spec-row"><dt>Based on</dt><dd>${ms.length} limit mark${ms.length===1?'':'s'}</dd></div>
      <div class="spec-row"><dt>Latest mark</dt><dd>${esc(dateLabelUTC(latest.day||todayUTC()))} at ${fmt(latest.freeRequests)}</dd></div>
    </dl>
    <p class="explainer">Recent marks count more. A mark's weight halves every 7 days, so the estimate follows the current limit if OpenCode changes it. OpenCode does not publish the exact cap.</p>
    ${ms.length>1?`<ul class="history">${[...ms].reverse().map(m=>`<li><span>${esc(dateLabelUTC(m.day||todayUTC()))}</span><span>${fmt(m.freeRequests)} free requests</span></li>`).join('')}</ul>`:''}`
    :`<p class="explainer" style="margin-top:12px">OpenCode doesn't publish the free cap. When it cuts you off, mark it here and today becomes the estimate.</p>`}
    <div class="actions">
      <button id="mark" class="${cap?'':'primary'}">${state.confirmMark?`Tap again to mark the limit at ${fmt(today.freeRequests)}`:'Mark limit reached'}</button>
      ${cap?'<button id="clear">Clear calibration</button>':''}
    </div>
  </section>
  <footer>
    <div class="key-note">${WARNING_ICON_SMALL}<span>Your API key is stored only in this browser's localStorage and sent through this site's stateless Vercel proxy to OpenCode. The proxy stores nothing and logs nothing. <a href="${REPO_URL}" target="_blank" rel="noopener">Audit the source code on GitHub</a>, including the proxy in <span class="mono">api/usage.js</span>.</span></div>
    <div style="margin-top:10px">Fan-made project. Not affiliated with OpenCode or Anomaly.<br>
    Key and calibration stay in this browser. <button class="linkbtn" id="settings">Replace or remove API key</button> · ${githubLink()}</div>
  </footer>
  </div>
  </div>`;
  document.getElementById('refresh').onclick=()=>refresh(true);
  document.querySelectorAll('.col').forEach(el=>el.onclick=()=>{state.selected=el.dataset.day;render();});
  document.getElementById('mark').onclick=markLimit;
  const clear=document.getElementById('clear'); if(clear) clear.onclick=()=>{localStorage.removeItem(LS.marks);state.confirmMark=false;render();};
  const cal=document.getElementById('calibrate');
  if(cal) cal.onclick=()=>document.getElementById('cap').scrollIntoView({behavior:'smooth'});
  document.getElementById('settings').onclick=()=>renderSetup(true);
}
function modelSub(m){
  return m.cost>0
    ? `<span class="paid-word">Paid</span> · ${esc(m.provider)} · ${fmtCost(m.cost)}`
    : `Free · ${esc(m.provider)}`;
}
function dayPanel(d,isToday){
  const label=dateLabelUTC(d.day);
  const head=`<div class="panel-head"><span class="panel-date">${esc(label)}${isToday?'<span class="dim"> · today</span>':''}</span><span class="panel-free"><b>${fmt(d.freeRequests)}</b> <span class="dim">free requests</span></span></div>`;
  if(!d.requests) return head+`<p class="muted" style="margin:8px 0 0;font-size:14px">No usage recorded this day.</p>`;
  const top=d.models.slice(0,3);
  return head+`
  <dl class="stats">
    <div><dt>Input</dt><dd>${fmt(d.freeInput)}</dd></div>
    <div><dt>Output</dt><dd>${fmt(d.freeOutput)}</dd></div>
    <div><dt>Cache read</dt><dd>${fmt(d.freeCache??d.cache)}</dd></div>
  </dl>
  <ul class="panel-models">
  ${top.map(m=>`<li><span class="model-left"><span class="model-name">${esc(m.model)}</span><span class="model-sub">${modelSub(m)}</span></span><span class="model-req">${fmt(m.requests)} req</span></li>`).join('')}
  ${d.models.length>3?`<li class="more-models">+${d.models.length-3} more models</li>`:''}
  </ul>
  ${d.paidRequests>0?`<div class="panel-paid">Paid ${fmtCost(d.paidCost)} · ${fmt(d.paidRequests)} requests</div>`:''}`;
}
function modelRow(m,total,count){
  const share=total?Math.round(m.requests/total*100):0;
  return `<li><div class="model-row">
    <span class="model-left"><span class="model-name">${esc(m.model)}</span><span class="model-sub">${modelSub(m)}</span></span>
    <span class="model-right"><span class="req">${fmt(m.requests)} req</span><span class="tok">${fmtK(m.input+m.output)} tokens</span></span>
  </div>${count>1?`<div class="share"><i style="width:${share}%"></i></div>`:''}</li>`;
}
function markLimit(){
  const today=dayData(todayUTC());
  if(!today.freeRequests){ state.error='No free usage recorded today yet.'; render(); return; }
  if(!state.confirmMark){ state.confirmMark=true; render(); return; }
  state.confirmMark=false;
  const ms=marks(); ms.push({at:new Date().toISOString(),day:todayUTC(),freeRequests:today.freeRequests,
    models:today.models.filter(m=>m.cost===0).map(m=>({model:m.model,requests:m.requests}))});
  localStorage.setItem(LS.marks,JSON.stringify(ms)); state.error=''; render();
}
const REFRESH_ICON='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>';
const WARNING_ICON_SMALL='<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4.5" stroke-width="2.4"/><circle cx="12" cy="17" r="1.3" fill="currentColor" stroke="none"/></svg>';
const REPO_URL='https://github.com/yungsamd17/opencode-usage';
const WARNING_ICON='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4.5" stroke-width="2.4"/><circle cx="12" cy="17" r="1.3" fill="currentColor" stroke="none"/></svg>';
const GITHUB_ICON='<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>';
// PWA addition: GitHub source link/icon.
function githubLink(){
  return `<a class="gh-link" href="${REPO_URL}" target="_blank" rel="noopener">${GITHUB_ICON}Source code on GitHub</a>`;
}
// PWA addition: orange API/proxy warning notice (setup screen).
function keyNotice(){
  return `<div class="notice" role="note">
    <div class="notice-title">${WARNING_ICON}Warning</div>
    <p>Your API key is stored only in this browser's localStorage. On refresh it is sent through this site's stateless Vercel proxy function to OpenCode. The proxy stores nothing and logs nothing. <a href="${REPO_URL}" target="_blank" rel="noopener">Audit the source code on GitHub</a>, including the proxy in <span class="mono">api/usage.js</span>.</p>
  </div>`;
}
// PWA addition: API key setup screen (not in the Space).
function renderSetup(replace){
  $app.innerHTML=`<div class="setup">
    <h1>OpenCode Usage</h1>
    <p>Track free OpenCode requests against your estimated daily limit.</p>
    <p class="muted">Create a Custom API key in the <a href="https://opencode.ai/console" target="_blank" rel="noopener">OpenCode Console</a> with only <strong>Usage: Read</strong> (workspace owner/admin), then paste it here.</p>
    ${keyNotice()}
    ${state.error?`<p class="error">${esc(state.error)}</p>`:''}
    <input type="password" id="key" placeholder="API key" autocomplete="off" aria-label="OpenCode API key">
    <div class="actions"><button id="save" class="primary">${replace?'Replace key':'Save and load usage'}</button>
    ${replace?'<button id="remove">Remove key</button><button id="back">Back</button>':''}</div>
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
// PWA addition: localStorage snapshot + stateless proxy data layer.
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
