import { FileNode, FileType } from './types';

export function cloneFileSystem(node: FileNode): FileNode {
  return {
    ...node,
    children: node.children ? node.children.map(cloneFileSystem) : undefined,
  };
}

/**
 * 在完全保留玩家既有进度（解锁状态、隐藏状态、/home/user 暂存证据）的前提下，
 * 同步模板中已更新的静态文件内容，避免每次文案微调都清档。
 */
export function syncContentFromTemplate(
  saved: FileNode,
  template: FileNode,
  opts?: { hideDemoScriptsIfUnrun?: boolean; awakenedLinmo?: boolean }
): FileNode {
  if (saved.type === FileType.FILE && template.type === FileType.FILE) {
    const isDemoScript =
      saved.name === 'firstdemo.sh' || saved.name === 'seconddemo.sh' || saved.name === 'thirddemo.sh';
    const isLinmoNode = saved.name === '林墨的意识' || saved.name === '沉睡的生命体';
    const nextName = isLinmoNode
      ? opts?.awakenedLinmo
        ? '林墨的意识'
        : '沉睡的生命体'
      : saved.name;
    return {
      ...saved,
      name: nextName,
      content: template.content,
      scriptAction: template.scriptAction,
      passwordHint: template.passwordHint,
      isHidden: isDemoScript && opts?.hideDemoScriptsIfUnrun ? true : saved.isHidden,
    };
  }
  if (saved.type === FileType.DIRECTORY && template.type === FileType.DIRECTORY) {
    const templateChildren = template.children || [];
    const templateChildMap = new Map(templateChildren.map((c) => [c.name, c]));
    const syncedExisting = (saved.children || []).map((child) => {
      const tplChild =
        templateChildMap.get(child.name) ||
        (child.name === '林墨的意识' ? templateChildMap.get('沉睡的生命体') : undefined);
      return tplChild ? syncContentFromTemplate(child, tplChild, opts) : child;
    });

    // 无损合入模板中新添加的静态文件（不干扰 /home/user 玩家手动管理的证据区）
    const existingNames = new Set(syncedExisting.map((c) => c.name));
    const addedFromTemplate =
      saved.name === 'user'
        ? []
        : templateChildren
            .filter((tpl) => {
              if (existingNames.has(tpl.name)) return false;
              if (tpl.name === '沉睡的生命体' && existingNames.has('林墨的意识')) return false;
              return true;
            })
            .map(cloneFileSystem);

    return {
      ...saved,
      passwordHint: template.passwordHint ?? saved.passwordHint,
      children: [...syncedExisting, ...addedFromTemplate],
    };
  }
  return saved;
}

export function getPathString(parts: string[]): string {
  if (parts.length <= 1) return '/';
  return '/' + parts.slice(1).join('/');
}

/** 规范化用户输入：将中文全角空格转为半角并压缩多余空白 */
export function normalizeCommandInput(raw: string): string {
  return raw.replace(/\u3000/g, ' ').trim();
}

/**
 * 完整支持绝对路径、多级相对路径、.、.. 与末尾斜杠
 * 例：resolvePath(['', 'home', 'admin', 'etc'], '../data/chats') -> ['', 'home', 'admin', 'data', 'chats']
 */
export function resolvePath(currentPath: string[], target: string): string[] | null {
  const cleaned = target.trim().replace(/\\/g, '/');
  if (!cleaned) return [...currentPath];

  const isAbsolute = cleaned.startsWith('/');
  const base = isAbsolute ? [] : currentPath.slice(1);
  const segments = cleaned.split('/').filter((s) => s !== '' && s !== '.');

  const stack = [...base];
  for (const seg of segments) {
    if (seg === '..') {
      if (stack.length > 0) stack.pop();
    } else {
      stack.push(seg);
    }
  }

  return ['', ...stack];
}

export function findNode(pathParts: string[], root: FileNode): FileNode | null {
  if (pathParts.length === 1 && pathParts[0] === '') return root;
  let current: FileNode = root;
  const parts = pathParts[0] === '' ? pathParts.slice(1) : pathParts;

  for (const part of parts) {
    if (current.type !== FileType.DIRECTORY || !current.children) return null;
    const found = current.children.find((c) => c.name === part);
    if (!found) return null;
    current = found;
  }
  return current;
}

/** 按路径尝试查找文件（若省略 .txt 后缀，在当前/目标目录下自动匹配同名 .txt） */
export function findFileWithFallback(
  currentPath: string[],
  rawTarget: string,
  root: FileNode
): { node: FileNode; pathParts: string[] } | null {
  const resolved = resolvePath(currentPath, rawTarget);
  if (resolved) {
    const exact = findNode(resolved, root);
    if (exact && exact.type === FileType.FILE) {
      return { node: exact, pathParts: resolved };
    }
    if (!rawTarget.endsWith('.txt')) {
      const withTxt = [...resolved.slice(0, -1), `${resolved[resolved.length - 1]}.txt`];
      const txtNode = findNode(withTxt, root);
      if (txtNode && txtNode.type === FileType.FILE) {
        return { node: txtNode, pathParts: withTxt };
      }
    }
  }
  return null;
}

/** 不可变深更新指定路径节点，避免直接污染常量树 */
export function updateNodeAtPath(
  root: FileNode,
  pathParts: string[],
  updater: (node: FileNode) => FileNode
): FileNode {
  const parts = pathParts[0] === '' ? pathParts.slice(1) : pathParts;

  const walk = (node: FileNode, idx: number): FileNode => {
    if (idx === parts.length) {
      return updater({ ...node });
    }
    if (node.type !== FileType.DIRECTORY || !node.children) return node;
    const targetName = parts[idx];
    let changed = false;
    const nextChildren = node.children.map((child) => {
      if (child.name === targetName) {
        changed = true;
        return walk(child, idx + 1);
      }
      return child;
    });
    return changed ? { ...node, children: nextChildren } : node;
  };

  return walk(root, 0);
}

/** 检查沿路径是否存在尚未解锁的加密祖先目录（防止通过绝对路径绕过密码） */
export function findFirstLockedAncestor(
  pathParts: string[],
  root: FileNode
): { name: string; path: string } | null {
  const parts = pathParts[0] === '' ? pathParts.slice(1) : pathParts;
  let current: FileNode = root;
  const walked: string[] = [''];

  // 只检查目标之前的父目录；目标本身由调用方（如 cd 携带密码）决定是否解锁
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    if (current.type !== FileType.DIRECTORY || !current.children) return null;
    const next = current.children.find((c) => c.name === part);
    if (!next) return null;
    walked.push(next.name);
    if (next.type === FileType.DIRECTORY && next.password) {
      return { name: next.name, path: getPathString(walked) };
    }
    current = next;
  }
  return null;
}

/** 计算简单编辑距离，用于输错命令或文件名时给出友好建议 */
function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

export function suggestClosest(target: string, candidates: string[]): string[] {
  const lower = target.toLowerCase();
  return candidates
    .map((c) => ({
      name: c,
      dist: c.toLowerCase().includes(lower) ? 0 : levenshtein(lower, c.toLowerCase()),
    }))
    .filter((item) => item.dist <= Math.max(2, Math.floor(target.length / 2)))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 3)
    .map((item) => item.name);
}

const KNOWN_COMMANDS = [
  'help',
  'ls',
  'cd',
  'cat',
  'search',
  'rm',
  'pwd',
  'clear',
  'history',
  'whoami',
  'uname',
  'uptime',
];

function longestCommonPrefix(list: string[]): string {
  if (list.length === 0) return '';
  let prefix = list[0];
  for (let i = 1; i < list.length; i++) {
    while (!list[i].startsWith(prefix) && prefix.length > 0) {
      prefix = prefix.slice(0, -1);
    }
  }
  return prefix;
}

/**
 * 桌面端 Tab 自动补全：
 * - 第一个 token：补全命令名或当前目录下的 ./脚本.sh
 * - 第二个 token（cd / cat / rm）：补全当前目录可见子项
 */
export function autocompleteInput(
  rawInput: string,
  currentPath: string[],
  root: FileNode
): { completed: string; candidates: string[] } {
  const normalized = rawInput.replace(/\u3000/g, ' ');
  const hasTrailingSpace = /\s$/.test(normalized);
  const tokens = normalized.trim().split(/\s+/).filter(Boolean);
  const currentNode = findNode(currentPath, root);
  const visibleChildren = (currentNode?.children || []).filter((c) => !c.isHidden);

  // 正在补全第一个词（命令或 ./脚本）
  if (tokens.length === 0 || (tokens.length === 1 && !hasTrailingSpace)) {
    const partial = tokens[0] || '';
    if (partial.startsWith('./')) {
      const scriptPartial = partial.slice(2);
      const scripts = visibleChildren
        .filter((c) => c.type === FileType.FILE && c.name.endsWith('.sh'))
        .map((c) => `./${c.name}`)
        .filter((s) => s.slice(2).toLowerCase().startsWith(scriptPartial.toLowerCase()));
      if (scripts.length === 1) return { completed: scripts[0] + ' ', candidates: scripts };
      if (scripts.length > 1) return { completed: longestCommonPrefix(scripts), candidates: scripts };
      return { completed: rawInput, candidates: [] };
    }

    const matches = KNOWN_COMMANDS.filter((c) => c.startsWith(partial.toLowerCase()));
    if (matches.length === 1) return { completed: matches[0] + ' ', candidates: matches };
    if (matches.length > 1) return { completed: longestCommonPrefix(matches), candidates: matches };
    return { completed: rawInput, candidates: [] };
  }

  // 正在补全第二个词（路径/文件名）
  const cmd = tokens[0].toLowerCase();
  if (['cd', 'cat', 'rm'].includes(cmd) && (tokens.length === 1 || (tokens.length === 2 && !hasTrailingSpace))) {
    const partial = tokens.length === 2 ? tokens[1] : '';
    const pool = visibleChildren
      .filter((c) => {
        if (cmd === 'cd') return c.type === FileType.DIRECTORY;
        if (cmd === 'cat' || cmd === 'rm') return c.type === FileType.FILE;
        return true;
      })
      .map((c) => c.name);

    const matches = pool.filter((name) => name.toLowerCase().startsWith(partial.toLowerCase()));
    if (matches.length === 1) {
      return { completed: `${tokens[0]} ${matches[0]}`, candidates: matches };
    }
    if (matches.length > 1) {
      const common = longestCommonPrefix(matches);
      return {
        completed: common.length > partial.length ? `${tokens[0]} ${common}` : rawInput,
        candidates: matches,
      };
    }
  }

  return { completed: rawInput, candidates: [] };
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(1, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins === 0) return `${secs} 秒`;
  return `${mins} 分 ${secs.toString().padStart(2, '0')} 秒`;
}
