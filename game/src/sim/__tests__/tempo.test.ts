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

import {CombatStepper} from "../combatStepper";
import {createCombatEntity} from "../turnOrder";
import {AggressiveAI} from "../strategies";
function actor(id:string,player:boolean,card:string,speed=100){
  return createCombatEntity({id,name:id,is_player:player,card_pool:[card],
    base_stats:{HP:100000,Defense:5000,Power:0,Speed:speed*1000,Energy:3000}});
}
function duel(attack:string,speed=90){
  return new CombatStepper([actor("hero",true,"phalanx_01",110)],[actor("foe",false,attack,speed)],data.cards_by_id,{profile:"plans"});
}
it("isolates private hands and suggestions across two attack plans and a one-use reveal",()=>{
  const a=duel("arcane_strike_01"), b=duel("frost_bolt_01");
  a.advance();b.advance();
  expect(a.forecasts()).toEqual(b.forecasts());
  const prior=a.toJSON();
  const suggestion=a.recommend(new AggressiveAI());
  expect(suggestion).toEqual(b.recommend(new AggressiveAI()));
  a.previewPlay(a.capture(0),"hero");
  expect(a.toJSON()).toEqual(prior);
  const old=a.capture();
  expect(a.reveal("foe",old).ok).toBe(true);
  expect(a.reveal("foe",old).ok).toBe(false);
  expect(a.forecasts()[0].effects).toEqual([{id:"hero",delta:-10000,hp:90000}]);
  expect(a.recommend(new AggressiveAI())).toEqual(suggestion);
  a.playCard(a.capture(0),"hero");
  expect(a.forecasts()[0].effects).toEqual([{id:"hero",delta:0,hp:100000}]);
  a.endTurn(a.capture());a.advance();
  expect(a.forecasts()).toEqual([]);
  const ev=a.advance().events;
  expect(ev).toContainEqual(expect.objectContaining({type:"hp",damageRaw:0}));
});
it("reserves exact hands after discards regardless of unrelated RNG",()=>{
  const b=duel("arcane_strike_01",120);
  b.advance();b.advance();b.advance();
  const save=b.toJSON();
  const expected=save.plans!.foe.refill;
  expect(expected?.length).toBeGreaterThan(0);
  const c=CombatStepper.fromJSON(save,data.cards_by_id);
  while(c.currentActor!=="foe") {
    if(c.currentActor)c.endTurn(c.capture());else c.advance();
  }
  expect(c.snapshot().entities[1].hand).toEqual(expected);
});

it.each([
  ["pass",[0,0]], ["split",[1000,1000]], ["stack",[5000,0]], ["card",[12000,1000]]
] as const)("confirms the worked hazard once · %s",(line,expected)=>{
  const heroes=["a","b"].map(id=>actor(id,true,line==="card"?"phalanx_01":"arcane_strike_01"));
  heroes.forEach(a=>a.base_stats.HP=12000);
  let b=new CombatStepper(heroes,[],data.cards_by_id,{profile:"tempo",difficulty:3,
    environment:{terms:[],id:"environment",ct:0,remaining:2}});
  const restore=()=>{b=CombatStepper.fromJSON(JSON.parse(JSON.stringify(b)),data.cards_by_id);};
  expect(b.wounds().map(r=>r.loss)).toEqual([15000,15000]);
  for(const a of heroes){
    restore();b.advance();restore();
    if(line==="card"&&a.id==="a"){
      expect(b.playCard(b.capture(0),"a").ok).toBe(true);
      restore();
      expect(b.brace(b.capture(),"a").ok).toBe(false);
      b.endTurn(b.capture());
    }else if(line==="pass")b.endTurn(b.capture());
    else expect(b.brace(b.capture(),line==="stack"?"a":a.id).ok).toBe(true);
  }
  restore();
  expect(b.wounds().map(r=>r.after)).toEqual(expected);
  expect(b.legal()).toEqual([{kind:"impact"}]);
  b.advance();restore();
  expect(b.snapshot().entities.map(e=>e.current_hp)).toEqual(expected);
  expect(b.advance().ok).toBe(false);
  expect(b.outcome).toBe(line==="pass"?"defeat":"victory");
});
