(()=>{'use strict';
const API='https://qx-ai-trader.onrender.com';
const $=id=>document.getElementById(id);
let token=null,sessionAddress='',busy=false,lastVersion=-1,accountReadyFor='';
const money=v=>Number.isFinite(Number(v))?'$'+Number(v).toFixed(2):'—';
async function request(path,options={}){
 const headers={accept:'application/json',...(options.headers||{})};
 if(token)headers.authorization='Bearer '+token;
 const response=await fetch(API+path,{...options,headers,cache:'no-store'});
 const data=await response.json().catch(()=>({}));
 if(response.status===401&&token){token=null;sessionAddress='';accountReadyFor='';lastVersion=-1;}
 if(!response.ok)throw new Error(data.message||data.error||('API '+response.status));
 return data;
}
function currentWallet(){
 const state=window.QXGetWalletState?.()||{};
 const provider=window.QXGetActiveWalletProvider?.();
 const address=String(state.address||'');
 return state.connected&&address&&provider?{address,provider}:null;
}
function base64(bytes){
 const a=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
 let s='';for(let i=0;i<a.length;i+=0x8000)s+=String.fromCharCode(...a.subarray(i,i+0x8000));
 return btoa(s);
}
async function authenticate(){
 const wallet=currentWallet();
 if(!wallet)throw new Error('Connect your Solana wallet in QX Exchange first.');
 if(sessionAddress===wallet.address&&token)return;
 token=null;sessionAddress='';
 if(typeof wallet.provider.signMessage!=='function')throw new Error('This wallet does not support message signing. Reconnect a compatible Solana wallet.');
 const challenge=await request('/api/auth/challenge',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({network:'solana',address:wallet.address})});
 const signed=await wallet.provider.signMessage(new TextEncoder().encode(challenge.message));
 const raw=signed?.signature||signed;
 if(!raw)throw new Error('Wallet did not return a signature.');
 const verified=await request('/api/auth/verify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({challengeId:challenge.challengeId,signature:base64(raw)})});
 token=verified.token;sessionAddress=wallet.address;
}
function setMessage(message){const el=$('qxAiMessage');if(el)el.textContent=message;}
function render(data,engineStatus){
 const version=Number(data?.version);
 if(Number.isFinite(version)&&version>0){if(version<lastVersion)return;lastVersion=version;}
 if(data?.equityUsd!==undefined)$('qxAiEquity').textContent=money(data.equityUsd);
 if(data?.cashUsd!==undefined)$('qxAiCash').textContent=money(data.cashUsd);
 if(data?.totalPnlUsd!==undefined)$('qxAiPnl').textContent=money(data.totalPnlUsd);
 if(data?.totalTradeCount!==undefined)$('qxAiTrades').textContent=String(data.totalTradeCount);
 const engine=data?.engine||engineStatus||{};
 $('qxAiBotState').textContent=engine.running?'RUNNING · PAPER':(data?.stopReason==='DATA_INTEGRITY_GUARD'?'PAUSED · DATA GUARD':'STOPPED · PAPER');
 $('qxAiToggle').textContent=engine.running?'STOP BOT':'START BOT';
 $('qxAiToggle').dataset.action=engine.running?'stop':'start';
 const action=$('qxAiEngineAction');if(action)action.textContent=String(engine.lastAction||'IDLE').replaceAll('_',' ');
 const cycles=$('qxAiCycles');if(cycles)cycles.textContent=String(engine.cycleCount??'—');
 const error=$('qxAiLastError');if(error)error.textContent=engine.lastError?String(engine.lastError):'None';
 const daily=$('qxAiDailyPnl');if(daily)daily.textContent=money(data?.dailyPnlUsd);
 const dailyLimit=$('qxAiDailyLimit');if(dailyLimit)dailyLimit.textContent=money(data?.dailyLossLimitUsd);
 const maxPositions=$('qxAiMaxPositions');if(maxPositions)maxPositions.textContent=String(data?.maxOpenPositions??'—');
 const stops=$('qxAiStops');if(stops)stops.textContent=(data?.stopLossPct??'—')+'% / '+(data?.takeProfitPct??'—')+'%';
 const positions=$('qxAiPositions');
 if(positions){
  positions.replaceChildren();
  const list=Array.isArray(data?.positions)?data.positions:[];
  if(!list.length){const empty=document.createElement('div');empty.className='empty';empty.textContent='No open paper positions.';positions.appendChild(empty);}
  list.forEach(p=>{
   const row=document.createElement('div');row.className='qx-ai-position';
   const asset=document.createElement('div');const name=document.createElement('strong');name.textContent=String(p.asset||'Unknown asset');const qty=document.createElement('small');qty.textContent='Qty '+String(p.quantity??'—');asset.append(name,qty);
   const value=document.createElement('div');const amount=document.createElement('strong');amount.textContent=money(p.marketValueUsd);const mark=document.createElement('small');mark.textContent='Position value';value.append(amount,mark);
   const pnl=document.createElement('div');pnl.className='pnl';const pnlValue=document.createElement('strong');pnlValue.textContent=money(p.unrealizedPnlUsd);pnlValue.className=Number(p.unrealizedPnlUsd)>=0?'up':'down';const pnlLabel=document.createElement('small');pnlLabel.textContent='Unrealized P/L';pnl.append(pnlValue,pnlLabel);
   row.append(asset,value,pnl);positions.appendChild(row);
  });
 }
 const history=$('qxAiHistory');history.replaceChildren();
 const orders=window.__qxAiOrders||[];
 if(!orders.length){history.textContent='No simulated orders yet.';}
 else orders.forEach(o=>{const row=document.createElement('div');row.className='qx-ai-order-row';row.textContent=(String(o.side||'').toUpperCase())+' · '+String(o.asset||'').slice(0,8)+'… · '+money(o.notionalUsd)+' · '+String(o.status||'PAPER');history.appendChild(row);});
}
async function refresh(){
 if(busy)return;
 busy=true;
 try{
  await authenticate();
  if(accountReadyFor!==sessionAddress){
   await request('/api/paper/account',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({startingBalanceUsd:10000,maxTradeUsd:10,maxDailyLossUsd:10,maxSlippageBps:50,maxOpenPositions:3,stopLossPct:5,takeProfitPct:10})});
   accountReadyFor=sessionAddress;
  }
  const results=await Promise.allSettled([request('/api/paper/account?view=dashboard'),request('/api/paper/orders?limit=20'),request('/api/paper/engine/status')]);
  if(results[0].status!=='fulfilled')throw results[0].reason;
  const account=results[0].value;
  const history=results[1].status==='fulfilled'?results[1].value:{orders:[],totalTradeCount:account.totalTradeCount};
  const engine=results[2].status==='fulfilled'?results[2].value:account.engine||{};
  window.__qxAiOrders=Array.isArray(history.orders)?history.orders:[];
  render({...account,totalTradeCount:history.totalTradeCount},engine);
  setMessage('Connected to QX AI Trader. PAPER mode only — no real funds can move.');
 }catch(e){$('qxAiBotState').textContent='NOT READY';setMessage(e.message||'Could not connect to QX AI Trader.');}
 finally{busy=false;syncButtons();}
}
function syncButtons(){
 const connected=!!currentWallet();
 $('qxAiRefresh').disabled=!connected||busy;
 $('qxAiToggle').disabled=!connected||busy;
 $('qxAiOrder').disabled=!connected||busy;
 if($('qxAiAnalyze'))$('qxAiAnalyze').disabled=!connected||busy;
}
async function control(action){
 if(busy)return;busy=true;syncButtons();let ok=false;
 try{await authenticate();const data=await request('/api/paper/'+action,{method:'POST'});setMessage(data.message||('Paper bot '+action+' confirmed.'));ok=true;}
 catch(e){setMessage(e.message||'Paper bot action failed.');}
 finally{busy=false;syncButtons();}
 if(ok)await refresh();
}
async function placeOrder(){
 if(busy)return;
 const asset=$('qxAiAsset').value.trim(),side=$('qxAiSide').value,notionalUsd=Number($('qxAiAmount').value);
 if(!asset||!Number.isFinite(notionalUsd)||notionalUsd<=0){setMessage('Enter a valid Solana token mint and USD amount.');return;}
 busy=true;syncButtons();let ok=false;
 try{await authenticate();await request('/api/paper/order',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({asset,side,notionalUsd,idempotencyKey:crypto.randomUUID()})});setMessage('SIMULATED '+side.toUpperCase()+' recorded. No funds moved.');ok=true;}
 catch(e){setMessage(e.message||'Paper order failed.');}
 finally{busy=false;syncButtons();}
 if(ok)await refresh();
}
$('qxAiRefresh')?.addEventListener('click',refresh);
$('qxAiToggle')?.addEventListener('click',()=>control($('qxAiToggle').dataset.action||'start'));
$('qxAiOrder')?.addEventListener('click',placeOrder);
$('qxAiAnalyze')?.addEventListener('click',async()=>{
 if(busy)return;busy=true;syncButtons();$('qxAiAnalyze').disabled=true;$('qxAiSignal').textContent='ANALYZING…';
 try{
  await authenticate();
  const result=await request('/api/ai/internal-scan',{method:'POST'});
  $('qxAiSignal').textContent=String(result.decision||'—')+' · '+Number(result.confidence||0)+'%';
  $('qxAiRisk').textContent='Risk: '+String(result.riskLevel||'—');
  $('qxAiReason').textContent=String(result.reason||'No analysis details returned.');
  setMessage('AI analysis complete. Advisory only — it did not place an order.');
 }catch(e){$('qxAiSignal').textContent='UNAVAILABLE';$('qxAiRisk').textContent='';$('qxAiReason').textContent=e.message||'AI analysis unavailable.';}
 finally{busy=false;syncButtons();$('qxAiAnalyze').disabled=!Boolean(currentWallet());}
});

window.addEventListener('QXWalletChanged',event=>{
 const address=event.detail?.connected?String(event.detail.address||''):'';
 if(address!==sessionAddress){const oldToken=token;token=null;sessionAddress='';accountReadyFor='';lastVersion=-1;if(oldToken)fetch(API+'/api/auth/logout',{method:'POST',headers:{authorization:'Bearer '+oldToken,accept:'application/json'}}).catch(()=>{});}
 syncButtons();
 if(address&&document.getElementById('aiTraderPage')?.classList.contains('active'))refresh();
});
window.addEventListener('QXPageChanged',event=>{
 if(event.detail?.pageId==='aiTraderPage'){syncButtons();refresh();}
});
window.addEventListener('load',()=>{syncButtons();request('/api/status').then(s=>{if(s.project==='QX AI TRADER')$('qxAiApiState').textContent='API ONLINE · PAPER ONLY';}).catch(()=>$('qxAiApiState').textContent='API UNAVAILABLE');});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&document.getElementById('aiTraderPage')?.classList.contains('active'))refresh();});
setInterval(()=>{if(!document.hidden&&document.getElementById('aiTraderPage')?.classList.contains('active'))refresh();},8000);
})();