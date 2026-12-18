import type { GreenhouseAPI } from '../../shared/contracts';
import { V2App, type WindowControls } from './greenhouse-v2/V2App';

function windowControls(bridge: GreenhouseAPI | undefined): WindowControls | undefined {
  if (!bridge) return undefined;
  return {
    close: () => void bridge.windowClose(),
    minimize: () => void bridge.windowMinimize(),
    toggleMaximize: () => void bridge.windowToggleMaximize()
  };
}

/** 独立版温室入口：连接本地后端时读写笔记文件夹；纯浏览器预览时使用示例数据 */
export function Root({ bridge = window.greenhouse ?? window.focusButler }: { bridge?: GreenhouseAPI }) {
  const controls = windowControls(bridge);
  const v2 = bridge && typeof bridge.greenhouseV2Load === 'function' ? bridge : undefined;
  return (
    <V2App
      {...(controls ? { windowControls: controls } : {})}
      {...(v2 ? { source: v2 } : {})}
    />
  );
}
