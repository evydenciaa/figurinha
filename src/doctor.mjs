import {doctor} from './engine.mjs'; const r=await doctor(); console.log(JSON.stringify(r,null,2)); if(!r.ok)process.exitCode=1;
