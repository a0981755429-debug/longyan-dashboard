const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const html=fs.readFileSync(__dirname+'/../diandeng/index.html','utf8');
function fixture(initial=null){
  const button={disabled:false,textContent:'送出報名',id:'submitBtn'},input={disabled:false,id:'cName'};
  const controls=[button,input],storage=new Map(initial?[['longyan-lamp-pending-v2',initial]]:[]);
  const calls=[],queue=[],errors=[],done=[];
  const ctx={CFG:{endpoint:'http://mock.invalid'},state:()=>({ok:true}),$:(id)=>id==='submitBtn'?button:{querySelectorAll:()=>controls},
    window:{crypto:crypto.webcrypto},Uint8Array,sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    fetch:async(url,opt)=>{calls.push(opt);const val=queue.shift();if(val instanceof Error)throw val;return {json:async()=>val};},
    alertErr:m=>errors.push(m),showDone:(r,b)=>done.push({r,b})};
  const declarations=html.slice(html.indexOf('  var pendingBody ='),html.indexOf('  var SHICHEN ='));
  const send=html.slice(html.indexOf('  function send(body)'),html.indexOf('  // ===== LINE 內開啟'));
  vm.runInNewContext(declarations+'\n'+send,ctx);
  const body={protocol:2,year:116,expectedTotal:300,quote:[{code:'p2',name:'光明燈',price:300}],contact:{name:'模擬',phone:'0000000000'},people:[{name:'模擬甲',lamps:['p2']}]};
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  return {ctx,body,button,input,storage,calls,queue,errors,done,flush,send:async(b=body)=>{ctx.send(b);await flush();}};
}
test('前端確認後端協定，舊後端不送出報名；之後沿用原識別碼',async()=>{
  const f=fixture();f.queue.push({ok:true,year:116});await f.send();
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].method,'GET');assert.match(f.errors.at(-1),/尚未送出/);
  const id=f.storage.get('longyan-lamp-pending-v2');
  f.queue.push({submissionProtocol:2},{ok:true,id:'L116-0001',total:300});await f.send();
  assert.equal(JSON.parse(f.calls[2].body).requestId,id);assert.equal(f.done.length,1);assert.equal(f.storage.size,0);
});
test('網路回應遺失後同一請求重送，不保存姓名電話，保留原表單而不另建新單',async()=>{
  const f=fixture();f.queue.push({submissionProtocol:2},new Error('timeout'));await f.send();
  const first=f.calls[1].body;
  const id=JSON.parse(first).requestId;assert.match(id,/^[0-9a-f-]{36}$/);
  assert.equal(f.input.disabled,true);assert.equal(f.button.textContent,'核對前次報名');assert.match(f.errors.at(-1),/請勿另建新單/);
  assert.deepEqual([...f.storage.values()],[id]);
  f.queue.push({submissionProtocol:2},{ok:true,id:'L116-0001',duplicate:true,total:300});
  await f.send({...f.body,contact:{name:'修改',phone:'9999999999'}});
  assert.equal(f.calls[3].body,first);assert.equal(f.done[0].r.duplicate,true);assert.equal(f.storage.size,0);
});
test('明確拒絕才解除鎖定，下一筆可重新確認新價目',async()=>{
  const f=fixture();f.queue.push({submissionProtocol:2},{ok:false,code:'rejected',error:'金額已變更'});
  await f.send();assert.equal(f.storage.size,0);assert.equal(f.input.disabled,false);assert.equal(f.button.textContent,'送出報名');
  assert.equal(f.errors.at(-1),'金額已變更');assert.equal(f.done.length,0);
});
test('伺服器未確認保留原編號及識別碼，重新開啟分頁沿用同一識別碼',async()=>{
  const id=crypto.randomUUID(),f=fixture(id);
  f.queue.push({submissionProtocol:2},{ok:false,code:'unconfirmed',id:'L116-0001',error:'報名待核對'});
  await f.send();assert.equal(JSON.parse(f.calls[1].body).requestId,id);assert.match(f.errors.at(-1),/L116-0001/);assert.equal(f.storage.get('longyan-lamp-pending-v2'),id);
});
test('確認報名時帶入每項燈價與年度，已尋回原單不再要求重複繳款',()=>{
  assert.match(html,/protocol: 2, year: CFG.year/);
  assert.match(html,/body\.quote=Array\.from\(chosen\.values\(\)\);body\.expectedTotal=expectedTotal/);
  assert.match(html,/res\.duplicate\) p = '已找到原報名紀錄。請核對原登記與繳費狀態，不要重複繳款/);
});
