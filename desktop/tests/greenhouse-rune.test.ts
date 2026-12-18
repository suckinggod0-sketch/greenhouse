import {expect,test} from 'vitest';
import {projectFins,pickFin,closeUp} from '../src/renderer/src/greenhouse-v2/finProjection';

test('the projected silhouette has four distinct accessible topic anchors throughout a turn',()=>{
  const last:number[]=[];
  for(let step=0;step<360;step++){
    const all=projectFins([step*Math.PI/180,0,9.94,0,.09],36+step/5,4.1,926,766);
    const used=new Set<number>();
    [[152,128],[747,128],[110,638],[816,638]].forEach(([x,y],i)=>{
      const fin=pickFin(all,x,y,926,766,last[i],used);
      expect(fin).toBeDefined();
      last[i]=fin!.id;
      expect(closeUp(fin!.id,!!(i%2),2)[2]).toBeLessThan(closeUp(fin!.id,!!(i%2),1)[2]);
    });
    expect(used.size).toBe(4);
  }
});
