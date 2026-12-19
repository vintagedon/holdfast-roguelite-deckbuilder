import {it,expect} from "vitest";
import {CampaignStepper} from "../campaignStepper";
import {loadGameDataFromPath} from "../loader.node";
import {config,offset} from "../tempo";

const data=await loadGameDataFromPath("../data");
it("keeps the board, roster and non-Speed allocations paired",()=>{
  const seen=new Set<number>();
  for(let seed=1;seed<=40;seed++) {
    const a=new CampaignStepper(seed,data).toJSON();
    const b=new CampaignStepper(seed,data,"speed").toJSON();
    expect(b.state).toEqual(a.state);
    expect(b.rng).toEqual(a.rng);
    b.enemyRegistry.forEach((foe,i)=>{
      const [lo,hi]=config.bands[foe.ai_heuristic_tag];
      const speed=foe.base_stats.Speed/1000;
      expect(speed>=lo&&speed<=hi).toBe(true);
      seen.add(speed);
      foe.base_stats.Speed=a.enemyRegistry[i].base_stats.Speed;
      expect(foe).toEqual(a.enemyRegistry[i]);
    });
  }
  expect([...seen]).toEqual(expect.arrayContaining([65,85,105,125]));
  expect([2,3,4,5,6,7].map(n=>n+offset(n*1000)/1000)).toEqual([3,3,4,4,5,5]);
});
