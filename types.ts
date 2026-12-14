export enum FileType {
  FILE = 'FILE',
  DIRECTORY = 'DIRECTORY',
}

export interface FileNode {
  name: string;
  type: FileType;
  content?: string;
  children?: FileNode[];
  isHidden?: boolean;
  password?: string;
  isLocked?: boolean;
  /** 首次阅读时自动拷贝一份进 /home/user 作为证据 */
  isEvidence?: boolean;
  /** 脚本执行标识 */
  scriptAction?: string;
  /** 可选：密码错误时的温和世界观提示 */
  passwordHint?: string;
  /** 可选：高光剧情节点，触发逐段剧场化呈现 */
  dramaticReveal?: boolean;
  /** 可选：触发该文件/彩蛋后写入的剧情旗标 */
  storyFlag?: string;
  /** 可选：彩蛋编号（计入战绩，不干扰主线） */
  easterEggId?: string;
}

export interface LsEntry {
  name: string;
  type: FileType;
  isLocked?: boolean;
  isEvidence?: boolean;
  isScript?: boolean;
}

export interface TerminalLine {
  id: string;
  type:
    | 'input'
    | 'output'
    | 'system'
    | 'monologue'
    | 'error'
    | 'success'
    | 'header'
    | 'dialogue'
    | 'ls';
  content: string;
  path?: string;
  /** 仅 type === 'ls' 时使用，支持桌面端鼠标点击快速交互 */
  entries?: LsEntry[];
  /** 可选一键复制文本（例如破解出的密钥） */
  copyText?: string;
  /** 标记是否为高光剧情区块 */
  dramatic?: boolean;
}

export enum GameState {
  BOOT = 'BOOT',
  PLAYING = 'PLAYING',
  WIN = 'WIN',
  LOSE = 'LOSE',
}

export interface HintTopic {
  id: string;
  title: string;
  /** 3 级渐进提示：0=方向提示，1=思路拆解，2=直接结论 */
  levels: [string, string, string];
}

export interface PlayMetrics {
  startedAt: number;
  finishedAt?: number;
  commandCount: number;
  hintsUsed: number;
  easterEggsFound: string[];
  storyFlags: string[];
}

export interface EasterEggMeta {
  id: string;
  title: string;
  category: '隐藏支线' | '终端彩蛋';
  detail: string;
}
