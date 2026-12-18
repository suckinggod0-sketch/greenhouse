import { afterEach, expect, test, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BG_DEFAULT, setBg } from '../src/renderer/src/greenhouse-v2/bgfx';
import { V2App } from '../src/renderer/src/greenhouse-v2/V2App';
import { createSampleSource } from '../src/renderer/src/greenhouse-v2/source';
import { resetUiCache, setUi } from '../src/renderer/src/greenhouse-v2/ui';
import { cycle, mountRune } from '../src/renderer/src/greenhouse-v2/runeScene';

afterEach(()=>{
  localStorage.removeItem('gh2-ui');
  resetUiCache();
  setBg({...BG_DEFAULT});
});

test('the moving front changes source every cycle and follows a double beat',()=>{
  const first=cycle(7.75,0), second=cycle(8.28,0);
  expect(first.beat).toBeGreaterThan(.96);
  expect(second.beat).toBeGreaterThan(.5);
  expect(second.beat).toBeLessThan(first.beat);
  expect(cycle(9,0).front).toBeGreaterThan(second.front);
  expect([0,8.6,17.2,25.8].map(t=>cycle(t,0).source)).toEqual([0,1,2,0]);
  expect(cycle(3,.8).beat).toBe(.8);
});

test('the mesh renders three indexed layers and one poster pass, then releases GPU objects',()=>{
  const mock:Record<string,unknown>={
    getShaderParameter:()=>true,getProgramParameter:()=>true,
    createShader:()=>({}),createProgram:()=>({}),createBuffer:()=>({}),
    createTexture:()=>({}),createFramebuffer:()=>({}),createRenderbuffer:()=>({}),
    getUniformLocation:(_:unknown,key:string)=>key,FRAMEBUFFER_COMPLETE:1,
    checkFramebufferStatus:()=>1,drawElements:vi.fn(),drawArrays:vi.fn(),uniform1f:vi.fn(),
    deleteProgram:vi.fn(),deleteBuffer:vi.fn(),deleteTexture:vi.fn(),
    deleteFramebuffer:vi.fn(),deleteRenderbuffer:vi.fn()
  };
  const gl=new Proxy(mock,{get:(target,key:string)=>target[key]??(()=>{})}) as unknown as WebGLRenderingContext;
  const effect=mountRune(gl,{} as WebGLBuffer);
  effect.draw(720,480,null,3,true,true,false,0);
  expect(mock.drawElements).toHaveBeenCalledTimes(3);
  expect(vi.mocked(gl.drawElements).mock.calls.map(args=>args[1])).toEqual([59616*3,33696*3,13824*3]);
  expect(mock.drawArrays).toHaveBeenCalledTimes(1);
  expect(mock.uniform1f).toHaveBeenCalledWith('light',1);
  effect.draw(400,350,null,4,false,false,true,.61);
  expect(mock.uniform1f).toHaveBeenCalledWith('light',0);
  expect(mock.uniform1f).toHaveBeenCalledWith('beat',.61);
  effect.dispose();
  expect(mock.deleteBuffer).toHaveBeenCalledTimes(6);
  expect(mock.deleteProgram).toHaveBeenCalledTimes(2);
  expect(mock.deleteTexture).toHaveBeenCalledTimes(1);
  expect(mock.deleteFramebuffer).toHaveBeenCalledTimes(1);
  expect(mock.deleteRenderbuffer).toHaveBeenCalledTimes(1);
});

test.each(['ultra_low','low','medium'] as const)('stale rune settings revert to flow and network on %s',async perf=>{
  localStorage.setItem('gh2-ui',JSON.stringify({perf,homeMode:'rune'}));
  resetUiCache();
  setBg({...BG_DEFAULT,style:'wildrune'});
  const {container}=render(<V2App source={createSampleSource()}/>);
  await screen.findByText('文献库鸟瞰');
  expect(container.querySelector('.wall')).toHaveAttribute('data-art','flow');
  expect(screen.getByRole('button',{name:'狂野符文'})).toBeDisabled();
  expect(container.querySelector('.hexcore')).toBeNull();
  expect(screen.getByRole('button',{name:'星图网络'})).toHaveAttribute('aria-pressed','true');
  if(perf!=='medium')expect(container.querySelector('.wall canvas')).toBeNull();
});
test.each(['high','ultra'] as const)('only the Hexcore opens for rune on %s, lowering quality exits both',async perf=>{
  act(()=>setUi({perf,theme:'light',homeMode:'rune'}));
  setBg({...BG_DEFAULT,style:'wildrune'});
  const user=userEvent.setup();
  const {container}=render(<V2App source={createSampleSource()}/>);
  await screen.findByText('文献库鸟瞰');
  expect(container.querySelector('.wall')).toHaveAttribute('data-art','wildrune');
  expect(screen.getByRole('region',{name:'海克斯核心'})).toBeInTheDocument();
  expect(screen.queryByText('知识分布')).toBeNull();
  expect(container.querySelector('.rune-map,.rune-controls,.rune-switch')).toBeNull();
  const day=screen.getByAltText('海克斯核心静帧').getAttribute('src');
  await user.click(screen.getByRole('button',{name:'夜景'}));
  expect(screen.getByAltText('海克斯核心静帧').getAttribute('src')).not.toEqual(day);
  act(()=>setUi({perf:'medium'}));
  expect(container.querySelector('.hexcore')).toBeNull();
  expect(container.querySelector('.wall')).toHaveAttribute('data-art','flow');
});
