import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { V2App } from '../src/renderer/src/greenhouse-v2/V2App';
import { createSampleSource } from '../src/renderer/src/greenhouse-v2/source';
import { BG_DEFAULT, setBg } from '../src/renderer/src/greenhouse-v2/bgfx';
import { resetUiCache } from '../src/renderer/src/greenhouse-v2/ui';

afterEach(() => {
  localStorage.removeItem('gh2-ui');
  localStorage.removeItem('gh2-bg3');
  resetUiCache();
  setBg({ ...BG_DEFAULT });
});

test('onboarding modal shows when onboarded is false and saves folder + preset', async () => {
  const user = userEvent.setup();
  const base = createSampleSource(undefined, { onboarded: false, chosenFolder: 'E:\\NewStudyNotes' });
  const setSpy = vi.fn(base.greenhouseConfigSet!);
  const loadSpy = vi.fn(base.greenhouseV2Load);
  const source = { ...base, greenhouseConfigSet: setSpy, greenhouseV2Load: loadSpy };

  render(<V2App source={source} />);
  const dialog = await screen.findByRole('dialog', { name: '欢迎来到温室' });
  await user.click(within(dialog).getByRole('button', { name: '选择文件夹' }));
  expect(within(dialog).getByText('E:\\NewStudyNotes')).toBeInTheDocument();

  await user.click(within(dialog).getByRole('button', { name: /^通用学习/ }));
  await user.click(within(dialog).getByRole('button', { name: '进入温室' }));

  await waitFor(() => expect(screen.queryByRole('dialog', { name: '欢迎来到温室' })).toBeNull());
  expect(setSpy).toHaveBeenCalledWith({
    notesDir: 'E:\\NewStudyNotes',
    vaultDir: expect.any(String),
    preset: 'learning',
    onboarded: true
  });
  expect(loadSpy).toHaveBeenCalledTimes(2);
  expect(screen.getByText('知识库鸟瞰')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /资料库/ })).toBeInTheDocument();
});

test('preset switching updates academic, learning and custom vocabulary immediately', async () => {
  const user = userEvent.setup();
  render(<V2App source={createSampleSource()} />);
  await screen.findByText('文献库鸟瞰');

  await user.click(screen.getByRole('button', { name: '设置' }));
  await user.click(screen.getByRole('button', { name: /^通用学习/ }));
  expect(screen.getByRole('button', { name: /资料库/ })).toBeInTheDocument();
  expect(screen.getByText('白板 · 主题')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: /^自定义/ }));
  fireEvent.change(screen.getByRole('textbox', { name: '自定义分组名称' }), { target: { value: '模块' } });
  fireEvent.change(screen.getByRole('textbox', { name: '自定义条目名称' }), { target: { value: '案例' } });
  fireEvent.change(screen.getByRole('textbox', { name: '自定义笔记名称' }), { target: { value: '拆解' } });
  expect(screen.getByRole('button', { name: /案例库/ })).toBeInTheDocument();
  expect(screen.getByText('白板 · 模块')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: '鸟瞰' }));
  expect(screen.getByText('案例库鸟瞰')).toBeInTheDocument();
});

test('settings files section can switch notes folder and reload library', async () => {
  const user = userEvent.setup();
  const base = createSampleSource(undefined, { chosenFolder: 'E:\\SwitchedNotes' });
  const chooseSpy = vi.fn(base.greenhouseChooseFolder!);
  const setSpy = vi.fn(base.greenhouseConfigSet!);
  const loadSpy = vi.fn(base.greenhouseV2Load);
  const source = { ...base, greenhouseChooseFolder: chooseSpy, greenhouseConfigSet: setSpy, greenhouseV2Load: loadSpy };

  render(<V2App source={source} />);
  await screen.findByText('文献库鸟瞰');
  await user.click(screen.getByRole('button', { name: '设置' }));
  await user.click(screen.getByRole('button', { name: '文件位置' }));

  const switchButtons = screen.getAllByRole('button', { name: '更换文件夹' });
  await user.click(switchButtons[0]!);

  await waitFor(() => expect(setSpy).toHaveBeenCalledWith({ notesDir: 'E:\\SwitchedNotes', onboarded: true }));
  expect(chooseSpy).toHaveBeenCalledWith('选择笔记文件夹');
  expect(loadSpy).toHaveBeenCalledTimes(2);
  expect(screen.getAllByText('E:\\SwitchedNotes').length).toBeGreaterThanOrEqual(2);
});
