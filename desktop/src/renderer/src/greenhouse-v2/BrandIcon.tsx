// 温室的标志（图标方案 C「细胞网」）：深绿圆角方块里六片花瓣围着一个圆。安装包和窗口的 .ico 也是从这张图生成的（build/make-icon.mjs）。
export const BRAND_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="4" y="4" width="92" height="92" rx="24" fill="#0b3a29"/><g fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round">'
  + [0, 60, 120, 180, 240, 300].map(a => `<ellipse cx="50" cy="35" rx="11" ry="13.5" transform="rotate(${a} 50 50)"/>`).join('')
  + '<circle cx="50" cy="50" r="8.5"/></g></svg>';

export function BrandIcon({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <rect x="4" y="4" width="92" height="92" rx="24" fill="#0b3a29" />
      <g fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round">
        {[0, 60, 120, 180, 240, 300].map(a => <ellipse key={a} cx="50" cy="35" rx="11" ry="13.5" transform={`rotate(${a} 50 50)`} />)}
        <circle cx="50" cy="50" r="8.5" />
      </g>
    </svg>
  );
}
