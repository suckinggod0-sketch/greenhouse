import { useState } from 'react';
import type { GreenhouseConfig, GreenhouseConfigUpdate, GreenhousePreset } from '../../../shared/contracts';
import { setUi } from './ui';
import { PRESET_OPTIONS } from './vocab';

type Props = {
  config: GreenhouseConfig;
  chooseFolder?(title?: string): Promise<string | null>;
  onFinish(update: GreenhouseConfigUpdate): Promise<void>;
};

export function OnboardingModal({ config, chooseFolder, onFinish }: Props) {
  const [notesDir, setNotesDir] = useState(config.notesDir || config.suggestedNotesDir);
  const [vaultDir, setVaultDir] = useState(config.vaultDir || '');
  const [preset, setPreset] = useState<GreenhousePreset>(config.preset || 'academic');
  const [showVault, setShowVault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const pickNotes = () => {
    if (!chooseFolder) return;
    void chooseFolder('选择笔记文件夹').then(dir => { if (dir) setNotesDir(dir); });
  };
  const pickVault = () => {
    if (!chooseFolder) return;
    void chooseFolder('选择原文件（PDF）文件夹').then(dir => { if (dir) setVaultDir(dir); });
  };

  const submit = () => {
    if (busy) return;
    if (!notesDir.trim()) { setErr('先选一个存放笔记的文件夹'); return; }
    setBusy(true);
    setErr('');
    setUi({ preset });
    void onFinish({
      notesDir: notesDir.trim(),
      ...(vaultDir.trim() ? { vaultDir: vaultDir.trim() } : {}),
      preset,
      onboarded: true
    }).catch(error => {
      setErr(error instanceof Error ? error.message : String(error));
    }).finally(() => setBusy(false));
  };

  return (
    <div className="modal-bg onboard-bg" role="dialog" aria-modal="true" aria-labelledby="onboard-title">
      <div className="modal onboard">
        <h2 id="onboard-title">欢迎来到温室</h2>
        <p className="lead">选好你的笔记放在哪、平时用来干什么，马上就能开始。以后在「设置」里随时都能改。</p>

        <div className="ob-sec">
          <h3>1. 笔记放在哪个文件夹</h3>
          <p className="note">所有内容都会存成普通 .md 文件（Obsidian 也能直接打开）。如果你以前已经用过温室，直接选回旧的「温室笔记」文件夹就行，原文件不会丢。</p>
          <div className="ob-path">
            <code>{notesDir}</code>
            <button type="button" className="btn" onClick={pickNotes}>选择文件夹</button>
          </div>
          <button type="button" className="ob-more" onClick={() => setShowVault(v => !v)}>
            {showVault ? '收起原文件文件夹' : '我有单独存放 PDF 原文的文件夹（可选）'}
          </button>
          {showVault ? (
            <div className="ob-path">
              <code>{vaultDir || '（未单独指定，默认和笔记同级）'}</code>
              <button type="button" className="btn" onClick={pickVault}>选择文件夹</button>
            </div>
          ) : null}
        </div>

        <div className="ob-sec">
          <h3>2. 你平时主要用温室做什么</h3>
          <div className="cards2 ob-presets" role="group" aria-label="使用模式">
            {PRESET_OPTIONS.map(opt => (
              <button key={opt.id} type="button" className="opt" aria-pressed={preset === opt.id} onClick={() => setPreset(opt.id)}>
                <b>{opt.title}</b>
                <small>{opt.desc}</small>
              </button>
            ))}
          </div>
        </div>

        {err ? <p className="ob-err" role="alert">{err}</p> : null}

        <div className="ob-foot">
          <button type="button" className="btn pri" disabled={busy} onClick={submit}>{busy ? '正在准备…' : '进入温室'}</button>
        </div>
      </div>
    </div>
  );
}
