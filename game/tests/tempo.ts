import {readFileSync} from "node:fs";
import {loadGameDataFromPath} from "../src/sim/loader.node";
import {CampaignStepper} from "../src/sim/campaignStepper";
import {compareTrace} from "../src/sim/replay";
import {runCampaign} from "../src/sim/campaign";
import assert from "node:assert/strict";

const data=await loadGameDataFromPath("../data");
for(const line of readFileSync(process.argv[2],"utf8").trim().split("\n")){
  const {profile,seed,policy,trace,win}=JSON.parse(line);
  console.log({profile,seed,policy,frames:trace.length,win});
  const actual:any[]=[];
  if(policy.endsWith("AI")){
    const r=runCampaign(seed,data,policy.slice(0,-2).toLowerCase(),{profile,trace:actual});
    compareTrace(trace,actual);
    assert.equal(r.victory,win);
  }
  let s=new CampaignStepper(seed,data,profile);
  const seen=[s.diagnosticFrame];
  for(let i=1;i<trace.length;i++){
    const c=trace[i].cmd;
    const cmd=s.legal()[0]?.kind==="advance"?{kind:"advance"}:c;
    if(policy==="Review")assert.deepEqual(s.recommend(),cmd,"recommendation "+i);
    const ticket=s.capture(cmd.slot);
    const result=s.submit(cmd,ticket);
    if(!result.ok)throw Error(i+" "+JSON.stringify(cmd)+" "+result.reason);
    const rev=s.revision;
    assert.equal(s.submit(cmd,ticket).ok,false);
    assert.equal(s.revision,rev);
    seen.push(s.diagnosticFrame);
    if(i%20===0)compareTrace(trace.slice(i-19,i+1),seen.slice(i-19,i+1));
  }
  compareTrace(trace,seen);
  assert.equal(s.state.victory,win);
}
