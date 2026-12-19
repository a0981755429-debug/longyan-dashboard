const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname,"Code.gs"),"utf8"),ctx);
function runIntegrationTests(run){
  const keys=["todo","mtg","cal","doc","ev","lunar","rec"], t=1800000000000, m=60000;
  let tests=0;
  const check=(v,label)=>{if(!v)throw Error(label)};
  function fixture(){
    const props=new Map(),calls={dispatch:0,notify:0,body:""};
    const tick=(now,opt={})=>run({now,live:false,get:k=>props.get(k),set:(k,v)=>props.set(k,v),del:k=>props.delete(k),readMeta:()=>{if(opt.metaDown)throw Error();return {at:new Date(now-(opt.age??0)*m).toISOString(),sheets:Object.fromEntries(keys.map(k=>[k,{status:(opt.bad||[]).includes(k)?"fallback":"ok"}]))}},readRuns:()=>{if(opt.apiDown)throw Error();return [{status:opt.active?"in_progress":"completed"}]},dispatch:()=>{calls.dispatch++;if(opt.dispatchFail)throw Error()},notify:(s,b)=>{calls.notify++;calls.body=b;if(opt.mailFail)throw Error()},log:()=>{}});
    return {props,calls,tick};
  }
  let f=fixture();f.tick(t,{age:90});check(f.calls.dispatch===0,"90 boundary");tests++;
  f=fixture();f.tick(t,{age:91});f.tick(t+30*m,{age:121});check(f.calls.dispatch===1,"cooldown");tests++;
  f=fixture();f.tick(t,{age:241,active:true});check(f.calls.dispatch===0&&f.calls.notify===1,"active");tests++;
  f=fixture();f.tick(t,{age:240});check(f.calls.notify===0,"240 boundary");tests++;
  f=fixture();f.tick(t,{bad:keys});f.tick(t+240*m,{bad:keys});check(f.calls.notify===0,"incident boundary");f.tick(t+270*m,{bad:keys});check(f.calls.notify===1&&f.calls.body.includes("7/7 異常"),"group all");tests++;
  f.tick(t+300*m,{bad:keys});check(f.calls.notify===1,"dedup");tests++;
  f.tick(t+330*m);f.tick(t+360*m,{bad:["cal"]});f.tick(t+630*m,{bad:["cal"]});check(f.calls.notify===2,"reset");tests++;
  f=fixture();f.tick(t,{metaDown:true,apiDown:true});f.tick(t+270*m,{metaDown:true,apiDown:true});check(f.calls.notify===1&&f.calls.dispatch===0&&f.calls.body.includes("GitHub API 無法讀取"),"both unavailable");tests++;
  f=fixture();f.tick(t,{age:241,apiDown:true});check(f.calls.dispatch===0&&f.calls.notify===1,"api down stale site");tests++;
  f=fixture();f.tick(t,{bad:keys});f.tick(t+270*m,{bad:keys,age:241,mailFail:true});check(f.calls.dispatch===1&&f.calls.notify===1&&!f.props.get("TEST_SOURCE_cal_ALERTED"),"failed mail no ack");f.tick(t+300*m,{bad:keys,age:271});check(f.calls.notify===2&&f.calls.dispatch===1&&f.props.get("TEST_SOURCE_cal_ALERTED")==="1","mail retry");tests++;
  f=fixture();f.tick(t,{age:241,dispatchFail:true});check(f.calls.notify===1&&f.calls.body.includes("補救請求失敗"),"dispatch failure independent alert");tests++;
  f=fixture();f.tick(t,{age:241});check(f.calls.body.includes("模擬提出更新請求"),"no false success");tests++;
  f=fixture();f.tick(t,{bad:["cal"]});f.tick(t+270*m,{bad:["cal"]});f.tick(t+300*m,{bad:["cal","doc"]});f.tick(t+570*m,{bad:["cal","doc"]});check(f.calls.notify===2&&f.calls.body.includes("04 申辦文書"),"later incident");tests++;
  return tests;
}
console.log("Passed integration scenarios:",runIntegrationTests(ctx.runWatchdog));
