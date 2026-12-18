import type { GreenhousePreset } from '../../../shared/contracts';
import { DEFAULT_CUSTOM_VOCAB, useUi, type UiSettings } from './ui';

export type Vocab = {
  tree: string;
  item: string;
  library: string;
  reading: string;
  readingUnit: string;
  check: string;
  overviewTitle: string;
  homeSub: string;
  libSub: string;
  inboxSub: string;
  inboxHint: string;
  newItemLabel: string;
  attachLabel: string;
};

export const PRESET_OPTIONS: { id: GreenhousePreset; title: string; desc: string }[] = [
  { id: 'academic', title: '学术科研', desc: '读论文、做精读、写综述（研究方向 / 论文 / 精读 / 核对）' },
  { id: 'learning', title: '通用学习', desc: '学课程、拆解书籍、做项目（主题 / 资料 / 笔记 / 复盘）' },
  { id: 'custom', title: '自定义', desc: '自己起名，随你的领域和习惯称呼' }
];

export function getVocab(ui: Pick<UiSettings, 'preset' | 'customVocab'>): Vocab {
  if (ui.preset === 'academic') {
    return {
      tree: '研究方向',
      item: '论文',
      library: '论文库',
      reading: '精读',
      readingUnit: '次精读',
      check: '核对',
      overviewTitle: '文献库鸟瞰',
      homeSub: '你的文献库长什么样、最近在研究什么',
      libSub: '每棵树是一叠卡片，点一下摊开，再点收起。读过的排在最上面',
      inboxSub: '只收你的精读。拖进来的 .md 先放这，挂到论文和树上之后才进白板',
      inboxHint: '把 AI 整理的精读 .md 拖到这里',
      newItemLabel: '新建一篇论文',
      attachLabel: '挂到哪篇论文'
    };
  }
  if (ui.preset === 'learning') {
    return {
      tree: '主题',
      item: '资料',
      library: '资料库',
      reading: '笔记',
      readingUnit: '次整理',
      check: '复盘',
      overviewTitle: '知识库鸟瞰',
      homeSub: '你的知识库长什么样、最近在学什么',
      libSub: '每个主题是一叠卡片，点一下摊开，再点收起。整理过的排在最上面',
      inboxSub: '拖进来的学习笔记 .md 先放这，挂到资料和主题上之后才进白板',
      inboxHint: '把 AI 整理的学习笔记 .md 拖到这里',
      newItemLabel: '新建一份资料',
      attachLabel: '挂到哪份资料'
    };
  }
  const tree = ui.customVocab.tree.trim() || DEFAULT_CUSTOM_VOCAB.tree;
  const item = ui.customVocab.item.trim() || DEFAULT_CUSTOM_VOCAB.item;
  const reading = ui.customVocab.reading.trim() || DEFAULT_CUSTOM_VOCAB.reading;
  return {
    tree,
    item,
    library: `${item}库`,
    reading,
    readingUnit: `次${reading}`,
    check: '复盘',
    overviewTitle: `${item}库鸟瞰`,
    homeSub: `你的${item}库长什么样、最近在学什么`,
    libSub: `每个${tree}是一叠卡片，点一下摊开，再点收起。整理过的排在最上面`,
    inboxSub: `拖进来的${reading} .md 先放这，挂到${item}和${tree}上之后才进白板`,
    inboxHint: `把 AI 整理的${reading} .md 拖到这里`,
    newItemLabel: `新建一条${item}`,
    attachLabel: `挂到哪条${item}`
  };
}

export function useVocab(): Vocab {
  const ui = useUi();
  return getVocab(ui);
}
