import {solve} from './solver.mjs';
import {chainPlan} from './chain.mjs';
import {loadIndex} from './position-index.mjs';
let library;

function describeSave(state,plan){
  if(!plan.steps.length || 'save' in plan)return plan;
  const visible=state.piece+state.queue, stream=visible+(plan.tail??'');
  let cursor=0,held=state.hold?-1:null;
  for(const step of plan.steps){
    if(step.hold){const previous=cursor;if(held===null)cursor++;held=previous;}
    cursor++;
  }
  const index=held??cursor;
  return {...plan,save:index===-1?state.hold:stream[index]??null,
    saveAssumed:index>=visible.length,virtualSave:held===null};
}

export async function planPosition(state,partial=()=>{}){
  library??=Promise.all([loadIndex(),fetch(new URL('./openers.json',import.meta.url)).then(r=>r.json())]).catch(()=>null);
  const index=await library;
  const move=state.bag && index && chainPlan(state,...index);
  return describeSave(state,move || solve(state,plan=>partial(describeSave(state,plan))));
}