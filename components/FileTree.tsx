import React, { useState } from 'react';
import { FileNode, FileType } from '../types';
import { ALL_EVIDENCE_FILES, EVIDENCE_LABELS } from '../constants';
import { Folder, FolderOpen, FileText, Lock, ChevronRight, ChevronDown, ShieldCheck, Trash2, Terminal } from 'lucide-react';

interface FileTreeProps {
  root: FileNode;
  currentPath: string[];
  discoveredPaths: Set<string>;
  readPaths: Set<string>;
  evidenceDiscovered: Set<string>;
  userFolderFiles: string[];
  onNavigateDir: (path: string, node: FileNode) => void;
  onSelectFile: (path: string, node: FileNode) => void;
}

const FileTreeNode: React.FC<{
  node: FileNode;
  path: string;
  level: number;
  currentPathStr: string;
  discoveredPaths: Set<string>;
  readPaths: Set<string>;
  collapsedPaths: Set<string>;
  onToggleCollapse: (path: string) => void;
  onNavigateDir: (path: string, node: FileNode) => void;
  onSelectFile: (path: string, node: FileNode) => void;
}> = ({
  node,
  path,
  level,
  currentPathStr,
  discoveredPaths,
  readPaths,
  collapsedPaths,
  onToggleCollapse,
  onNavigateDir,
  onSelectFile,
}) => {
  const isCurrent = path === currentPathStr;
  const isDir = node.type === FileType.DIRECTORY;
  const isDiscovered = discoveredPaths.has(path) || path === '/';
  const isCollapsed = collapsedPaths.has(path);
  const visibleChildren = isDir && node.children ? node.children.filter((c) => !c.isHidden) : [];
  const hasVisibleChildren = isDiscovered && visibleChildren.length > 0;
  // /home/user 下的暂存证据副本不显示未读圆点，其余普通文件与脚本区分已读/未读
  const isUserStagingCopy = !isDir && path.startsWith('/home/user/');
  const isUnreadFile = !isDir && !isUserStagingCopy && !readPaths.has(path);
  const isReadFile = !isDir && !isUserStagingCopy && readPaths.has(path);

  const handleRowClick = () => {
    if (isDir) {
      onNavigateDir(path, node);
    } else {
      onSelectFile(path, node);
    }
  };

  return (
    <div className="select-none">
      <div
        onClick={handleRowClick}
        className={`group flex items-center gap-1.5 py-1.5 pr-2 rounded text-xs transition cursor-pointer ${
          isCurrent
            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
            : isUnreadFile
              ? 'text-zinc-200 hover:bg-zinc-900 hover:text-white border border-transparent'
              : isReadFile
                ? 'text-zinc-500 hover:bg-zinc-900 hover:text-zinc-300 border border-transparent'
                : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200 border border-transparent'
        }`}
        style={{ paddingLeft: `${level * 12 + 6}px` }}
        title={
          isDir
            ? node.password
              ? `点击填入解锁命令：cd ${node.name} <密码>`
              : `点击切换到 ${path}`
            : isUnreadFile
              ? `点击查看 ${node.name}（未读）`
              : `点击查看 ${node.name}`
        }
      >
        {isDir ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (hasVisibleChildren) onToggleCollapse(path);
            }}
            className="w-3.5 h-3.5 flex items-center justify-center text-zinc-600 hover:text-zinc-300 shrink-0 cursor-pointer"
            aria-label={isCollapsed ? '展开目录' : '折叠目录'}
          >
            {hasVisibleChildren ? (
              isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />
            ) : null}
          </button>
        ) : (
          <span className="w-3.5 shrink-0" />
        )}

        {isDir ? (
          isCurrent || (hasVisibleChildren && !isCollapsed) ? (
            <FolderOpen size={14} className={isCurrent ? 'text-emerald-400 shrink-0' : 'text-emerald-500/70 shrink-0'} />
          ) : (
            <Folder size={14} className="text-zinc-500 group-hover:text-emerald-400/80 shrink-0" />
          )
        ) : node.name.endsWith('.sh') ? (
          <Terminal size={13} className="text-amber-400/80 shrink-0" />
        ) : (
          <FileText size={13} className="text-zinc-500 group-hover:text-zinc-300 shrink-0" />
        )}

        <span className="truncate">{node.name}</span>

        {node.password && <Lock size={11} className="ml-auto text-amber-400/75 shrink-0" />}
        {isUnreadFile && (
          <span
            className="ml-auto w-1.5 h-1.5 rounded-full bg-emerald-400/75 shrink-0"
            title="尚未查看"
          />
        )}
      </div>

      {isDir && hasVisibleChildren && !isCollapsed && (
        <div className="flex flex-col">
          {visibleChildren.map((child) => {
            const childPath = path === '/' ? `/${child.name}` : `${path}/${child.name}`;
            return (
              <FileTreeNode
                key={childPath}
                node={child}
                path={childPath}
                level={level + 1}
                currentPathStr={currentPathStr}
                discoveredPaths={discoveredPaths}
                readPaths={readPaths}
                collapsedPaths={collapsedPaths}
                onToggleCollapse={onToggleCollapse}
                onNavigateDir={onNavigateDir}
                onSelectFile={onSelectFile}
              />
            );
          })}
        </div>
      )}
    </div>
  );
};

const FileTree: React.FC<FileTreeProps> = ({
  root,
  currentPath,
  discoveredPaths,
  readPaths,
  evidenceDiscovered,
  userFolderFiles,
  onNavigateDir,
  onSelectFile,
}) => {
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(new Set());
  const currentPathStr = currentPath.length === 1 ? '/' : '/' + currentPath.slice(1).join('/');

  const onToggleCollapse = (path: string) => {
    setCollapsedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const discoveredEvidenceList = ALL_EVIDENCE_FILES.filter((name) => evidenceDiscovered.has(name));
  const activeUserEvidenceCount = ALL_EVIDENCE_FILES.filter((name) => userFolderFiles.includes(name)).length;

  return (
    <div className="h-full w-full bg-[#0b0e10] border-r border-zinc-800/90 flex flex-col">
      {/* 顶部标题 */}
      <div className="px-3.5 py-2.5 border-b border-zinc-800/90 bg-zinc-950/60 flex items-center justify-between">
        <h2 className="text-[11px] font-bold text-zinc-400 uppercase tracking-widest">File System</h2>
        <span className="text-[10px] text-zinc-600">单击跳转 / 查看</span>
      </div>

      {/* 文件树 */}
      <div className="flex-1 overflow-y-auto p-2">
        <FileTreeNode
          node={root}
          path="/"
          level={0}
          currentPathStr={currentPathStr}
          discoveredPaths={discoveredPaths}
          readPaths={readPaths}
          collapsedPaths={collapsedPaths}
          onToggleCollapse={onToggleCollapse}
          onNavigateDir={onNavigateDir}
          onSelectFile={onSelectFile}
        />
      </div>

      {/* 底部：已收集证据进度面板（不剧透未发现项） */}
      <div className="border-t border-zinc-800/90 bg-zinc-950/70 p-3">
        <div className="flex items-center justify-between text-[11px] mb-1.5">
          <span className="font-semibold text-zinc-300 flex items-center gap-1.5">
            <ShieldCheck size={13} className="text-emerald-400" />
            证据暂存区 (/home/user)
          </span>
          <span className="text-emerald-400 font-bold tabular-nums">
            {discoveredEvidenceList.length} / {ALL_EVIDENCE_FILES.length}
          </span>
        </div>

        {/* 进度条 */}
        <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden mb-2">
          <div
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${(discoveredEvidenceList.length / ALL_EVIDENCE_FILES.length) * 100}%` }}
          />
        </div>

        {discoveredEvidenceList.length === 0 ? (
          <p className="text-[11px] text-zinc-500 leading-relaxed">
            尚未收录证据。阅读关键档案时将自动备份至 <span className="text-zinc-400">/home/user</span>。
          </p>
        ) : (
          <ul className="space-y-1 max-h-36 overflow-y-auto pr-1">
            {discoveredEvidenceList.map((name) => {
              const inUserFolder = userFolderFiles.includes(name);
              return (
                <li
                  key={name}
                  className={`flex items-center justify-between gap-2 text-[11px] px-1.5 py-0.5 rounded ${
                    inUserFolder ? 'text-zinc-300 bg-zinc-900/70' : 'text-zinc-500 line-through bg-zinc-950'
                  }`}
                  title={EVIDENCE_LABELS[name] || name}
                >
                  <span className="truncate">{EVIDENCE_LABELS[name] || name}</span>
                  {inUserFolder ? (
                    <span className="text-[10px] text-emerald-400 shrink-0">待传</span>
                  ) : (
                    <span className="text-[10px] text-zinc-500 inline-flex items-center gap-0.5 shrink-0">
                      <Trash2 size={10} /> 已移出
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {discoveredEvidenceList.length > 0 && (
          <div className="mt-2 pt-1.5 border-t border-zinc-800/70 text-[10px] text-zinc-500 flex justify-between">
            <span>当前待传文件：{activeUserEvidenceCount} 份</span>
            <span>仅在 /home/user 可 rm</span>
          </div>
        )}
      </div>
    </div>
  );
};

export default FileTree;
