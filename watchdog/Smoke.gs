// 獨立唯讀驗收：只需貼上此檔即可執行，無憑證、郵件、排程或部署。
function watchdogSmokeCheck(read,now){
  const result={mode:"READ_ONLY_SMOKE",meta:"FAILED",github:"FAILED",ageMinutes:null,abnormalSources:null,activeRuns:null};
  const keys=["todo","mtg","cal","doc","ev","lunar","rec"];
  try{
    const m=read("https://a0981755429-debug.github.io/longyan-dashboard/data/meta.json?t="+now,{});
    const age=(now-Date.parse(m.at))/60000;
    if(!Number.isFinite(age)||age<0||!m.sheets||keys.some(k=>!m.sheets[k]||!["ok","failed","fallback"].includes(m.sheets[k].status)))throw Error("Invalid metadata");
    result.meta="OK";result.ageMinutes=Math.floor(age);result.abnormalSources=keys.filter(k=>m.sheets[k].status!=="ok");
  }catch(e){result.metaError=String(e.message||e).slice(0,100);}
  try{
    const r=read("https://api.github.com/repos/a0981755429-debug/longyan-dashboard/actions/workflows/deploy.yml/runs?branch=main&per_page=100",{Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"});
    if(!Array.isArray(r.workflow_runs)||r.workflow_runs.some(x=>!x||typeof x.status!=="string"))throw Error("Invalid workflow response");
    result.github="OK";result.activeRuns=r.workflow_runs.filter(x=>x.status!=="completed").length;
  }catch(e){result.githubError=String(e.message||e).slice(0,100);}
  return result;
}

function watchdogSmokeTest(){
  const read=(url,headers)=>{
    const response=UrlFetchApp.fetch(url,{method:"get",headers,muteHttpExceptions:true,followRedirects:false});
    if(response.getResponseCode()!==200)throw Error("HTTP "+response.getResponseCode());
    return JSON.parse(response.getContentText());
  };
  const result=watchdogSmokeCheck(read,Date.now());
  console.log(JSON.stringify(result,null,2));
  if(result.meta!=="OK"||result.github!=="OK")throw Error("Read-only connectivity check failed; see execution log");
  return result;
}
