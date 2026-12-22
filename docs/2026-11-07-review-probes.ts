// Read-only pickup probes; controlled in-memory states only. Run from repo root.
import { loadGameDataFromPath } from '../game/src/sim/loader.node.ts';
import { CampaignStepper, CampaignStepperPhase } from '../game/src/sim/campaignStepper.ts';
import { CombatStepper } from '../game/src/sim/combatStepper.ts';
import { defaultAdvance } from '../game/src/ui/flow.ts';
const data = await loadGameDataFromPath(process.cwd() + '/data');

const world = new CampaignStepper(12345, data);
let actions = 0;
try {
  while (actions < 100 && ![CampaignStepperPhase.VICTORY, CampaignStepperPhase.DEFEAT].includes(world.phase)) {
    actions++;
    defaultAdvance(world);
  }
  console.log('world_crash', JSON.stringify({actions,phase:world.phase}));
} catch (e) {
  console.log('world_crash', JSON.stringify({actions,phase:world.phase,conquered:world.state.region_states.filter(r=>r.conquered).length,activeWorldModifiers:world.state.active_world_modifiers.length,error:String(e),stack:(e as Error).stack?.split('\n').slice(0,5)}));
}

const upgraded = new CampaignStepper(42, data);
while (upgraded.phase !== CampaignStepperPhase.POST_CONQUEST_UPGRADES) defaultAdvance(upgraded);
upgraded.selectUpgrade('arcane_strike_01','1A');
const restored = CampaignStepper.fromJSON(JSON.parse(JSON.stringify(upgraded.toJSON())),data);
const actualCards = (s:CampaignStepper) => (s as any).localCards;
console.log('save_upgrade_loss', JSON.stringify({savedUpgrades:restored.state.card_upgrades_applied,beforeCard:actualCards(upgraded).arcane_strike_01,afterCard:actualCards(restored).arcane_strike_01,jsonEquality:JSON.stringify(upgraded.toJSON())===JSON.stringify(restored.toJSON())}));

const attrition = new CampaignStepper(42,data);
attrition.selectRegion(0);
attrition.selectParty(attrition.state.roster.map(c=>c.id));
while (!attrition.getCombatStepper()) attrition.completeEncounter({playerWon:true,survivors:attrition.selectedPartyIds});
const before = attrition.getCombatStepper()!.toJSON();
const players = before.entities.filter(e=>e.is_player);
players[0].base_stats.HP = 1000;
players[1].base_stats.HP = 0;
players[1].is_alive = false;
(attrition as any).combat = CombatStepper.fromJSON(before,actualCards(attrition));
attrition.completeEncounter({playerWon:true,survivors:[players[0].id]});
while(!attrition.getCombatStepper() && attrition.phase === CampaignStepperPhase.ENCOUNTER_ACTIVE) attrition.completeEncounter({playerWon:true,survivors:[players[0].id]});
console.log('attrition_loss',JSON.stringify({completedPlayers:players.map(p=>({id:p.id,hp:p.base_stats.HP,alive:p.is_alive})),suppliedSurvivors:[players[0].id],nextPhase:attrition.phase,nextPlayers:attrition.getCombatStepper()?.snapshot().entities.filter(e=>e.is_player).map(p=>({id:p.id,hp:p.base_stats.HP,alive:p.is_alive}))}));

console.log('modifier_normalization',JSON.stringify({total:data.world_deck.flatMap(c=>[...c.upside,...c.downside]).length,withoutTags:data.world_deck.flatMap(c=>[...c.upside,...c.downside]).filter(m=>m.tags===undefined).length}));
const hero = { ...data.characters[0], base_stats:{...data.characters[0].base_stats} };
const heroEntity = {id:hero.id,name:hero.name,base_stats:hero.base_stats,active_modifiers:[],ct:0,is_player:true,card_pool:['arcane_strike_01'],is_alive:true,current_energy:0,draw_pile:[],hand:[],discard_pile:[]};
const foeEntity = {...heroEntity,id:'durable-test-enemy',name:'Durable Test Enemy',is_player:false,base_stats:{...hero.base_stats,HP:1000000,Speed:10000},card_pool:[]};
const energy = new CombatStepper([heroEntity],[foeEntity],data.cards_by_id,{seed:42});
energy.advance();
const energyBefore=energy.snapshot().entities.find(e=>e.is_player)!.current_energy;
const energyActions=[];
for(let i=0;i<3;i++) {energyActions.push(energy.selectCard(0));energyActions.push(energy.selectTarget(foeEntity.id));}
console.log('energy_scale',JSON.stringify({displayBudget:energyBefore/1000,cardCost:data.cards_by_id.arcane_strike_01.energy_cost,plays:energyActions.filter(r=>r.events.some(e=>e.type==='CARD_PLAYED')).length,beforeRaw:energyBefore,afterRaw:energy.snapshot().entities.find(e=>e.is_player)!.current_energy,status:energy.snapshot().status}));
