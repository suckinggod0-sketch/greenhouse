import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test } from 'vitest';
import { V2App } from '../src/renderer/src/greenhouse-v2/V2App';
import { createSampleSource } from '../src/renderer/src/greenhouse-v2/source';
import { fromSnapshot } from '../src/renderer/src/greenhouse-v2/model';
import SAMPLE from '../src/renderer/src/greenhouse-v2/garden-demo.json';
import { BG_DEFAULT, COMP, getBg, readBg, SCENE, setBg } from '../src/renderer/src/greenhouse-v2/bgfx';
import { getUi, isSaveKey, readUi, resetUiCache, scopeQuestions, setUi, UI_DEFAULT } from '../src/renderer/src/greenhouse-v2/ui';
import { BRAND_SVG } from '../src/renderer/src/greenhouse-v2/BrandIcon';

afterEach(() => {
  localStorage.removeItem('gh2-ui');
  localStorage.removeItem('gh2-bg3');
  resetUiCache();
  setBg({ ...BG_DEFAULT });
});

const sample = () => fromSnapshot(structuredClone(SAMPLE) as never);

test('settings are sanitised when read back; eye care and page reading are on by default', () => {
  expect(readUi()).toEqual(UI_DEFAULT);
  expect(UI_DEFAULT).toMatchObject({ eye: true, read: 'page', pack: 'today', theme: 'dark' });
  localStorage.setItem('gh2-ui', JSON.stringify({ theme: 'pink', fs: 99, lh: 1.234, font: '不存在', pack: 'recent3', eye: 'yes' }));
  expect(readUi()).toEqual({ ...UI_DEFAULT, fs: 20, lh: 1.5, pack: 'recent3' });
  localStorage.setItem('gh2-bg3', JSON.stringify({ style: 'bands', speed: 9, blur: -3, hue: 'red', disp: 0.5 }));
  expect(readBg()).toEqual({ ...BG_DEFAULT, speed: 2, blur: 0, disp: 0.5 });
});

test('pack scope: today, the last 3 readings with questions, or everything', () => {
  const m = sample();
  expect(scopeQuestions(m, 'today').map(q => q.id)).toEqual(['q2']);
  expect(scopeQuestions(m, 'all').map(q => q.id).sort()).toEqual(['q1', 'q2']);
  const many = { ...m, questions: [
    ...m.questions,
    ...['a', 'b', 'c'].map((k, i) => ({ ...m.questions[1]!, id: `x${k}`, reading: `精读/R${k}`, date: `2026-10-0${i + 1}` }))
  ] };
  // 最近 3 次精读：按每次精读里最晚的问题排，老的 Ra、Rb、Rc 只留下最新的 Rc
  expect(scopeQuestions(many, 'recent3').map(q => q.id).sort()).toEqual(['q1', 'q2', 'xc']);
});

test('save key follows the setting: Ctrl+Enter by default, Enter (Shift+Enter is a new line) when chosen', () => {
  const ev = (key: string, mods: Partial<{ ctrlKey: boolean; shiftKey: boolean }> = {}) => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, ...mods });
  expect(isSaveKey(ev('Enter'))).toBe(false);
  expect(isSaveKey(ev('Enter', { ctrlKey: true }))).toBe(true);
  setUi({ send: 'enter' });
  expect(isSaveKey(ev('Enter'))).toBe(true);
  expect(isSaveKey(ev('Enter', { shiftKey: true }))).toBe(false);
});

test('shaders: one scene program per style, only the three chosen styles, glass composited for several panes', () => {
  expect(SCENE).toContain('#if SN==0');
  expect(SCENE).toContain('#if SN==2');
  expect(SCENE).not.toContain('#if SN==3');
  expect(COMP).toContain('uniform vec4 P[8]');
  expect(BRAND_SVG).toContain('<ellipse');
});

test('settings page: sections, theme and eye care switch at once, background style and colour are remembered', async () => {
  const user = userEvent.setup();
  render(<V2App source={createSampleSource()} />);
  await screen.findByText('文献库鸟瞰');
  const root = document.getElementById('gh2')!;
  expect(root).toHaveClass('eye', 'dark', 'read-page');
  // 没有 WebGL：渐变 + CSS 毛玻璃
  expect(document.querySelector('#gh2 .wall')).toHaveAttribute('data-bg', 'gradient');
  await user.click(screen.getByRole('button', { name: '设置' }));
  expect(screen.getByRole('heading', { name: '设置' })).toBeInTheDocument();
  const nav = screen.getByRole('navigation', { name: '设置分区' });
  expect(within(nav).getAllByRole('button').map(b => b.textContent)).toEqual(['外观与护眼', '阅读与批注', '提问与打包', '系统提示词', '背景与玻璃', '文件位置', '快捷键', '关于']);

  await user.click(screen.getByRole('button', { name: /^浅色/ }));
  expect(root).toHaveClass('light');
  expect(getUi().theme).toBe('light');
  await user.click(screen.getByRole('switch', { name: '护眼阅读' }));
  expect(root).not.toHaveClass('eye');
  fireEvent.change(screen.getByRole('slider', { name: '正文字号' }), { target: { value: '18' } });
  expect(root.style.getPropertyValue('--fs')).toBe('18px');
  expect(JSON.parse(localStorage.getItem('gh2-ui')!)).toMatchObject({ theme: 'light', eye: false, fs: 18 });

  await user.click(within(nav).getByRole('button', { name: '背景与玻璃' }));
  await user.click(screen.getByRole('button', { name: /半调点阵/ }));
  await user.click(screen.getByRole('button', { name: '主色 #7FB7FF' }));
  fireEvent.change(screen.getByRole('slider', { name: '模糊' }), { target: { value: '24' } });
  expect(getBg()).toMatchObject({ style: 'halftone', hue: '#7FB7FF', blur: 24 });
  expect(JSON.parse(localStorage.getItem('gh2-bg3')!)).toMatchObject({ style: 'halftone', blur: 24 });

  // 搜索跳到对应分区
  await user.type(screen.getByRole('textbox', { name: '搜索设置' }), '快捷键');
  expect(screen.getByRole('heading', { name: '快捷键' })).toBeInTheDocument();
});

test('system prompts are read from 温室笔记/提示词 and can be expanded', async () => {
  const user = userEvent.setup();
  render(<V2App source={createSampleSource()} />);
  await screen.findByText('文献库鸟瞰');
  await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true })); });
  await user.click(screen.getByRole('button', { name: '系统提示词' }));
  const item = await screen.findByText('精读提示词 v4');
  const row = item.closest('.prm') as HTMLElement;
  await user.click(within(row).getByRole('button', { name: '编辑' }));
  expect((within(row).getByRole('textbox', { name: '编辑 精读提示词 v4' }) as HTMLTextAreaElement).value).toContain('# 精读提示词 v4');
  const missing = screen.getByText('术语对照').closest('.prm') as HTMLElement;
  expect(within(missing).getByRole('button', { name: '复制' })).toBeDisabled();
});

test('reading opens as a full page by default and as a side sheet when chosen', async () => {
  const user = userEvent.setup();
  render(<V2App source={createSampleSource()} />);
  await screen.findByText('文献库鸟瞰');
  await user.click(screen.getByRole('button', { name: /论文库/ }));
  await user.click(screen.getByRole('button', { name: /^展开 温室植物/ }));
  await user.click(screen.getByText('苔藓在不同遮阴条件下的覆盖变化'));
  const sheet = await screen.findByRole('dialog', { name: '论文' });
  expect(sheet).toHaveClass('sheet', 'page');
  expect(document.querySelector('#gh2 .scrim')).toBeNull();
  act(() => setUi({ read: 'side' }));
  await waitFor(() => expect(screen.getByRole('dialog', { name: '论文' })).not.toHaveClass('page'));
  expect(document.querySelector('#gh2 .scrim')).not.toBeNull();
});
