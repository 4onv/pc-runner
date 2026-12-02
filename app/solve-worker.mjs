import {planPosition} from './solver/planner.mjs';

self.onmessage = async ({data:{id,state}}) => {
  try {
    const plan = await planPosition(state);
    self.postMessage({id,plan});
  } catch (error) {
    self.postMessage({id,error:error.message || 'The solver could not finish this move.'});
  }
};
