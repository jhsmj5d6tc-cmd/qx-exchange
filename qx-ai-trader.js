(()=>{'use strict';
const API='https://qx-ai-trader.onrender.com';
const $=id=>document.getElementById(id);
let token=null,sessionAddress='',busy=false,polling=false,lastVersion=-1;
const money=v=>Number.isFinite(Number(v))?'$'+Number(v).toFixed(2):'—';
async function request(path,options={}){
 const headers={accept:'application/json',...(options.headers||{})};
 if(token)headers.authorization='Bearer '+token;
 const response=await fetch(API+path,{...options,headers,cache:'no-store'});
 const data=await response.json().catch(()=>({}));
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
function render(data){
 const version=Number(data?.version);
 if(Number.isFinite(version)&&version>0){if(version<lastVersion)return;lastVersion=version;}
 if(data?.equityUsd!==undefined)$('qxAiEquity').textContent=money(data.equityUsd);
 if(data?.cashUsd!==undefined)$('qxAiCash').textContent=money(data.cashUsd);
 if(data?.totalPnlUsd!==undefined)$('qxAiPnl').textContent=money(data.totalPnlUsd);
 if(data?.totalTradeCount!==undefined)$('qxAiTrades').textContent=String(data.totalTradeCount);
 const engine=data?.engine||{};
 $('qxAiBotState').textContent=engine.running?'RUNNING · PAPER':(data?.stopReason==='DATA_INTEGRITY_GUARD'?'PAUSED · DATA GUARD':'STOPPED · PAPER');
 $('qxAiToggle').textContent=engine.running?'STOP BOT':'START BOT';
 $('qxAiToggle').dataset.action=engine.running?'stop':'start';
 const history=$('qxAiHistory');history.replaceChildren();
 const orders=window.__qxAiOrders||[];
 if(!orders.length){history.textContent='No simulated orders yet.';}
 else orders.forEach(o=>{const row=document.createElement('div');row.className='qx-ai-order-row';row.textContent=(String(o.side||'').toUpperCase())+' · '+String(o.asset||'').slice(0,8)+'… · '+money(o.notionalUsd)+' · '+String(o.status||'PAPER');history.appendChild(row);});
}
async function refresh(){
 if(busy||polling)return;
 busy=true;
 try{
  await authenticate();
  await request('/api/paper/account',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({startingBalanceUsd:10000,maxTradeUsd:10,maxDailyLossUsd:10,maxSlippageBps:50,maxOpenPositions:3,stopLossPct:5,takeProfitPct:10})});
  const [account,history]=await Promise.all([request('/api/paper/account?view=dashboard'),request('/api/paper/orders?limit=20')]);
  window.__qxAiOrders=Array.isArray(history.orders)?history.orders:[];
  render({...account,totalTradeCount:history.totalTradeCount});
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
 if(address!==sessionAddress){const oldToken=token;token=null;sessionAddress='';lastVersion=-1;if(oldToken)fetch(API+'/api/auth/logout',{method:'POST',headers:{authorization:'Bearer '+oldToken,accept:'application/json'}}).catch(()=>{});}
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